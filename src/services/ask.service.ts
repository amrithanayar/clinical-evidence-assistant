import type { AskResponse, Citation, Passage } from "../types/index.js";
import { config } from "../config.js";
import { audit } from "../utils/logger.js";
import { generateClaims } from "./generation.service.js";
import { retrieve } from "./retrieval.service.js";
import { verifyClaims } from "./verification.service.js";

const MAX_CLAIMS = 3;

/**
 * The /ask pipeline. Declines happen at four gates (see each `decline` below):
 *   1. retrieve  - nothing found                          -> decline (code)
 *   2. generate  - Claude: out of scope / not covered      -> decline with Claude's reason
 *   3. verify    - every quote checked against its passage -> no claim survives: decline (code)
 *   4. assemble  - answer with [n] markers + citations (+ what the sources don't cover)
 */
export async function askService(question: string): Promise<AskResponse> {
  const log: Record<string, unknown> = { question, model: config.ANSWER_MODEL };
  const finish = (response: AskResponse) => {
    audit({ ...log, response }); // one line per question in logs/audit.jsonl, with the exact quotes given
    return response;
  };
  const decline = (reason: string) => finish({ status: "declined", reason, citations: [] });

  // 1. Retrieve
  const retrieved = await retrieve(question);
  log.retrieved = retrieved.map((r) => ({ id: r.passage.id, score: r.score }));
  if (retrieved.length === 0) return decline("No passages in the guidance sources matched this question.");

  // 2. Generate
  const generated = await generateClaims(question, retrieved);
  log.generated = generated;
  if (generated.status === "decline") return decline(generated.reason);

  // 3. Verify
  const { kept, dropped } = verifyClaims(generated.claims, retrieved.map((r) => r.passage));
  log.dropped = dropped;
  if (kept.length === 0) return decline("An answer could not be supported with exact quotes from the guidance sources.");

  // 4. Assemble: one citation per distinct (passage, quote); each claim gets its citations' [n] markers.
  const citations: Citation[] = [];
  const citationNumber = (passage: Passage, quote: string) => {
    let n = citations.findIndex((c) => sameSource(c, passage, quote)) + 1;
    if (n === 0) {
      citations.push(toCitation(citations.length + 1, passage, quote));
      n = citations.length;
    }
    return n;
  };
  // Claude puts the most important claims first, so if it overshoots we keep the first MAX_CLAIMS.
  log.cutClaims = Math.max(0, kept.length - MAX_CLAIMS);
  const sentences = kept.slice(0, MAX_CLAIMS).map(({ claim, sources }) => {
    const numbers = [...new Set(sources.map((s) => citationNumber(s.passage, s.support.quote)))];
    return `${claim.text.trim()} ${numbers.map((n) => `[${n}]`).join("")}`;
  });
  if (generated.notCovered.trim()) sentences.push(generated.notCovered.trim()); // if part of question not covered we should surface that

  return finish({ status: "answered", answer: sentences.join(" "), citations });
}

function toCitation(id: number, p: Passage, quote: string): Citation {
  const d = p.document;
  return {
    id,
    layer: d.layer,
    title: d.title,
    url: d.url,
    quote,
    section: p.section,
    page: p.page,
    publishedAt: d.firstPublishedAt,
    lastUpdatedAt: d.lastUpdatedAt,
    effectiveFrom: d.effectiveFrom,
  };
}

function sameSource(c: Citation, p: Passage, quote: string): boolean {
  return c.url === p.document.url && c.section === p.section && c.quote === quote;
}
