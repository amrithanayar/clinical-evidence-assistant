import type { Passage } from "../types.js";

/** Normalise whitespace, curly quotes and dashes so PDF/HTML quirks don't break matching. */
export function normalise(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True if `quote` appears verbatim (after normalisation) in the passage text. */
export function quoteIsInPassage(quote: string, passage: Passage): boolean {
  const q = normalise(quote);
  return q.length > 0 && normalise(passage.text).includes(q);
}
