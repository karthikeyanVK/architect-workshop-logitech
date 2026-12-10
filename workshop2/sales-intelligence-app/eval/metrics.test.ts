import { describe, expect, it } from "vitest";
import { checkFormat, citedIds, contextPrecision, contextRecall, cost, mean, ndcgAtK, NO_INFO, percentile, precisionAtK, reciprocalRank } from "./metrics";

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

describe("context metrics", () => {
  it("contextPrecision is rank-weighted", () => {
    // relevant at ranks 1 and 3: (1/1 + 2/3) / 2
    expect(contextPrecision(["a", "x", "c"], labels)).toBeCloseTo((1 + 2 / 3) / 2);
    // same set, relevant later -> lower
    expect(contextPrecision(["x", "a", "c"], labels)).toBeLessThan(contextPrecision(["a", "c", "x"], labels));
    expect(contextPrecision(["b", "x"], labels)).toBe(0);
    expect(contextPrecision(["x", "x", "a"], labels, 2)).toBe(0);
  });
  it("contextRecall counts grade >= 2 within k", () => {
    expect(contextRecall(["a", "c"], labels)).toBeCloseTo(0.5);
    expect(contextRecall(["d", "a"], labels)).toBe(1);
    expect(contextRecall(["x", "a"], labels, 1)).toBe(0);
    expect(contextRecall(["a"], { c: 1 })).toBe(0);
  });
});

describe("checkFormat", () => {
  const table = "| Customer | Value |\n|---|---|\n| Acme | **1,000** [S1] |";
  it("passes a cited table on the right route", () => {
    const f = checkFormat(table, ["S1"], "SQL", "SQL", "table");
    expect(f).toEqual({ citationsValid: true, routeOk: true, markdownOk: true, score: 1 });
  });
  it("flags unknown, missing citations and missing table", () => {
    expect(checkFormat("Value is 5 [S9].", ["S1"], "SQL", "SQL", "markdown").citationsValid).toBe(false);
    expect(checkFormat("Value is 5.", ["S1"], "SQL", "SQL", "markdown").citationsValid).toBe(false);
    expect(checkFormat("Value is 5 [S1].", ["S1"], "SQL", "SQL", "table").markdownOk).toBe(false);
  });
  it("route needs the expected sources, extra sources allowed", () => {
    expect(checkFormat("x [S1]", ["S1"], "SQL+RAG", "RAG", "markdown").routeOk).toBe(true);
    expect(checkFormat("x [S1]", ["S1"], "RAG", "SQL+RAG", "markdown").routeOk).toBe(false);
    expect(checkFormat("x", [], "DIRECT", "DIRECT", "markdown").routeOk).toBe(true);
    expect(checkFormat("x", [], undefined, "SQL", "markdown").routeOk).toBe(false);
  });
  it("no-info reply is exempt from citations and table", () => {
    const f = checkFormat(`${NO_INFO}.`, ["S1", "S2"], "RAG", "RAG", "table");
    expect(f.citationsValid && f.markdownOk).toBe(true);
  });
  it("citedIds splits combined markers", () => {
    expect(citedIds("a [S1][S3] b [S2, S4]")).toEqual(["S1", "S3", "S2", "S4"]);
  });
});
