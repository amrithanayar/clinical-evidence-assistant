import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "../config.js";

let db: Database.Database | undefined;

/** Open (and create if needed) the SQLite corpus. One shared connection per process. */
export function getDb(): Database.Database {
  if (db) return db;
  mkdirSync(dirname(config.DB_PATH), { recursive: true });
  db = new Database(config.DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

const SCHEMA = `
-- One row per source document: a Green Book chapter, a Drug Safety Update article, the practice protocol.
CREATE TABLE IF NOT EXISTS documents (
  id                 TEXT PRIMARY KEY,   -- 'gb:<slug>', 'dsu:<slug>', 'practice:quillbrook'
  layer              TEXT NOT NULL CHECK (layer IN ('national_reference', 'national_safety', 'practice')),
  title              TEXT NOT NULL,
  url                TEXT NOT NULL,      -- gov.uk page, or file path for the practice protocol
  first_published_at TEXT,               -- ISO date
  last_updated_at    TEXT,               -- ISO date, from gov.uk public_updated_at
  effective_from     TEXT,               -- ISO date the guidance applies from (see SourceDocument.effectiveFrom)
  newer_advice_note  TEXT,               -- set when the source says newer advice has been published
  article_type       TEXT                -- Drug Safety Updates only: safety_advice, letters_roundup, ... (see ArticleType)
);

-- One row per chunk of a document. Citations quote from passages.text.
CREATE TABLE IF NOT EXISTS passages (
  id          TEXT PRIMARY KEY,          -- '<document_id>#<ordinal>'
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  ordinal     INTEGER NOT NULL,          -- position within the document
  section     TEXT NOT NULL,             -- heading the chunk sits under
  page        INTEGER,                   -- PDF page (Green Book only)
  text        TEXT NOT NULL,             -- exact source words, never edited
  is_advice   INTEGER NOT NULL DEFAULT 0, -- 1 if from an "Advice for/to ..." section
  embedding   BLOB,                      -- Float32Array bytes, NULL until embedded
  UNIQUE (document_id, ordinal)
);

-- Keyword index (BM25). Filled explicitly by the repository alongside passages.
-- title is copied from documents so a match on the document title counts.
CREATE VIRTUAL TABLE IF NOT EXISTS passages_fts USING fts5(
  passage_id UNINDEXED, title, section, text,
  tokenize = 'porter unicode61'
);
`;
