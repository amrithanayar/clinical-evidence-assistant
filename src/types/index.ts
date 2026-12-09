export type Layer = "national_reference" | "national_safety" | "practice";

/** What kind of document this is (null for the Green Book). */
export type ArticleType =
  | "safety_advice" // "Drug: issue" articles, with or without an advice box (older ones have none): the core content
  | "letters_roundup" // monthly "Letters and drug alerts sent to healthcare professionals in ..."
  | "device_alerts_roundup" // "Medical Device Alerts issued in ..."
  | "covid_roundup" // "COVID-19 vaccines and medicines: updates for ..."
  | "reporting_campaign" // asks clinicians to report reactions / Yellow Card news
  | "general" // committee explainers, programme reviews, announcements
  | "practice_protocol"; // the Quillbrook local protocol

/** A source document: one Green Book chapter, one Drug Safety Update, or the practice protocol. */
export interface SourceDocument {
  id: string;
  layer: Layer;
  title: string;
  url: string;
  firstPublishedAt: string | null;
  lastUpdatedAt: string | null;
  /**
   * The date this guidance applies from - what "latest advice" is judged by.
   * Drug Safety Update: publication date. Green Book: last updated (current version).
   * Practice protocol: its "Effective from" date.
   */
  effectiveFrom: string | null;
  /** Set when the source says newer advice has since been published (shown with the answer). */
  newerAdviceNote: string | null;
  articleType: ArticleType | null;
}

/** One chunk of a document, as produced by ingestion. */
export interface NewPassage {
  section: string;
  page: number | null;
  text: string;
  /** From an "Advice for/to ..." section: the source's own actionable advice, given priority. */
  isAdvice?: boolean;
}

/** A stored chunk, joined with its document so it can be cited. */
export interface Passage extends NewPassage {
  id: string;
  ordinal: number;
  document: SourceDocument;
}

export interface ScoredPassage {
  passage: Passage;
  score: number;
}

export interface Citation {
  id: number;
  layer: Layer;
  title: string;
  url: string;
  quote: string; // verbatim from the passage
  section?: string;
  page?: number | null;
  publishedAt?: string | null;
  lastUpdatedAt?: string | null;
  effectiveFrom?: string | null;
}

export type AskResponse =
  | { status: "answered"; answer: string; citations: Citation[] }
  | { status: "declined"; reason: string; citations: [] };
