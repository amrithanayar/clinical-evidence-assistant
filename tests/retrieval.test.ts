// Reciprocal rank fusion: merges keyword and meaning search results by rank.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reciprocalRankFusion } from "../src/services/retrieval.service.js";
import type { ScoredPassage } from "../src/types/index.js";
import { makePassage } from "./helpers.js";

const list = (...ids: string[]): ScoredPassage[] => ids.map((id, i) => ({ passage: makePassage({ id }), score: 100 - i }));

describe("reciprocalRankFusion", () => {
  it("ranks a passage found by both searches above ones found by only one", () => {
    const fused = reciprocalRankFusion([list("a", "shared"), list("b", "shared")]);
    assert.equal(fused[0].passage.id, "shared");
  });

  it("scores by rank: 1/(c + rank), summed across lists", () => {
    const fused = reciprocalRankFusion([list("a", "b"), list("b")], 60);
    const score = Object.fromEntries(fused.map((f) => [f.passage.id, f.score]));
    assert.equal(score.a, 1 / 61);
    assert.equal(score.b, 1 / 62 + 1 / 61);
  });

  it("ignores the raw scores, so different scales (BM25 vs cosine) can't dominate", () => {
    const keyword: ScoredPassage[] = [{ passage: makePassage({ id: "k" }), score: 9999 }];
    const vector: ScoredPassage[] = [{ passage: makePassage({ id: "v" }), score: 0.4 }];
    const fused = reciprocalRankFusion([keyword, vector]);
    assert.equal(fused[0].score, fused[1].score);
  });

  it("returns each passage once", () => {
    const fused = reciprocalRankFusion([list("a", "b"), list("b", "a")]);
    assert.equal(fused.length, 2);
  });

  it("handles empty lists (e.g. no embeddings)", () => {
    assert.deepEqual(reciprocalRankFusion([[], []]), []);
    assert.deepEqual(reciprocalRankFusion([list("a"), []]).map((f) => f.passage.id), ["a"]);
  });
});
