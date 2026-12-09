// Practice protocol: the local markdown file (Appendix A of the brief), split on its headings.
import { readFileSync } from "node:fs";
import { saveDocument } from "../../src/repositories/passage.repository.js";
import type { NewPassage, SourceDocument } from "../../src/types/index.js";
import { type Block, blocksToPassages, cleanText } from "./chunk.js";
import { findDateAfter } from "./dates.js";
import type { IngestStats } from "./types.js";

export const PRACTICE_FILE = "data/raw/practice/quillbrook-protocol.md";

export async function ingestPractice(): Promise<IngestStats> {
  const markdown = readFileSync(PRACTICE_FILE, "utf8");
  const { title, passages } = parseMarkdown(markdown);

  if (passages.length === 0) {
    return { documents: 0, passages: 0, skipped: [{ link: PRACTICE_FILE, reason: "file has no content yet (paste Appendix A)" }] };
  }

  const doc: SourceDocument = {
    id: "practice:quillbrook-protocol",
    layer: "practice",
    title,
    url: PRACTICE_FILE, // the brief allows a file path for the practice layer
    firstPublishedAt: null,
    lastUpdatedAt: null,
    effectiveFrom: findDateAfter("Effective from", markdown), // e.g. "Effective from 1 September 2026."
    newerAdviceNote: null,
    articleType: "practice_protocol",
  };
  saveDocument(doc, passages);
  return { documents: 1, passages: passages.length, skipped: [] };
}

/**
 * Markdown -> passages. Headings (#, ##, ###) set the section; paragraphs and list items
 * become blocks. Markdown symbols (list markers, **bold**, `code`) are removed so the stored
 * text matches what a reader sees, which is what quotes are checked against.
 */
export function parseMarkdown(markdown: string): { title: string; passages: NewPassage[] } {
  const lines = markdown.replace(/<!--[\s\S]*?-->/g, "").split("\n");
  let title = "Quillbrook Medical Practice local protocol";
  const headings: string[] = []; // current heading path, e.g. ["Vaccines", "Fridge failure"]
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  const section = () => headings.filter(Boolean).join(" > ") || "Overview";
  const flushParagraph = () => {
    const text = stripInline(paragraph.join(" "));
    if (text) blocks.push({ section: section(), text });
    paragraph = [];
  };

  for (const line of lines) {
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    const listItem = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);

    if (heading) {
      flushParagraph();
      const level = heading[1].length;
      const text = stripInline(heading[2]);
      if (level === 1) title = text; // the document title, not a section
      else {
        headings.length = level - 2; // drop deeper headings from the path
        headings[level - 2] = text;
      }
    } else if (listItem) {
      flushParagraph();
      const text = stripInline(listItem[1]);
      if (text) blocks.push({ section: section(), text });
    } else if (line.trim() === "") {
      flushParagraph();
    } else {
      paragraph.push(line.trim());
    }
  }
  flushParagraph();

  return { title, passages: blocksToPassages(blocks) };
}

const stripInline = (s: string) =>
  cleanText(
    s
      .replace(/\*\*(.+?)\*\*|__(.+?)__/g, "$1$2") // bold
      .replace(/(?<![*\w])\*(?!\s)(.+?)\*(?!\w)|(?<!\w)_(.+?)_(?!\w)/g, "$1$2") // italics
      .replace(/`([^`]+)`/g, "$1") // inline code
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"), // links -> link text
  );
