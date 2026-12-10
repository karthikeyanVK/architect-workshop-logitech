import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { flattenMetrics, listRuns, loadRows } from "./reports";

const dir = mkdtempSync(path.join(tmpdir(), "evals-"));
const put = (run: string, file: string, body: unknown) => {
  mkdirSync(path.join(dir, run), { recursive: true });
  writeFileSync(path.join(dir, run, file), typeof body === "string" ? body : JSON.stringify(body));
};

put("2026-01-01T00-00-00", "summary.json", { meta: { generatedAt: "2026-01-01T00:00:00Z" }, rag: { modes: { vector: { n: 1, ndcg5: 0.4 } } }, llm: null });
put("2026-02-01T00-00-00", "summary.json", { meta: {}, rag: { modes: { hybrid: { n: 1, ndcg5: 0.6, faithfulness: undefined } } }, llm: { n: 2, passRate: 0.5, byCategory: {} } });
put("2026-02-01T00-00-00", "results.json", {
  rag: [{ id: "Q1", query: "q", type: "policy", mode: "hybrid", p5: 0.2, rr: 1, ndcg5: 0.6, contextPrecision: 1, contextRecall: 0.5, rankedKeys: ["d#1"], totalMs: 9 }],
  llm: [{ id: "QA1", question: "how many", category: "sql", score: 0.9, pass: true, correctness: 1, consistency: null, route: "SQL", expectedRoute: "SQL", retrievedKeys: [], relevantKeys: [], latencyMs: 50 }],
});
put("broken", "summary.json", "{not json");
mkdirSync(path.join(dir, "empty"));

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("eval reports loader", () => {
  it("lists valid runs newest first, skipping broken/empty folders", () => {
    const runs = listRuns(dir);
    expect(runs.map((r) => r.id)).toEqual(["2026-02-01T00-00-00", "2026-01-01T00-00-00"]);
    expect(runs[1].timestamp).toBe("2026-01-01T00:00:00Z");
    expect(runs[0].timestamp).toBe("2026-02-01T00-00-00"); // falls back to folder name
  });
  it("missing dir -> no runs", () => expect(listRuns(path.join(dir, "nope"))).toEqual([]));
  it("maps rag + llm rows", () => {
    const rows = loadRows("2026-02-01T00-00-00", dir);
    expect(rows).toHaveLength(2);
    const [llm, rag] = rows;
    expect(llm).toMatchObject({ kind: "llm", mode: "agent", type: "sql", pass: true, score: 0.9 });
    expect(llm.metrics.consistency).toBeNull();
    expect(rag).toMatchObject({ kind: "rag", mode: "hybrid", pass: true, score: 0.6, retrieved: ["d#1"] });
    expect(rag.metrics["ctx recall"]).toBe(0.5);
  });
  it("rejects traversal and missing results", () => {
    expect(loadRows("../x", dir)).toEqual([]);
    expect(loadRows("2026-01-01T00-00-00", dir)).toEqual([]);
  });
  it("flattens metrics for comparison", () => {
    const f = flattenMetrics(listRuns(dir)[0]);
    expect(f).toEqual({ "rag/hybrid/n": 1, "rag/hybrid/ndcg5": 0.6, "llm/n": 2, "llm/passRate": 0.5 });
  });
});
