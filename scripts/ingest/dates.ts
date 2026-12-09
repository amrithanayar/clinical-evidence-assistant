const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/**
 * Find a written date after a label, e.g. ("Effective from", "Effective from 1 September 2026") -> "2026-09-01".
 * A date with no day ("Article date: August 2007") gives month precision: "2007-08".
 * ISO strings sort correctly either way, so "which is newest" still works.
 */
export function findDateAfter(label: string, text: string): string | null {
  const m = text.match(new RegExp(`${label}:?\\s*(?:(\\d{1,2})\\s+)?([A-Za-z]+)\\s+(\\d{4})`, "i"));
  if (!m) return null;
  const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (month === 0) return null;
  const mm = String(month).padStart(2, "0");
  return m[1] ? `${m[3]}-${mm}-${m[1].padStart(2, "0")}` : `${m[3]}-${mm}`;
}

/** gov.uk timestamps -> YYYY-MM-DD. */
export const toDate = (timestamp?: string | null) => (timestamp ? timestamp.slice(0, 10) : null);
