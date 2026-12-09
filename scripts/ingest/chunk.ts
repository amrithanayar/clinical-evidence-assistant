// Chunking, in two steps that every source shares:
//   1. a reader cuts the document into BLOCKS: one paragraph / list item / table each, with its heading
//      (htmlToBlocks below for web pages; practice.ts has its own for markdown)
//   2. blocks become PASSAGES, the chunks that are stored, searched and quoted:
//        blocksToPassages   glue blocks under the same heading, up to ~220 words (normal articles)
//        onePassagePerBlock no gluing (lists of unrelated items, e.g. monthly round-ups)
// Passage text is always the source's own words, so quotes can be checked against it.
import * as cheerio from "cheerio";
import type { Element } from "domhandler";
import type { NewPassage } from "../../src/types/index.js";

export interface Block {
  section: string; // heading path, e.g. "GALILEO study design > Table: Preliminary findings"
  text: string;
  tableHeader?: string; // tables only: the header row, repeated if the table has to be split
}

export const cleanText = (s: string) => s.replace(/\s+/g, " ").trim();
const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

// ---------- Step 1: web page -> blocks ----------

export function htmlToBlocks(html: string): Block[] {
  const $ = cheerio.load(html);
  $("sup, script, style, img, figure, svg").remove(); // footnote numbers, images: not text

  const blocks: Block[] = [];
  let headings: string[] = []; // where we are: headings[1] = current h2, headings[2] = current h3...
  let box: { el: Element; headingsBefore: string[] } | null = null; // highlighted box we're inside, if any

  // Every element we care about, in the order it appears on the page.
  $("h1, h2, h3, h4, h5, h6, p, li, dt, dd, table").each((_, el) => {
    const tag = el.tagName.toLowerCase();

    // A heading inside a box (e.g. "Post-publication note") only titles that box:
    // once we're past the box, go back to the headings from before it.
    if (box && !$.contains(box.el, el)) {
      headings = box.headingsBefore;
      box = null;
    }

    if (/^h[1-6]$/.test(tag)) { // is this element a heading?
      const parent = el.parent as Element | null;
      if (!box && parent?.tagName === "div") box = { el: parent, headingsBefore: headings }; //
      const level = Number(tag[1]);
      headings = headings.slice(0, level - 1); // a new h2 forgets the previous h2's h3s
      headings[level - 1] = cleanText($(el).text()).replace(/:$/, "");
      return;
    }

    // Skip text already included in a bigger block: a <p> inside a list item, anything inside a table...
    // (a list item inside another list item is fine: nested bullets get their own block)
    const inside = (selector: string) => $(el).parents(selector).length > 0;
    if (inside("table, p, dt, dd") || (tag !== "li" && inside("li"))) return;

    const section = headings.filter(Boolean).join(" > ") || "Overview";

    if (tag === "table") {
      // One block for the whole table, one "cell | cell | cell" line per row.
      const rows = $(el).find("tr").toArray();
      const lines = rows.map((row) => cleanText($(row).children("th, td").toArray().map((c) => $(c).text()).join(" | ")));
      const hasHeader = $(rows[0]).children("th").length > 0;
      const text = lines.filter(Boolean).join("\n");
      if (text) blocks.push({ section, text, tableHeader: hasHeader ? lines[0] : undefined });
    } else {
      // A paragraph or list item: its text, without any nested list (those items get their own turn).
      const copy = $(el).clone();
      copy.find("ul, ol").remove();
      const text = cleanText(copy.text());
      if (text) blocks.push({ section, text });
    }
  });

  return blocks;
}

// ---------- Step 2: blocks -> passages ----------

/** Glue blocks under the same heading into passages of up to ~maxWords. maxWords set to 220 because roughly 2 paragraphs but can be changes */
export function blocksToPassages(blocks: Block[], maxWords = 220): NewPassage[] {
  const passages: NewPassage[] = [];
  let current: Block[] = [];

  const save = () => {
    if (current.length) passages.push({ section: current[0].section, page: null, text: current.map((b) => b.text).join("\n") });
    current = [];
  };

  for (const block of blocks.flatMap((b) => splitBigTable(b, maxWords))) {
    const newHeading = current.length > 0 && current[0].section !== block.section;
    const tooBig = wordCount(current.map((b) => b.text).join(" ")) + wordCount(block.text) > maxWords;
    if (newHeading || tooBig) save();
    current.push(block);
  }
  save();
  return passages;
}

/** No gluing: each block is its own passage. */
export function onePassagePerBlock(blocks: Block[]): NewPassage[] {
  return blocks.map((b) => ({ section: b.section, page: null, text: b.text }));
}

/**
 * A table too big for one passage is cut into groups of rows, each starting with the header row,
 * so no piece loses its column names. (Other long blocks stay whole: in practice there are none.)
 */
function splitBigTable(block: Block, maxWords: number): Block[] {
  if (!block.tableHeader || wordCount(block.text) <= maxWords) return [block];

  const [header, ...rows] = block.text.split("\n");
  const pieces: Block[] = [];
  let piece: string[] = [header];
  for (const row of rows) {
    if (piece.length > 1 && wordCount([...piece, row].join(" ")) > maxWords) {
      pieces.push({ ...block, text: piece.join("\n") });
      piece = [header];
    }
    piece.push(row);
  }
  pieces.push({ ...block, text: piece.join("\n") });
  return pieces;
}
