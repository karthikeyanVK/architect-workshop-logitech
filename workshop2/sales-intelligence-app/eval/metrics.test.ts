import { describe, expect, it } from "vitest";
import { cost, mean, ndcgAtK, percentile, precisionAtK, reciprocalRank } from "./metrics";

const labels = { a: 3, b: 0, c: 1, d: 2 };

describe("metrics", () => {
  it("precisionAtK", () => {
    expect(precisionAtK(["a", "b", "c", "x", "y"], labels)).toBeCloseTo(0.4);
    expect(precisionAtK(["a", "c"], labels, 2)).toBe(1);
    expect(precisionAtK([], labels)).toBe(0);
  });
  it("reciprocalRank", () => {
    expect(reciprocalRank(["b", "x", "c"], labels)).toBeCloseTo(1 / 3);
    expect(reciprocalRank(["a"], labels)).toBe(1);
    expect(reciprocalRank(["b", "x"], labels)).toBe(0);
  });
  it("ndcgAtK graded", () => {
    // ranked c(1),a(3): DCG = 1/1 + 7/log2(3); ideal a,d,c: 7 + 3/log2(3) + 1/2
    const dcg = 1 + 7 / Math.log2(3);
    const ideal = 7 + 3 / Math.log2(3) + 1 / 2;
    expect(ndcgAtK(["c", "a"], labels, 5)).toBeCloseTo(dcg / ideal, 10);
    expect(ndcgAtK(["a", "d", "c"], labels, 5)).toBeCloseTo(1, 10);
  });
  it("ndcgAtK truncates ideal to k and handles empty labels", () => {
    // k=1: ideal=7; ranked d => 3/7
    expect(ndcgAtK(["d"], labels, 1)).toBeCloseTo(3 / 7);
    expect(ndcgAtK(["a"], {}, 5)).toBe(0);
    expect(ndcgAtK(["a"], { a: 0 }, 5)).toBe(0);
  });
  it("mean/percentile nearest-rank", () => {
    expect(mean([])).toBe(0);
    expect(mean([1, 2, 6])).toBe(3);
    const v = [50, 10, 40, 20, 30];
    expect(percentile(v, 50)).toBe(30);
    expect(percentile(v, 95)).toBe(50);
    expect(percentile(v, 0)).toBe(10);
    expect(percentile([], 50)).toBe(0);
  });
  it("cost", () => {
    expect(cost(1000)).toBeCloseTo(1);
    expect(cost(10, 0.01)).toBeCloseTo(0.1);
  });
});
