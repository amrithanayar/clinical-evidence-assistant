import type { ArticleType, Layer, NewPassage, Passage, ScoredPassage, SourceDocument } from "../types/index.js";
import { getDb } from "./db.js";

// The only file that runs SQL against the corpus. Moving to Postgres + pgvector changes this file.

interface Row {
  id: string;
  ordinal: number;
  section: string;
  page: number | null;
  text: string;
  is_advice: number;
  document_id: string;
  layer: Layer;
  title: string;
  url: string;
  first_published_at: string | null;
  last_updated_at: string | null;
  effective_from: string | null;
  newer_advice_note: string | null;
  article_type: ArticleType | null;
}

const PASSAGE_COLUMNS = `p.id, p.ordinal, p.section, p.page, p.text, p.is_advice, p.document_id,
  d.layer, d.title, d.url, d.first_published_at, d.last_updated_at, d.effective_from, d.newer_advice_note, d.article_type`;
const SELECT_PASSAGE = `SELECT ${PASSAGE_COLUMNS} FROM passages p JOIN documents d ON d.id = p.document_id`;

const toPassage = (r: Row): Passage => ({
  id: r.id,
  ordinal: r.ordinal,
  section: r.section,
  page: r.page,
  text: r.text,
  isAdvice: r.is_advice === 1,
  document: {
    id: r.document_id,
    layer: r.layer,
    title: r.title,
    url: r.url,
    firstPublishedAt: r.first_published_at,
    lastUpdatedAt: r.last_updated_at,
    effectiveFrom: r.effective_from,
    newerAdviceNote: r.newer_advice_note,
    articleType: r.article_type,
  },
});

/**
 * Store a document and its passages in one transaction: new rows are inserted, existing rows are
 * updated in place (nothing is deleted except passages the source no longer has).
 * Passage ids are '<document id>#<ordinal>', so re-ingesting updates instead of duplicating.
 *
 * Embeddings are kept for passages whose content hasn't changed, so re-running ingest
 * doesn't re-embed (and re-pay for) the whole corpus. "Unchanged" means same document title,
 * section and text - exactly what goes into the embedding (see embeddingText).
 */
export function saveDocument(doc: SourceDocument, passages: NewPassage[]): void {
  const db = getDb();
  const contentKey = (title: string, section: string, text: string) => `${title}\n${section}\n\n${text}`;

  db.transaction(() => {
    // 1. The embeddings we already have for this document, keyed by content. A passage whose
    //    title + section + text is unchanged keeps its embedding (no new Voyage call).
    const previous = db
      .prepare(
        `SELECT d.title, p.section, p.text, p.embedding FROM passages p JOIN documents d ON d.id = p.document_id
         WHERE p.document_id = ? AND p.embedding IS NOT NULL`,
      )
      .all(doc.id) as { title: string; section: string; text: string; embedding: Buffer }[];
    const keptEmbeddings = new Map(previous.map((r) => [contentKey(r.title, r.section, r.text), r.embedding]));

    // 2. The document: insert it, or update it in place if it's already stored.
    db.prepare(
      `INSERT INTO documents (id, layer, title, url, first_published_at, last_updated_at, effective_from, newer_advice_note, article_type)
       VALUES (@id, @layer, @title, @url, @firstPublishedAt, @lastUpdatedAt, @effectiveFrom, @newerAdviceNote, @articleType)
       ON CONFLICT (id) DO UPDATE SET
         layer = excluded.layer, title = excluded.title, url = excluded.url,
         first_published_at = excluded.first_published_at, last_updated_at = excluded.last_updated_at,
         effective_from = excluded.effective_from,
         newer_advice_note = excluded.newer_advice_note, article_type = excluded.article_type`,
    ).run(doc);

    // 3. Each passage: insert it, or update it in place ("excluded" = the new values).
    const upsertPassage = db.prepare(
      `INSERT INTO passages (id, document_id, ordinal, section, page, text, is_advice, embedding)
       VALUES (@id, @documentId, @ordinal, @section, @page, @text, @isAdvice, @embedding)
       ON CONFLICT (id) DO UPDATE SET
         section = excluded.section, page = excluded.page, text = excluded.text, is_advice = excluded.is_advice,
         embedding = excluded.embedding`,
    );
    // The keyword index is a lookup table built from the passages (FTS tables can't be updated in place),
    // so each passage's index entry is refreshed: old entry out, new entry in.
    const removeFromIndex = db.prepare("DELETE FROM passages_fts WHERE passage_id = ?");
    const addToIndex = db.prepare("INSERT INTO passages_fts (passage_id, title, section, text) VALUES (?, ?, ?, ?)");

    passages.forEach((p, ordinal) => {
      const id = `${doc.id}#${ordinal}`;
      upsertPassage.run({
        id, documentId: doc.id, ordinal, section: p.section, page: p.page, text: p.text,
        isAdvice: p.isAdvice ? 1 : 0,
        embedding: keptEmbeddings.get(contentKey(doc.title, p.section, p.text)) ?? null, // null = embed later
      });
      removeFromIndex.run(id);
      addToIndex.run(id, doc.title, p.section, p.text);
    });

    // 4. If the article got shorter, it now has fewer passages than before: the extra old ones
    //    (#5, #6... when there are now only 5) no longer exist in the source, so they're removed.
    const leftovers = db.prepare("SELECT id FROM passages WHERE document_id = ? AND ordinal >= ?").all(doc.id, passages.length) as { id: string }[];
    for (const { id } of leftovers) {
      removeFromIndex.run(id);
      db.prepare("DELETE FROM passages WHERE id = ?").run(id);
    }
  })();
}
/**
 * Remove a document that should no longer be served (e.g. its article is now superseded), with its
 * passages and their keyword index entries. Returns true if there was anything to remove.
 */
export function removeDocument(documentId: string): boolean {
  const db = getDb();
  return db.transaction(() => {
    const ids = db.prepare("SELECT id FROM passages WHERE document_id = ?").all(documentId) as { id: string }[];
    for (const { id } of ids) db.prepare("DELETE FROM passages_fts WHERE passage_id = ?").run(id);
    db.prepare("DELETE FROM passages WHERE document_id = ?").run(documentId);
    return db.prepare("DELETE FROM documents WHERE id = ?").run(documentId).changes > 0;
  })();
}

export function getPassagesByIds(ids: string[]): Passage[] {
  if (ids.length === 0) return [];
  const rows = getDb()
    .prepare(`${SELECT_PASSAGE} WHERE p.id IN (${ids.map(() => "?").join(",")})`)
    .all(...ids) as Row[];
  const byId = new Map(rows.map((r) => [r.id, toPassage(r)]));
  return ids.flatMap((id) => byId.get(id) ?? []); // keep the caller's order
}

// Common words that would match nearly every passage. Without this, "and"/"the" make every
// question match something, so "no keyword match" could never be used as a decline signal.
const STOPWORDS = new Set(
  ("a an and are as at be been but by can could do does for from had has have how i if in into is it its " +
    "me my of on or our should so than that the their them then there these they this to was we were " +
    "what when where which who whom why will with would you your about any after before give given").split(" "),
);

/**
 * BM25 keyword search. Words are quoted and OR-ed so user punctuation can't break FTS5 syntax.
 * Column weights: title 2.0, section 1.5, text 1.0 (passage_id is unindexed but still needs a weight).
 * bm25() is lower-is-better, so it's negated to make score higher-is-better.
 */
export function searchKeyword(question: string, k: number, layer?: Layer): ScoredPassage[] {
  const terms = question.toLowerCase().match(/[a-z0-9]+/g)?.filter((t) => t.length > 1 && !STOPWORDS.has(t)) ?? [];
  if (terms.length === 0) return [];
  const match = terms.map((t) => `"${t}"`).join(" OR ");
  const rows = getDb()
    .prepare(
      `WITH hits AS (
         SELECT passage_id, -bm25(passages_fts, 0, 2.0, 1.5, 1.0) AS score
         FROM passages_fts WHERE passages_fts MATCH ?
       )
       SELECT ${PASSAGE_COLUMNS}, h.score
       FROM hits h JOIN passages p ON p.id = h.passage_id JOIN documents d ON d.id = p.document_id
       WHERE (? IS NULL OR d.layer = ?)
       ORDER BY h.score DESC LIMIT ?`,
    )
    .all(match, layer ?? null, layer ?? null, k) as (Row & { score: number })[];
  return rows.map((r) => ({ passage: toPassage(r), score: r.score }));
}

/** Passages that still need an embedding, with the document fields used to build the embedding text. */
export function getPassagesWithoutEmbedding(limit: number): Passage[] {
  const rows = getDb().prepare(`${SELECT_PASSAGE} WHERE p.embedding IS NULL LIMIT ?`).all(limit) as Row[];
  return rows.map(toPassage);
}

export function saveEmbedding(passageId: string, embedding: Float32Array): void {
  getDb()
    .prepare("UPDATE passages SET embedding = ? WHERE id = ?")
    .run(Buffer.from(embedding.buffer, embedding.byteOffset, embedding.byteLength), passageId);
}

/** All embeddings, for brute-force cosine search in memory (fine at ~10k passages). */
export function loadEmbeddings(): { id: string; layer: Layer; embedding: Float32Array }[] {
  const rows = getDb()
    .prepare(
      `SELECT p.id, d.layer, p.embedding FROM passages p JOIN documents d ON d.id = p.document_id
       WHERE p.embedding IS NOT NULL`,
    )
    .all() as { id: string; layer: Layer; embedding: Buffer }[];
  return rows.map((r) => ({
    id: r.id,
    layer: r.layer,
    // copy into a fresh, aligned buffer
    embedding: new Float32Array(new Uint8Array(r.embedding).buffer),
  }));
}

export function countByLayer(): Record<string, { documents: number; passages: number; embedded: number }> {
  const rows = getDb()
    .prepare(
      `SELECT d.layer, COUNT(DISTINCT d.id) AS documents, COUNT(p.id) AS passages, COUNT(p.embedding) AS embedded
       FROM documents d LEFT JOIN passages p ON p.document_id = d.id GROUP BY d.layer`,
    )
    .all() as { layer: string; documents: number; passages: number; embedded: number }[];
  return Object.fromEntries(rows.map(({ layer, ...counts }) => [layer, counts]));
}
