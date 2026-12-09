// `npm run ingest`   Drug Safety Updates + practice protocol, then embeddings
import { config } from "../../src/config.js";
import { countByLayer } from "../../src/repositories/passage.repository.js";
import { ingestDsu } from "./dsu.js";
import { embedMissing } from "./embed.js";
import { ingestPractice } from "./practice.js";
import type { IngestSource } from "./types.js";

const sources: IngestSource[] = [
  { name: "Drug Safety Update", run: ingestDsu },
  { name: "Practice protocol", run: ingestPractice },
];

// Run all sources at the same time: their downloads overlap while each waits on the network.
// Each source catches its own error, so one failing doesn't stop the others.
await Promise.all(
  sources.map(async ({ name, run }) => {
    const t0 = Date.now();
    try {
      const stats = await run();
      const seconds = ((Date.now() - t0) / 1000).toFixed(0);
      console.log(`${name}: ${stats.documents} documents, ${stats.passages} passages, ${stats.skipped.length} skipped (${seconds}s)`);
      // one line per reason that repeats a lot (e.g. 150 round-ups), otherwise one line per article
      const byReason = new Map<string, typeof stats.skipped>();
      for (const s of stats.skipped) byReason.set(s.reason, [...(byReason.get(s.reason) ?? []), s]);
      for (const [reason, items] of byReason) {
        if (items.length > 3) console.log(`  skipped ${items.length}: ${reason}`);
        else for (const s of items) console.log(`  skipped ${s.link}: ${reason}`);
      }
      for (const f of stats.flagged ?? []) console.log(`  flagged ${f.link}: ${f.note}`);
    } catch (err) {
      console.error(`${name}: FAILED - ${(err as Error).message}`);
      process.exitCode = 1;
    }
  }),
);

// Embeddings run after all sources are saved, so they cover everything new.
if (config.VOYAGE_API_KEY) await embedMissing();
else console.log("VOYAGE_API_KEY not set: skipping embeddings (keyword search still works)");

console.log("Corpus:", countByLayer());
