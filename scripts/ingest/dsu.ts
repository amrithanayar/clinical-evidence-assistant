// MHRA Drug Safety Updates (national_safety layer), from the gov.uk APIs:
//   list:    /api/search.json?filter_format=drug_safety_update  (100 per page)
//   article: /api/content/drug-safety-update/<slug>             (HTML body under details.body)
import { removeDocument, saveDocument } from "../../src/repositories/passage.repository.js";
import type { ArticleType, NewPassage, SourceDocument } from "../../src/types/index.js";
import { blocksToPassages, cleanText, htmlToBlocks, onePassagePerBlock } from "./chunk.js";
import { findDateAfter, toDate } from "./dates.js";
import { fetchCachedJson, mapWithConcurrency } from "./http.js";
import type { IngestStats } from "./types.js";

const GOVUK = "https://www.gov.uk";
const PAGE_SIZE = 100;

/** The parts of a gov.uk article we use (the API returns more). */
interface ContentItem {
  title: string;
  description?: string;
  base_path: string;
  first_published_at?: string;
  public_updated_at?: string; // last real content change
  withdrawn_notice?: { explanation?: string };
  details: {
    body?: string;
  };
}

// ---------- Download ----------

export async function ingestDsu(): Promise<IngestStats> {
  const links = await listArticles();
  console.log(`Drug Safety Update: ${links.length} articles listed`);
  const stats: IngestStats = { documents: 0, passages: 0, skipped: [], flagged: [] };

  // 4 downloads at a time; every response is cached in data/raw/, so re-runs don't hit gov.uk
  await mapWithConcurrency(links, 4, async (link) => {
    const slug = link.replace("/drug-safety-update/", "");
    try {
      const item = await fetchCachedJson<ContentItem>(`${GOVUK}/api/content${link}`, `dsu/${slug}.json`);
      const result = parseArticle(slug, item);
      if ("skip" in result) {
        // Not just "don't save": an earlier run may have stored it, so take it out of the database too.
        const removed = removeDocument(`dsu:${slug}`);
        stats.skipped.push({ link, reason: removed ? `${result.skip} (removed from database)` : result.skip });
        return;
      }
      saveDocument(result.doc, result.passages);
      stats.documents++;
      stats.passages += result.passages.length;
      if (result.doc.newerAdviceNote) stats.flagged!.push({ link, note: `newer advice: ${result.doc.newerAdviceNote.slice(0, 120)}` });
    } catch (err) {
      stats.skipped.push({ link, reason: `fetch/parse failed: ${(err as Error).message}` });
    }
  });
  return stats;
}

/** Every Drug Safety Update link, from the search API, newest first. */
async function listArticles(): Promise<string[]> {
  const links: string[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const url = `${GOVUK}/api/search.json?filter_format=drug_safety_update&count=${PAGE_SIZE}&start=${start}&order=-public_timestamp&fields=link,title`;
    const page = await fetchCachedJson<{ total: number; results: { link: string }[] }>(url, `dsu/_list/start-${start}.json`);
    links.push(...page.results.map((r) => r.link).filter((l) => l.startsWith("/drug-safety-update/")));
    if (page.results.length < PAGE_SIZE || links.length >= page.total) break;
  }
  return [...new Set(links)];
}

// ---------- One article -> document + passages ----------

export function parseArticle(slug: string, item: ContentItem): { doc: SourceDocument; passages: NewPassage[] } | { skip: string } {
  const body = item.details.body;
  if (item.withdrawn_notice?.explanation) return { skip: "withdrawn" };
  if (!body) return { skip: "no body" };

  // 1. Cut the page into blocks (paragraphs, list items, tables, each with its heading).
  const allBlocks = htmlToBlocks(body);

  // 2. Is the advice still current?
  //    Anything in it superseded (the article, its advice, a table, its materials) -> dropped entirely.
  //    Checked across the whole article: the sentence isn't always under a "Post-publication note" heading.
  const superseded = supersededSentence(allBlocks.map((b) => b.text).join(" "));
  if (superseded) return { skip: `superseded: ${superseded}` };
  //    "Newer advice exists" (built on, not replaced) -> kept, with the note shown alongside.
  const note = allBlocks.filter((b) => /^post-publication note/i.test(b.section)).map((b) => b.text).join(" ");
  const newerAdviceNote = mentionsNewerAdvice(note) ? note : null;

  // 3. What kind of article, and when was it published?
  const articleType = classifyArticle(item.title, body);
  const published = articleDate(item, body);

  const doc: SourceDocument = {
    id: `dsu:${slug}`,
    layer: "national_safety",
    title: cleanText(item.title),
    url: `${GOVUK}${item.base_path}`,
    firstPublishedAt: published,
    effectiveFrom: published, // safety advice applies from when it was issued
    lastUpdatedAt: toDate(item.public_updated_at),
    newerAdviceNote,
    articleType,
  };

  // 4. Drop page furniture ("Download document", "References"...): not guidance, and it pollutes search.
  const blocks = allBlocks.filter(
    (b) => !/^(download document|additional information|stakeholder engagement|references?|article citation)\b/i.test(b.section),
  );

  // 5. Blocks -> passages.
  let passages: NewPassage[];
  if (articleType === "letters_roundup" || articleType === "device_alerts_roundup") {
    // Round-ups list unrelated notices (a letter about one drug, a recall of another...): one passage each.
    passages = onePassagePerBlock(blocks.filter((b) => !isRoundupFiller(b.text)));
  } else {
    // Normal articles: glue paragraphs under the same heading. The page summary (shown under the title)
    // is quotable too; recent articles repeat it in the body, so only add it when it isn't there.
    const summary = cleanText(item.description ?? "");
    const summaryMissing = summary !== "" && !blocks.some((b) => b.text.includes(summary));
    passages = [...(summaryMissing ? [{ section: "Summary", page: null, text: summary }] : []), ...blocksToPassages(blocks)];
  }

  // 6. Mark the article's own advice ("Advice for healthcare professionals", "Advice to pharmacists"...). weight it higher
  passages = passages.map((p) => ({ ...p, isAdvice: /^advice (for|to)\b/i.test(p.section) }));

  if (passages.length === 0) return { skip: "empty after parsing" };
  return { doc, passages };
}

// ---------- The rules ----------

/**
 * The sentence saying something in this article has been superseded, or null.
 * Matches "this article has been superseded", "the advice ... is therefore superseded",
 * "the table ... has been superseded", "these materials have now been superseded", and the other ways
 * gov.uk says it: "...which supersedes this article", "no longer in force", "should no longer be consulted".
 * Doesn't match the article superseding OLDER advice ("This supersedes previous advice"), or the word
 * used about a medicine ("has been mainly superseded by relatively safer medicines").
 */
export function supersededSentence(text: string): string | null {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const replaced = /\b(has|have|is)( now| therefore)? (been )?superseded\b|supersedes this article|no longer in force|no longer be consulted/i;
  return sentences.find((s) => replaced.test(s))?.trim() ?? null;
}

function mentionsNewerAdvice(note: string): boolean {
  return /\b(new|further|updated) (advice|information|measures)\b|\bwe published\b|materials for \w+ were updated|see Drug Safety Update/i.test(note);
}

/** First matching rule wins. */
export function classifyArticle(title: string, body: string): ArticleType {
  const t = title.trim();
  if (/^letters (and (medicine recalls|drug alerts) )?sent to healthcare professionals/i.test(t)) return "letters_roundup";
  if (/^medical devices? alerts issued/i.test(t)) return "device_alerts_roundup";
  if (/^covid-19 vaccines and medicines: updates for/i.test(t)) return "covid_roundup";
  if (/class="call-to-action"|<h[2-6][^>]*>\s*advice for healthcare professionals/i.test(body)) return "safety_advice";
  if (/yellow card|report(ing)? (suspected|adverse)|call for reporting/i.test(t)) return "reporting_campaign";
  return t.includes(":") ? "safety_advice" : "general"; // "Drug: issue" titles are older safety advice
}

/**
 * Old articles were moved to gov.uk on 2014-12-11, which became their "published" date. Their real
 * date is in the text: "Article date: January 2011", or else "Article citation: Drug Safety Update June 2010".
 */
function articleDate(item: ContentItem, body: string): string | null {
  const text = cleanText(body.replace(/<[^>]+>/g, " "));
  const published = toDate(item.first_published_at);
  return (
    findDateAfter("Article date", text) ??
    (published === "2014-12-11" ? findDateAfter("Article citation: Drug Safety Update", text) : null) ??
    published
  );
}

/** Round-up lines that aren't notices: "In April 2021, the following letters were sent:", "For all...". */
function isRoundupFiller(text: string): boolean {
  return /:$|^(for all|article citation|in this monthly update|in each issue)/i.test(text);
}
