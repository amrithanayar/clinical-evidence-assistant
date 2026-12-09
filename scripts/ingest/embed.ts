import { embed, embeddingText } from "../../src/services/embedding.service.js";
import { getPassagesWithoutEmbedding, saveEmbedding } from "../../src/repositories/passage.repository.js";

const BATCH = 64;

/** Embed every passage that doesn't have an embedding yet. Safe to re-run: picks up where it stopped. */
export async function embedMissing(): Promise<void> {
  let total = 0;
  for (;;) {
    const batch = getPassagesWithoutEmbedding(BATCH);
    if (batch.length === 0) break;
    const vectors = await embed(batch.map(embeddingText), "document");
    batch.forEach((p, i) => saveEmbedding(p.id, vectors[i]));
    total += batch.length;
    console.log(`embedded ${total}`);
  }
}
