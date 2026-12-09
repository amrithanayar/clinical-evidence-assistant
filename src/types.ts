export type Layer = "national_reference" | "national_safety" | "practice";

/** One retrievable chunk of a source document, with everything needed to cite it. */
export interface Passage {
  id: string;
  layer: Layer;
  title: string;
  section: string;
  url: string;
  publishedAt: string | null; // ISO date; null when the source has none
  text: string;
}

export interface Citation {
  id: number;
  layer: Layer;
  title: string;
  url: string;
  quote: string; // verbatim from the passage
  publishedAt?: string | null;
}

export type AskResponse =
  | { status: "answered"; answer: string; citations: Citation[] }
  | { status: "declined"; reason: string; citations: [] };
