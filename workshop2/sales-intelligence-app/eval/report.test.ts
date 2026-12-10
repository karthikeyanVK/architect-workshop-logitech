import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { csvCell, summarize, summarizeLlm, toCsv, toLlmCsv, writeReports, type LlmResult, type QueryResult } from "./report";

const r = (o: Partial<QueryResult>): QueryResult => ({
  id: "q1", query: "q", type: "t1", mode: "vector", rankedKeys: [],
  p5: 0, rr: 0, ndcg5: 0, contextPrecision: 0, contextRecall: 0, retrievalMs: 10, rerankMs: 0, totalMs: 10, rerankCalls: 0, ...o,
});

const data: QueryResult[] = [
  r({ id: "q1", mode: "vector", p5: 0.2, rr: 0.5, ndcg5: 0.4, totalMs: 10, contextPrecision: 1, contextRecall: 0.5, faithfulness: 0.8 }),
  r({ id: "q2", mode: "vector", type: "t2", p5: 0.4, rr: 1, ndcg5: 0.6, totalMs: 20 }),
  r({ id: "q1", mode: "hybrid", p5: 0.4, rr: 1, ndcg5: 0.5, totalMs: 30 }),
  r({ id: "q2", mode: "hybrid", type: "t2", p5: 0.4, rr: 0.5, ndcg5: 0.5, totalMs: 50 }),
  r({ id: "q1", mode: "hybrid+rerank", p5: 0.6, rr: 1, ndcg5: 0.75, totalMs: 130, rerankMs: 100, rerankCalls: 1 }),
  r({ id: "q2", mode: "hybrid+rerank", type: "t2", p5: 0.4, rr: 1, ndcg5: 0.25, totalMs: 250, rerankMs: 200, rerankCalls: 1, rerankError: "boom" }),
];

describe("summarize", () => {
  const s = summarize(data);
  it("per-mode", () => {
    expect(s.modes.vector!.precision5).toBeCloseTo(0.3);
    expect(s.modes.vector!.mrr).toBeCloseTo(0.75);
    expect(s.modes.vector!.rerankMsP50).toBeUndefined();
    expect(s.modes.vector!.contextPrecision).toBeCloseTo(0.5);
    expect(s.modes.vector!.contextRecall).toBeCloseTo(0.25);
    expect(s.modes.vector!.faithfulness).toBeCloseTo(0.8); // undefined values are skipped
    expect(s.modes.hybrid!.faithfulness).toBeUndefined();
    const rr = s.modes["hybrid+rerank"]!;
    expect(rr.n).toBe(2);
    expect(rr.rerankCalls).toBe(2);
    expect(rr.costUsd).toBeCloseTo(0.002);
    expect(rr.errorCount).toBe(1);
    expect(rr.failOpenCount).toBe(1);
    expect(rr.rerankMsP50).toBe(100);
    expect(rr.rerankMsP95).toBe(200);
    expect(s.modes.hybrid!.failOpenCount).toBe(0);
  });
  it("deltas", () => {
    // rerank ndcg mean .5, hybrid .5 -> 0; p5 .5 vs .4 -> +.1 / 25%
    expect(s.deltas.rerankVsHybrid!.ndcg5.abs).toBeCloseTo(0);
    expect(s.deltas.rerankVsHybrid!.precision5.abs).toBeCloseTo(0.1);
    expect(s.deltas.rerankVsHybrid!.precision5.relPct).toBeCloseTo(25);
    expect(s.deltas.rerankVsVector!.precision5.relPct).toBeCloseTo((0.2 / 0.3) * 100);
  });
  it("latency and cost", () => {
    expect(s.extraLatencyMs).toBeCloseTo((100 + 200) / 2);
    expect(s.costPer1kQueries).toBeCloseTo(1);
  });
  it("by type", () => {
    expect(s.byType.t1.hybrid!.n).toBe(1);
    expect(s.byType.t2["hybrid+rerank"]!.ndcg5).toBeCloseTo(0.25);
  });
  it("handles missing modes", () => {
    const x = summarize([data[0]]);
    expect(x.deltas.rerankVsHybrid).toBeNull();
    expect(x.extraLatencyMs).toBeNull();
  });
});

describe("csv", () => {
  it("quotes", () => {
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(0)).toBe("0");
  });
  it("one row per result plus header", () => {
    const out = toCsv([r({ query: "a,b", rankedKeys: ["d#0", "d#1"] })]);
    const lines = out.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"a,b"');
    expect(lines[1]).toContain("d#0 | d#1");
  });
});

const l = (o: Partial<LlmResult>): LlmResult => ({
  id: "QA1", question: "q", category: "sql", expectedRoute: "SQL", route: "SQL", expectedAnswer: "e", requiredFacts: [],
  answer: "a", answers: ["a"], correctness: 1, relevance: 1, faithfulness: 1, answerRelevance: 1, consistency: null, format: 1,
  formatCheck: { citationsValid: true, routeOk: true, markdownOk: true, score: 1 }, score: 1, pass: true, rationale: "",
  retrievedKeys: [], relevantKeys: [], latencyMs: 100, steps: 1, ...o,
});

describe("summarizeLlm", () => {
  it("null when empty", () => expect(summarizeLlm([])).toBeNull());
  it("aggregates", () => {
    const s = summarizeLlm([
      l({}),
      l({ id: "QA2", category: "kb", correctness: 0, score: 0.2, pass: false, consistency: 0.5, latencyMs: 300, error: "x",
        formatCheck: { citationsValid: false, routeOk: true, markdownOk: true, score: 2 / 3 } }),
    ])!;
    expect(s.passRate).toBe(0.5);
    expect(s.correctness).toBe(0.5);
    expect(s.consistency).toBe(0.5); // single-repeat nulls ignored
    expect(s.citationsValidRate).toBe(0.5);
    expect(s.errorCount).toBe(1);
    expect(s.byCategory.kb).toEqual({ n: 1, score: 0.2, correctness: 0, passRate: 0 });
    expect(toLlmCsv([l({ answer: "a,b" })]).trim().split("\n")).toHaveLength(2);
  });
});

describe("writeReports", () => {
  it("writes the run folder, creating dir", () => {
    const base = mkdtempSync(path.join(tmpdir(), "eval-"));
    const dir = path.join(base, "nested", "out");
    try {
      writeReports(dir, data, summarize(data), { run: "x" }, [l({})]);
      const json = JSON.parse(readFileSync(path.join(dir, "results.json"), "utf8"));
      expect(json.meta.run).toBe("x");
      expect(json.rag).toHaveLength(6);
      expect(json.llm).toHaveLength(1);
      const sum = JSON.parse(readFileSync(path.join(dir, "summary.json"), "utf8"));
      expect(sum.rag.modes.vector.n).toBe(2);
      expect(sum.llm.n).toBe(1);
      expect(readFileSync(path.join(dir, "rag.csv"), "utf8").trim().split("\n")).toHaveLength(7);
      expect(readFileSync(path.join(dir, "llm.csv"), "utf8").trim().split("\n")).toHaveLength(2);
      const md = readFileSync(path.join(dir, "report.md"), "utf8");
      expect(md).toContain("hybrid+rerank");
      expect(md).toContain("silver");
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
