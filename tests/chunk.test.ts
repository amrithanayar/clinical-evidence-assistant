// The chunker decides what text can be quoted and which heading it sits under.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blocksToPassages, htmlToBlocks, type Block } from "../scripts/ingest/chunk.js";

describe("htmlToBlocks", () => {
  it("gives each paragraph its full heading path", () => {
    const blocks = htmlToBlocks("<h2>Advice</h2><h3>For prescribers</h3><p>Check renal function.</p><h2>Background</h2><p>Some history.</p>");
    assert.deepEqual(blocks.map((b) => [b.section, b.text]), [
      ["Advice > For prescribers", "Check renal function."],
      ["Background", "Some history."],
    ]);
  });

  it("a new h2 forgets the previous h2's h3", () => {
    const blocks = htmlToBlocks("<h2>A</h2><h3>A1</h3><p>one</p><h2>B</h2><p>two</p>");
    assert.equal(blocks[1].section, "B");
  });

  it("a new h3 forgets the previous h3 but not h2", () => {
    const blocks = htmlToBlocks("<h2>A</h2><h3>A1</h3><p>one</p><h3>B</h3><p>two</p>");
    assert.equal(blocks[1].section, "A > B");
  });

  it("uses 'Overview' before any heading", () => {
    assert.equal(htmlToBlocks("<p>Intro.</p>")[0].section, "Overview");
  });

  it("nested bullets get their own block, without duplicating them in the parent", () => {
    const blocks = htmlToBlocks("<ul><li>Parent<ul><li>Child</li></ul></li></ul>");
    assert.deepEqual(blocks.map((b) => b.text), ["Parent", "Child"]);
  });

  it("turns a table into one block with a 'cell | cell' line per row and remembers the header", () => {
    const blocks = htmlToBlocks("<table><tr><th>Drug</th><th>Risk</th></tr><tr><td>X</td><td>Burns</td></tr></table>");
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].text, "Drug | Risk\nX | Burns");
    assert.equal(blocks[0].tableHeader, "Drug | Risk");
  });

  it("drops footnote markers", () => {
    const [block] = htmlToBlocks("<p>See the letter<sup>1</sup> for details.</p>");
    assert.equal(block.text, "See the letter for details.");
  });
});

describe("blocksToPassages", () => {
  const block = (section: string, words: number): Block => ({ section, text: Array(words).fill("word").join(" ") });

  it("glues blocks under the same heading into one passage", () => {
    const passages = blocksToPassages([block("A", 10), block("A", 10)]);
    assert.equal(passages.length, 1);
    assert.equal(passages[0].text.split("\n").length, 2);
  });

  it("starts a new passage at a new heading", () => {
    const passages = blocksToPassages([block("A", 10), block("B", 10)]);
    assert.deepEqual(passages.map((p) => p.section), ["A", "B"]);
  });

  it("starts a new passage before going over the word limit", () => {
    const passages = blocksToPassages([block("A", 150), block("A", 100)], 220);
    assert.equal(passages.length, 2);
  });

  it("splits a big table by rows and repeats the header on every piece", () => {
    const header = "Drug | Risk";
    const rows = Array.from({ length: 30 }, (_, i) => `drug${i} | ${"risk ".repeat(9).trim()}`);
    const table: Block = { section: "T", text: [header, ...rows].join("\n"), tableHeader: header };
    const passages = blocksToPassages([table], 100);
    assert.ok(passages.length > 1);
    for (const p of passages) assert.equal(p.text.split("\n")[0], header);
    const allRows = passages.flatMap((p) => p.text.split("\n").slice(1));
    assert.deepEqual(allRows, rows); // every row kept exactly once, in order
  });
});
