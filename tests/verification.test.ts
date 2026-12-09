// The quote check is the system's main defence against citations that point at text which doesn't
// say what the answer claims. These tests feed it deliberately bad citations and check they're caught.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalise, quoteIsInPassage, verifyClaims } from "../src/services/verification.service.js";
import { makeDocument, makePassage } from "./helpers.js";

const passage = makePassage({
  id: "dsu:fq#3",
  section: "Advice for healthcare professionals",
  text:
    "Systemic fluoroquinolones must now only be prescribed when other commonly recommended antibiotics are inappropriate.\n" +
    "The updated reporting incidence indicates a minimum frequency of between 1 and 10 per 10,000 patients.\n" +
    "Avoid coadministration of a corticosteroid with a fluoroquinolone.",
  document: makeDocument({ title: "Fluoroquinolone antibiotics: must now only be prescribed when other antibiotics are inappropriate" }),
});

describe("normalise", () => {
  it("ignores spacing, case, curly quotes and dash types", () => {
    assert.equal(normalise("  It’s  “STRONGLY”\n advised — now "), `it's "strongly" advised - now`);
  });
});

describe("quoteIsInPassage", () => {
  it("accepts an exact quote from the text", () => {
    assert.ok(quoteIsInPassage("must now only be prescribed when other commonly recommended antibiotics are inappropriate", passage));
  });

  it("accepts a quote with different spacing, capitals and quote marks", () => {
    assert.ok(quoteIsInPassage("AVOID  coadministration of a corticosteroid", passage));
  });

  it("accepts a quote from the section heading or the document title", () => {
    assert.ok(quoteIsInPassage("Advice for healthcare professionals", passage));
    assert.ok(quoteIsInPassage("Fluoroquinolone antibiotics: must now only be prescribed", passage));
  });

  it("rejects a quote with one word changed (must -> may)", () => { // eere on the side of caution
    assert.equal(quoteIsInPassage("fluoroquinolones may now only be prescribed", passage), false);
  });

  it("rejects a quote with a changed number", () => {
    assert.equal(quoteIsInPassage("between 1 and 10 per 1,000 patients", passage), false);
  });

  it("rejects a quote stitched together from the title and the text", () => {
    assert.equal(quoteIsInPassage("are inappropriate Systemic fluoroquinolones", passage), false);
  });

  it("rejects an empty quote", () => {
    assert.equal(quoteIsInPassage("   ", passage), false);
  });
});

describe("verifyClaims", () => {
  const other = makePassage({ id: "dsu:other#0", text: "Head lice products can ignite near a naked flame." });
  const passages = [passage, other];

  it("keeps a claim whose quotes all check out, paired with the real passage", () => {
    const { kept, dropped } = verifyClaims(
      [{ text: "Only use when others are inappropriate.", support: [{ passageId: "dsu:fq#3", quote: "must now only be prescribed" }] }],
      passages,
    );
    assert.equal(dropped.length, 0);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].sources[0].passage, passage);
  });

  it("drops a claim citing a passage the model was never given", () => {
    const { kept, dropped } = verifyClaims([{ text: "x", support: [{ passageId: "", quote: "must now only be prescribed" }] }], passages);
    assert.equal(kept.length, 0);
    assert.match(dropped[0].why, /wasn't provided/);
  });

  it("drops a real quote attributed to the wrong passage", () => {
    const { kept, dropped } = verifyClaims(
      [{ text: "x", support: [{ passageId: "dsu:other#0", quote: "must now only be prescribed" }] }],
      passages,
    );
    assert.equal(kept.length, 0);
    assert.match(dropped[0].why, /not found/);
  });

  it("drops the whole claim if any one of its quotes is bad", () => {
    const { kept, dropped } = verifyClaims(
      [
        {
          text: "Two facts.",
          support: [
            { passageId: "dsu:fq#3", quote: "must now only be prescribed" },
            { passageId: "dsu:fq#3", quote: "See Drug Safety Update December 2020 for more information." },
          ],
        },
      ],
      passages,
    );
    assert.equal(kept.length, 0);
    assert.equal(dropped.length, 1);
  });

  it("drops a claim with no quotes at all", () => {
    const { kept, dropped } = verifyClaims([{ text: "Unsupported.", support: [] }], passages);
    assert.equal(kept.length, 0);
    assert.match(dropped[0].why, /no quotes/);
  });

  it("checks each claim separately: good ones survive next to bad ones", () => {
    const { kept, dropped } = verifyClaims(
      [
        { text: "good", support: [{ passageId: "dsu:other#0", quote: "can ignite near a naked flame" }] },
        { text: "bad", support: [{ passageId: "dsu:other#0", quote: "are completely safe" }] },
      ],
      passages,
    );
    assert.deepEqual(kept.map((k) => k.claim.text), ["good"]);
    assert.deepEqual(dropped.map((d) => d.claim.text), ["bad"]);
  });
});
