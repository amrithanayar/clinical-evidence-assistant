// Step 3 of /ask: check every claim against the passages, in code. A claim is only kept if EVERY
// quote it gives cites a passage we actually gave the model AND really appears in that passage's text.
import type { Passage } from "../types/index.js";
import type { Claim, Support } from "./generation.service.js";

/** Ignore differences that don't change the words: spacing, curly vs straight quotes, dash types, case. */
export function normalise(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * True if `quote` appears word for word (after normalising) in the passage's text, its section heading
 * or its document's title. All three are the source's own words, and the model sees all three.
 */
export function quoteIsInPassage(quote: string, passage: Passage): boolean {
  const q = normalise(quote);
  const sourceWords = [passage.text, passage.section, passage.document.title];
  return q.length > 0 && sourceWords.some((words) => normalise(words).includes(q));
}

export interface Verified {
  kept: { claim: Claim; sources: { support: Support; passage: Passage }[] }[];
  dropped: { claim: Claim; why: string }[];
}

//checks that the passages passed into claude are the same as the ones in response + quote is in the passge
export function verifyClaims(claims: Claim[], passages: Passage[]): Verified {
  const byId = new Map(passages.map((p) => [p.id, p]));
  const result: Verified = { kept: [], dropped: [] };

  for (const claim of claims) {
    const problem = claim.support.length === 0 ? "no quotes given" : claim.support.map((s) => checkSupport(s, byId.get(s.passageId))).find(Boolean);
    if (problem) result.dropped.push({ claim, why: problem });
    else result.kept.push({ claim, sources: claim.support.map((support) => ({ support, passage: byId.get(support.passageId)! })) });
  }
  return result;
}

/** Why this quote fails, or undefined if it's fine. */
function checkSupport(s: Support, passage: Passage | undefined): string | undefined {
  if (!passage) return "cites a passage that wasn't provided";
  if (!quoteIsInPassage(s.quote, passage)) return `quote not found in the cited passage: "${s.quote.slice(0, 80)}"`;
  return undefined;
}
