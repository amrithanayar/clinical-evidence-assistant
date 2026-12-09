// Small builders so each test only spells out the fields it cares about.
import type { Passage, SourceDocument } from "../src/types/index.js";

export function makeDocument(overrides: Partial<SourceDocument> = {}): SourceDocument {
  return {
    id: "dsu:example",
    layer: "national_safety",
    title: "Example medicine: risk of example harm",
    url: "https://www.gov.uk/drug-safety-update/example",
    firstPublishedAt: "2024-01-22",
    lastUpdatedAt: "2024-01-22",
    effectiveFrom: "2024-01-22",
    newerAdviceNote: null,
    articleType: "safety_advice",
    ...overrides,
  };
}

export function makePassage(overrides: Partial<Passage> = {}): Passage {
  return {
    id: "dsu:example#0",
    ordinal: 0,
    section: "Advice for healthcare professionals",
    page: null,
    text: "Example text.",
    document: makeDocument(),
    ...overrides,
  };
}
