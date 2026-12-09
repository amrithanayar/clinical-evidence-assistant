// The superseded rule decides which Drug Safety Updates are never stored. Sentences are real ones from gov.uk.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { supersededSentence } from "../scripts/ingest/dsu.js";

describe("supersededSentence", () => {
  const drop = [
    "Post-publication note: this article has been superseded.",
    "Article date: June 2013 This article has been superseded. See the updated advice.",
    "The advice in this article is therefore superseded and all healthcare professionals should consult the October 2023 Drug Safety Update.",
    "The table of benefits and risks provided in the article below has been superseded with an updated version.",
    "As of January 2024, these materials have now been superseded by new safety and educational materials.",
    "This has now been superseded by an new Annual Risk Acknowledgement Form.",
    "Following this article, the MHRA published updated advice on restrictions for use of the IXCHIQ Chikungunya vaccine which supersedes this article.",
    "These temporary regulatory recommendations are no longer in force and have been withdrawn.",
    "The advice should no longer be consulted for guidance on the latest safety information about these medicines.",
  ];
  for (const text of drop) {
    it(`drops: "${text.slice(0, 60)}..."`, () => assert.ok(supersededSentence(text)));
  }

  const keep = [
    // the article itself is the newer advice
    "This supersedes previous advice regarding the prescribing, dispensing and interchangeability of different tacrolimus products.",
    // about a medicine, not the article
    "Carisoprodol shares many of the risks associated with barbiturates and has therefore been mainly superseded by relatively safer medicines.",
    "New advice was published in January 2024; see the latest Drug Safety Update.",
  ];
  for (const text of keep) {
    it(`keeps: "${text.slice(0, 60)}..."`, () => assert.equal(supersededSentence(text), null));
  }

  it("returns the sentence that matched, for the skip log", () => {
    assert.equal(supersededSentence("Intro text. This article has been superseded. More text."), "This article has been superseded.");
  });
});
