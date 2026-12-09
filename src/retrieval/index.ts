import type { Passage } from "../types.js";

export interface ScoredPassage {
  passage: Passage;
  score: number;
}

// TODO: BM25 (minisearch) + embeddings, fused with reciprocal rank fusion.
export async function retrieve(_question: string, _k = 10): Promise<ScoredPassage[]> {
  throw new Error("retrieve() not implemented yet");
}
