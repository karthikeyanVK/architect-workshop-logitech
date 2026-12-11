import { describe, expect, it } from "vitest";
import {
  precisionAtK,
  reciprocalRank,
  ndcgAtK,
  aggregate,
} from "./metrics";
import type { PerQueryResult } from "./metrics";

describe("precisionAtK", () => {
  it("returns fraction of top-k results that are relevant", () => {
    // relevant={A,B}, ranked=[C,A,B,D,E], k=3 → 2 hits in 3 → 2/3
    const ranked = ["C", "A", "B", "D", "E"];
    const relevant = new Set(["A", "B"]);
    expect(precisionAtK(ranked, relevant, 3)).toBeCloseTo(2 / 3, 10);
  });

  it("returns 0 when no relevant docs in top-k", () => {
    expect(precisionAtK(["C", "D", "E"], new Set(["A", "B"]), 3)).toBe(0);
  });

  it("returns 1 when all top-k are relevant", () => {
    expect(precisionAtK(["A", "B"], new Set(["A", "B"]), 2)).toBe(1);
  });

  it("returns 0 for k=0", () => {
    expect(precisionAtK(["A"], new Set(["A"]), 0)).toBe(0);
  });
});

describe("reciprocalRank", () => {
  it("returns 1/rank of the first relevant result", () => {
    // relevant={B}, ranked=[A,C,B] → B is at position 3 → RR = 1/3
    const ranked = ["A", "C", "B"];
    const relevant = new Set(["B"]);
    expect(reciprocalRank(ranked, relevant)).toBeCloseTo(1 / 3, 10);
  });

  it("returns 1 when first result is relevant", () => {
    expect(reciprocalRank(["A", "B", "C"], new Set(["A"]))).toBe(1);
  });

  it("returns 0 when no relevant doc is found", () => {
    expect(reciprocalRank(["A", "B", "C"], new Set(["Z"]))).toBe(0);
  });
});

describe("ndcgAtK", () => {
  it("returns 1.0 for a perfect ranking", () => {
    // relevant={A,B}, ranked=[A,B], k=2 — ideal order
    const ranked = ["A", "B"];
    const relevant = new Set(["A", "B"]);
    expect(ndcgAtK(ranked, relevant, 2)).toBeCloseTo(1.0, 10);
  });

  it("returns less than 1.0 but > 0 for a suboptimal ranking", () => {
    // relevant={A}, ranked=[B,A], k=2
    // DCG  = 0/log2(2) + 1/log2(3) = 1/log2(3)
    // IDCG = 1/log2(2) = 1
    // NDCG = 1/log2(3) ≈ 0.6309
    const ranked = ["B", "A"];
    const relevant = new Set(["A"]);
    const result = ndcgAtK(ranked, relevant, 2);
    expect(result).toBeGreaterThan(0);
    expect(result).toBeLessThan(1);
    expect(result).toBeCloseTo(1 / Math.log2(3), 10);
  });

  it("returns 0 when no relevant documents are present", () => {
    expect(ndcgAtK(["A", "B"], new Set(["Z"]), 2)).toBe(0);
  });

  it("returns 0 for k=0", () => {
    expect(ndcgAtK(["A", "B"], new Set(["A"]), 0)).toBe(0);
  });

  it("returns 0 for empty relevant set", () => {
    expect(ndcgAtK(["A", "B"], new Set<string>(), 5)).toBe(0);
  });
});

describe("aggregate", () => {
  const makeResult = (
    overrides: Partial<PerQueryResult> & { queryId: string },
  ): PerQueryResult => ({
    mode: "hybrid",
    ranked: ["A", "B", "C", "D", "E"],
    relevant: new Set(["A", "B"]),
    p5: 0.4,
    mrr: 1.0,
    ndcg5: 0.8,
    retrievalMs: 100,
    rerankMs: 0,
    tokens: 0,
    ...overrides,
  });

  it("computes means and cost across two results", () => {
    const results: PerQueryResult[] = [
      makeResult({ queryId: "q1", p5: 0.4, mrr: 1.0, ndcg5: 0.8, retrievalMs: 100, rerankMs: 50, tokens: 200 }),
      makeResult({ queryId: "q2", p5: 0.2, mrr: 0.5, ndcg5: 0.6, retrievalMs: 200, rerankMs: 60, tokens: 300 }),
    ];

    const agg = aggregate(results);

    expect(agg.mode).toBe("hybrid");
    expect(agg.queryCount).toBe(2);
    expect(agg.meanP5).toBeCloseTo(0.3, 10);
    expect(agg.meanMRR).toBeCloseTo(0.75, 10);
    expect(agg.meanNDCG5).toBeCloseTo(0.7, 10);
    expect(agg.meanRetrievalMs).toBeCloseTo(150, 10);
    expect(agg.meanRerankMs).toBeCloseTo(55, 10);
  });

  it("counts totalRerankCalls for results with rerankMs > 0", () => {
    const results: PerQueryResult[] = [
      makeResult({ queryId: "q1", rerankMs: 50, tokens: 100 }),
      makeResult({ queryId: "q2", rerankMs: 0, tokens: 50 }),
    ];
    const agg = aggregate(results);
    expect(agg.totalRerankCalls).toBe(1);
    expect(agg.totalTokens).toBe(150);
  });

  it("calculates estimatedCostUsd as totalRerankCalls / 1000 * 1 USD", () => {
    const results: PerQueryResult[] = Array.from({ length: 2000 }, (_, i) =>
      makeResult({ queryId: `q${i}`, rerankMs: 10, tokens: 100 }),
    );
    const agg = aggregate(results);
    expect(agg.totalRerankCalls).toBe(2000);
    expect(agg.estimatedCostUsd).toBeCloseTo(2.0, 10);
  });

  it("throws when given an empty array", () => {
    expect(() => aggregate([])).toThrow();
  });
});
