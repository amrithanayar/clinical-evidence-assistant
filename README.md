# Clinical Evidence Assistant (Asterix take-home)

NOTE: I definately spent more than 4 hours on this sorry lost track of time a little, a rough estimate would be like 6 hours maybe

Ask a clinical question and get a short answer built **only** from trusted sources, where every claim carries
a citation with the exact supporting text and a link. If the sources don't cover the question, the assistant
declines and says why.

Sources ("layers"):
| Layer | Source | Status |
|---|---|---|
| `national_safety` | MHRA Drug Safety Updates (gov.uk APIs) | ✅ 838 articles |
| `practice` | Quillbrook Medical Practice local protocol | ✅ 1 document, 5 sections |
| `national_reference` | UKHSA Green Book | ❌ not built (see "What I cut") |

## Run it

```bash
npm install
cp .env.example .env   # add your keys
npm run ingest         # download, chunk, store and embed the sources (~2 min first time)
npm start              # POST http://localhost:3000/ask
```

```bash
curl -s localhost:3000/ask -H 'content-type: application/json' -d '{"question":"Is there a safety warning about head lice treatments and fire?"}'
```

```bash
npm test           
```

### Environment variables
| Name | Required | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | yes | Answer generation |
| `ANSWER_MODEL` | no | Defaults to `claude-opus-5-5`; any Claude model works (e.g. `claude-sonnet-5-5`) |
| `VOYAGE_API_KEY` | recommended | Embeddings for meaning search; without it retrieval is keyword-only |
| `EMBEDDING_MODEL` | no | Defaults to `voyage-3.5` |
| `PORT` | no | Defaults to 3000 |
| `DB_PATH` | no | SQLite corpus file, defaults to `data/corpus.db` |
| `AUDIT_LOG_PATH` | no | JSONL audit log, defaults to `logs/audit.jsonl` |

## How it works

There are two separate parts:

### 1. Ingestion: getting the sources ready (`scripts/ingest/`)
- **Download.** Every Drug Safety Update is listed from the gov.uk search API and downloaded from the content
  API. Responses are cached in `data/raw/`, so re-running doesn't hit gov.uk again. The practice protocol is
  read from `data/raw/practice/`.
- **Drop out-of-date articles.** If an article says anything in it has been superseded ("this article has been
  superseded", "the table … has been superseded", "no longer in force"…), it is **not stored at all**
  (33 articles). If an article only says newer advice has been published since, it is kept, with that
  note stored so answers can mention it (33 articles).
- **Label each article.** Its type (safety advice, monthly round-up, reporting campaign…, see Assumptions)
  and its real date. Older articles use their "Article date: January 2011" line rather than the date
  gov.uk migrated them.
- **Chunk.** Each page is cut into *blocks* (a paragraph, list item or table, with its heading path, e.g.
  "Advice for healthcare professionals"). Blocks under the same heading are joined into *passages* of up
  to ~220 words, which are what get searched and quoted. Tables are kept whole, or split by rows with the
  header repeated. Monthly round-ups are lists of unrelated notices, so each notice is its own passage
  rather than being mixed together. The practice protocol is one passage per section.
- **Save and embed.** Passages go into SQLite, with a keyword index and a Voyage embedding (a "meaning
  vector") each. Re-running updates rows in place and only embeds new or changed text.

### 2. Search (`src/services/retrieval.service.ts`)
Two searches run side by side:
- **Keyword search** (BM25): good at exact drug names like "isotretinoin".
- **Meaning search** (embeddings): good at paraphrases, e.g. "fire risk" finding "flammable".

Their results are merged by **rank** (reciprocal rank fusion), because their scores are on different
scales. The merged score is then weighted by article type (full safety advice ranks above round-ups) and
boosted for "Advice for healthcare professionals" sections. The top 10 passages go to the model.

### 3. Answer (`src/services/generation.service.ts`)
Claude gets the question plus the 10 passages, each labelled `P1`…`P10` with its source, title, section,
date and any "newer advice" note. It must reply in a fixed JSON shape (enforced by the API), either:
- **up to 3 claims**, each a one-sentence statement with one or more **exact quotes** and the passage each
  came from, plus a `not_covered` line for any part of the question the sources don't answer; or
- **a decline**, with a one- or two-sentence reason.

The prompt rules: use only these passages; give dates and never present older advice as the latest; say
clearly whether something is a local practice rule or national guidance; decline rather than stretch
loosely related passages.

### 4. Verify (`src/services/verification.service.ts`)
This is where the system stops trusting the model. For **every quote in every claim**, code checks that:
1. it cites a passage we actually gave the model, and
2. the quote really appears in that passage (its text, section heading or article title), ignoring only
   spacing, capitals, quote-mark and dash styles.

If any quote in a claim fails, the **whole claim is dropped** and the reason logged. Each citation's title,
link, layer and dates come from **our database, never from the model**, so it can't invent a URL or a date.

### 5. Respond (`src/services/ask.service.ts`)
Surviving claims become the answer, each followed by its citation numbers, then the `not_covered` sentence
if there is one. Every question, however it ends, writes one line to `logs/audit.jsonl`: the question, the
retrieved passages, the model's raw reply, any dropped claims and why, and the final response.

### When does it decline?
The rule: **only answer what can be backed by an exact quote from the sources.** It declines when:
1. **search finds nothing** (rare, since meaning search always returns its closest passages);
2. **the model judges the passages don't answer it**, or the question is out of scope (a decision about an
   individual patient, an emergency, not clinical), and its reason is passed on; or
3. **no claim survives verification**, so there is nothing trustworthy left to say.

A **partly answerable** question is answered for the part the sources cover, and the answer says what isn't
covered (e.g. "The sources do not give ciprofloxacin dosing for a UTI.").

### How it keeps older advice from looking like the latest
- Superseded articles are never stored (see Ingestion).
- Every passage carries its article's date, and "newer advice" notes are shown to the model.
- The prompt requires dates and naming the most recent advice. For example, asked whether codeine linctus is
  still over the counter, it answers from the 2024 reclassification, not the 2023 consultation.

## Project structure

```
src/
  server.ts                Express setup, error handler, starts the server
  routes/ask.route.ts      POST /ask: validates the question (Zod), calls the ask service
  services/                the pipeline: ask -> retrieval (+ embedding) -> generation -> verification
  repositories/            SQLite access; the only code that runs SQL
  config.ts                reads and checks environment variables
  errors/ utils/ types/    AppError, logger + audit log, shared types
scripts/ingest/            offline ingestion (npm run ingest), not part of the request path
tests/                     unit tests (npm test)
```

## Storage

Chose SQLite: one file, no server to run.

- `documents`: one row per source article (Drug Safety Update, practice protocol; Green Book chapters later).
- `passages`: one row per chunk, with its section heading, the exact source text, and its embedding.
- `passages_fts`: FTS5 keyword index (BM25) over title + section + text.
- Embeddings (Voyage) are stored as blobs on `passages` and compared in memory with cosine similarity
  (milliseconds at this corpus size).

Production should use Postgres + pgvector (e.g. Supabase), with an index for vector search.

## Assumptions
1. For Drug Safety Updates I broke articles into broad categories and weighted them in search based on my
   own judgement of what people will mostly be asking about:
   | Type | Articles | Weight | Why |
   |---|---|---|---|
   | Safety advice | 620 | 1.0 | the core content people will query |
   | Monthly letters round-up | 117 | 0.85 | one-line summaries; still the only source for "was there a letter about X?" |
   | Medical device alerts round-up | 32 | 0.85 | as above, for device alerts and recalls |
   | COVID-19 round-up | 20 | 0.85 | as above |
   | Other / general | 36 | 0.75 | explainers and announcements, rarely clinical advice |
   | Yellow Card reporting campaigns | 13 | 0.6 | "please report reactions": right for reporting questions, noise otherwise |
   | Practice protocol | 1 | 1.0 | local rules; short and specific, so they rank first on their own when relevant |
2. When a question is only partly answerable, answer the part the sources cover and say what isn't covered,
   rather than declining the whole question.
3. A user is a clinician or practice staff member asking about guidance, not about an individual patient.

## Decisions
- **Hybrid search, merged by rank.** Keyword search catches exact drug names, meaning search catches
  paraphrases. RRF merges them by position because BM25 and cosine scores aren't comparable.
- **Chunk by heading path.** Headings in these articles mark real topics ("Advice for healthcare
  professionals"), so each passage stays on one topic and its section can be shown in the citation.
  Round-ups are the exception (one heading, many unrelated notices), so they're one passage per notice.
- **Quotes verified in code, not just requested in the prompt.** The model returns claims with exact quotes;
  code checks every quote against the passage and drops claims that fail. Citation details (link, dates,
  layer) come from the database, never the model.
- **Superseded advice is dropped at ingestion,** not left for the model to sort out, so it can never be
  cited. Anything with a superseded part is dropped (cautious: a clinician can't tell which part is stale).
- **No minimum search score.** Search always returns its closest passages, so declining is decided by the
  model reading them, backed by quote verification. I'd want to observe real cases before choosing a
  threshold (see next steps).
- **Model: Claude Opus 5.5.** The task needs exact quoting, judgement about when to decline, and reasoning
  about dates, and a wrong citation is the costliest failure. It costs ~3¢ and ~5s per question. The model
  is one setting (`ANSWER_MODEL`), so a cheaper model can be swapped in and compared.
- **Embeddings: Voyage `voyage-3.5`** (1024 dimensions), with separate query/document modes.
- **Natural keys as IDs** (`dsu:<slug>`, `dsu:<slug>#<n>`) so re-ingestion is idempotent: the same article
  always updates the same row. In production I'd use a generated UUID as the ID plus a unique dedupe key on
  source + URL.

## Known failures
- **Claims based on a "newer advice" note are dropped.** Found while testing. The model sees each article's newer-advice note but
  verification only accepts quotes from the passage text, section or title. In the valproate question the
  model tried to say June 2025 materials were the latest; the claim was correctly dropped, but the answer
  still ends "The sources do not describe the content of the June 2025 updated materials", which refers to
  something the user never saw.
- **Verification checks a quote exists, not that it means what the claim says.** A claim that overstates
  its quote would get through.
- **Declines aren't checked.** If the model wrongly declines an answerable question, nothing catches it.
- **No Green Book Ingestion,**
- **Errors from Claude or Voyage return a generic 500** and aren't written to the audit log.

## What I cut / next steps
- **Green Book ingestion** (cut). Next: parse the chapter PDFs with page numbers so citations can give a page.
- **Evaluation** Next: a set of 15–20+ questions covering safety advice, latest-advice
  date traps, the practice protocol, mixed local + national, partly answerable and should-decline questions,
  with automatic checks (status, layers cited, every quote re-checked against the database) plus reading the
  answers by hand.
- **Check quotes *support* claims:** a code check that numbers, doses and drug names in a claim appear in
  its quotes; and an independent check by a different model (or a meaning-similarity check) that sees only
  the claim and its quotes.
- **Retry instead of dropping:** when verification fails, retry the claim, or try the next best passages.
- **Decline earlier and cheaper:** record the best meaning-search similarity for each question, and if the
  data shows a clear gap between answerable and off-topic questions, add a minimum score below which
  we decline without calling the model. I'd want to observe real cases before choosing it.
- **Weight by publish date in ranking,** rather than leaving "which is newest" entirely to the model.
- **RRF only uses positions,** so a passage that's a much better match than the next one gets no extra
  credit. Worth comparing with a weighted score merge or a re-ranker.
- **Stable passage IDs:** IDs are position-based (`#2`), so they can shift if an article changes. Use content
  hashes, with a UUID primary key and a dedupe key on source + URL.
- **More tests** for the ask pipeline and ingestion, and a clinician-reviewed evaluation, also run on
  Sonnet 5.5 and Haiku 5.5 to see if a cheaper model gives the same results.
- **Production basics:** authentication, per-user rate limiting (each question costs a model call),
  monitoring (decline rate, dropped-claim rate from the audit log), pgvector, and refreshing embeddings
  without a server restart.

## AI usage
See [`AI_NOTES.md`](AI_NOTES.md).

## Attribution
Contains public sector information licensed under the Open Government Licence v3.0.
