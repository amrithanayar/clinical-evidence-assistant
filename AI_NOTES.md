# How I used AI

## Tools
- **Claude Code (Claude Opus 5.5)** as a pair programmer: writing and refactoring code, running checks, and proposing options for me to choose between.
- **Claude Opus 5.5** inside the product itself, to write answers from retrieved passages (see README).
- **Voyage `voyage-3.5`** for embeddings.

I'm new to TypeScript, so I used the assistant heavily for writing code. I set the direction, made the design decisions, and read through to understand every file until I could defend it. I usually asked for the options and their trade-offs before anything was built. I kept a few rules throughout: no commits without my OK, API keys only in a gitignored `.env`, and I ran the full ingests myself.

## What I handed over
- **Ran through some data analysis to understand the formats of each source before designing**
- **Most of the code was typed by the assistant:**
  - the gov.uk fetching and caching,
  - the HTML chunker,
  - the SQLite schema and upserts,
  - hybrid retrieval (BM25 + embeddings + RRF),
  - the `/ask` pipeline (generation, quote verification, assembly, audit log),
  - the unit tests,
  - a 20-question evaluation runner used during development (not included in the submission).
- **The first draft of the answer prompt** and the structured reply format.
- **Investigations I asked for:** sampling articles to see which have "Advice for healthcare professionals" sections, counting article types, finding example round-up articles, and comparing chunker output before and after each refactor.

## What I wrote or changed myself
- **Scope:** only Drug Safety Update articles, filtered from the gov.uk search/content APIs (excluding other `government/organisations` results), plus the practice protocol. I deferred the Green Book due to time contraint.
- **Article types and ranking:** I went through the corpus and grouped articles into rough categories (safety advice, monthly letters round-ups, device alert round-ups, COVID round-ups, Yellow Card campaigns, other). I set the classification rules and their order, and decided to have each type to get a ranking weight. With the assumption that "Advice for healthcare professionals" sections get priority.

- **Chunker:** I wanted it to be a simple implementation since this was the first time I've done anything similar, and went with a single flat loop over elements in page order as opposed to a recursive approach.
- **Auditability:** I didn't like delete-and-reinsert when re-ingesting and wrote updates in place (upserts) instead.(ideally for auditability anything we delete or update should be recorded seperately anyway, but that was not in scope)
- **Practice protocol:** updated the ingestion to use one passage per `##` section instead of one big chunk; kept in `data/raw/practice/`; its own article type.
- **Retrieval:** I removed the "reserved practice slots", which forced two practice passages into every answer. They padded off-topic questions with irrelevant passages, which works against declining.
- **Declining and partial answers:** I chose to answer the covered part of a question and say what isn't covered, rather than declining the whole question.
- **Model choice:** Opus 5.5 for answers since in terms of cost and reasoning felt the most resonable. I prioritised the ability to reason and follow rules (Did use Haiku 5.5 when testing and building since cheaper). In a prod environment could probs even use Fable 5.2 or another provider as a back up if Opus 5.5 was to not pass verification
- - **Older advice:**
  - If an article says it has been **superseded**,  decided to drop it entirely.
  - If newer advice merely **builds on** it, keep it, but store a "newer advice" note and its date so it is never shown as the latest.
  - Older articles use their **"Article date:"** rather than the 2014 migration date.
- 

## Where the AI was wrong (and how I caught it)
- **Round-ups:** assistant wrote the ingesting on different article types as the same namely the round up articles which meant there were unrelated notices stored under the same heading which made embedding less effective. So added seperate logic for creating the passages for the round up articles to split the links into their own articles
- **Forced practice passages.** The reserved slots added an unrelated local rule to almost every question (e.g. the travel clinic rule on a fluoroquinolone question). I caught this by asking what happens when nothing in the protocol is relevant. We removed them.
- **Claims saying more than their quote.** With "one quote per claim" plus "be concise", Claude merged several points under a single quote (e.g. listing four situations with a quote covering one). We found it by reading claims against quotes in the audit log. The fix was structural, not just more prompting: a claim can carry several quotes, and every quote is verified.
- **The quote check was too strict.** It rejected a quote taken from the article's title, which dropped the single most important point of an answer. We allowed quotes from the title and section heading, and added a test that a quote stitched across title and text is still rejected.
- **A made-up quote from the answer model.** Claude cited "See Drug Safety Update December 2020 for more information" as article text. Verification dropped the claim before it reached the user.
- **Smaller slips:**
  - a manual SQL delete left orphan passages that had to be cleaned up and re-embedded;
  - some article's date was stuck on the 2014 migration date, so added logic to check for in article dates
  - one unit test had a mistake in its own HTML.
- **Process:** the assistant once started a full ingest (which re-embeds everything and costs money) without asking. I stopped it, and from then on I ran ingests myself.

## How I checked its work
- **Snapshot comparisons:** after every chunker change, the full-corpus output was compared with the previous version, to understand differences
- **Reading real data:** I opened the database after ingest and read skipped and flagged articles, and passages, against the live gov.uk pages.
- **Running real questions** and checking sources
- **Unit tests** (`npm test`, 43 tests), including deliberately bad citations (a changed word, a changed number, a wrong article, stitched quotes) and the superseded rule on real gov.uk sentences.
- **Line-by-line walkthroughs:** I went through the codebase to make sure I understood how exactly the ingestion and retrieval process was written

