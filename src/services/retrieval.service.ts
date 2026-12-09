import type { ArticleType, Layer, Passage, ScoredPassage } from "../types/index.js";
import { config } from "../config.js";
import { getPassagesByIds, loadEmbeddings, searchKeyword } from "../repositories/passage.repository.js";
import { cosine, embed } from "./embedding.service.js";

/**
 * How much to trust each kind of article, as a multiplier on its search score.
 * The core safety articles rank highest; round-ups and general articles still appear when they are
 * the best match (e.g. "has X been recalled?"), but don't crowd out real advice on broad questions.
 */
const ARTICLE_TYPE_WEIGHT: Record<ArticleType, number> = {
  safety_advice: 1.0,
  letters_roundup: 0.85, // one-line summaries; the detail is in the linked letter / alert
  device_alerts_roundup: 0.85,
  covid_roundup: 0.85,
  general: 0.75, // explainers and announcements, rarely clinical advice
  reporting_campaign: 0.6, // "please report reactions": right for reporting questions, noise otherwise
  practice_protocol: 1.0, // local rules: short and specific, so they rank first on their own when relevant
};
const ADVICE_BOOST = 1.15; // passages from an "Advice for/to ..." section: the source's own actionable advice

/** Search-score multiplier for a passage (1 for the Green Book). */
export function passageWeight(p: Passage): number {
  const typeWeight = p.document.articleType ? ARTICLE_TYPE_WEIGHT[p.document.articleType] : 1;
  return typeWeight * (p.isAdvice ? ADVICE_BOOST : 1);
}

/**
 * Hybrid retrieval:
 *   keyword (BM25) + meaning (embeddings) -> merged by rank (RRF) -> weighted by article type -> top k.
 * Every layer competes in the same ranking: nothing is added just to fill a slot, so an off-topic
 * question isn't handed passages that only look relevant (declining depends on that).
 */
export async function retrieve(question: string, k = 10): Promise<ScoredPassage[]> {
  const queryVector = await embedQuestion(question); // one Voyage call, reused below

  const keyword = searchKeyword(question, k * 2);
  const vector = searchVector(queryVector, k * 2);
  const fused = reciprocalRankFusion([keyword, vector])
    .map((s) => ({ ...s, score: s.score * passageWeight(s.passage) }))
    .sort((a, b) => b.score - a.score); // sort with weighted score

  return fused.slice(0, k);
}

// Embeddings are loaded from SQLite once and kept in memory.
let embeddingCache: ReturnType<typeof loadEmbeddings> | undefined;

/** Embed the question for meaning search; null if embeddings aren't set up (keyword-only then). */
async function embedQuestion(question: string): Promise<Float32Array | null> {
  if (!config.VOYAGE_API_KEY) return null;
  embeddingCache ??= loadEmbeddings();
  if (embeddingCache.length === 0) return null;
  const [q] = await embed([question], "query");
  return q;
}

/** Meaning search: compare the question's embedding with every stored passage's. */
function searchVector(q: Float32Array | null, k: number, layer?: Layer): ScoredPassage[] {
  if (!q || !embeddingCache) return [];
  const scored = embeddingCache
    .filter((e) => !layer || e.layer === layer)
    .map((e) => ({ id: e.id, score: cosine(q, e.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);

  const passages = getPassagesByIds(scored.map((s) => s.id));
  return passages.map((passage, i) => ({ passage, score: scored[i].score }));
}

/**
 * RRF: score = sum over lists of 1 / (c + rank). Uses ranks, not raw scores,
 * so BM25 and cosine scores (different scales) can be combined fairly.
 */
export function reciprocalRankFusion(lists: ScoredPassage[][], c = 60): ScoredPassage[] {
  const fused = new Map<string, ScoredPassage>();
  for (const list of lists) {
    list.forEach((item, rank) => {
      const prev = fused.get(item.passage.id);
      fused.set(item.passage.id, { passage: item.passage, score: (prev?.score ?? 0) + 1 / (c + rank + 1) });
    });
  }
  return [...fused.values()].sort((a, b) => b.score - a.score);
}
