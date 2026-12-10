import { describe, expect, it } from "vitest";
import { aggregate, percentile, spanTree, summarizeTrace, TraceBuffer, type SpanRecord } from "./store";

const P = { inputPer1K: 0.01, outputPer1K: 0.03, rerankPerCall: 0.001 };
const span = (o: Partial<SpanRecord>): SpanRecord => ({ traceId: "t1", spanId: "s", name: "x", start: 0, durationMs: 1, status: "ok", attrs: {}, ...o });

const trace1 = [
  span({ spanId: "l1", parentId: "n1", name: "llm.chat", start: 10, durationMs: 50, attrs: { "gen_ai.usage.input_tokens": 1000, "gen_ai.usage.output_tokens": 100 } }),
  span({ spanId: "n1", parentId: "r", name: "node.plan", start: 5, durationMs: 60 }),
  span({ spanId: "q", parentId: "n2", name: "rag.search", start: 80, durationMs: 20, attrs: { "rerank.calls": 2 } }),
  span({ spanId: "n2", parentId: "r", name: "node.plan", start: 70, durationMs: 40, status: "error", attrs: { "agent.replan": true } }),
  span({ spanId: "r", name: "agent.run", start: 0, durationMs: 200, attrs: { "agent.route": "RAG" } }),
];

describe("summarizeTrace", () => {
  it("sums tokens, cost (tokens x price + rerank calls), calls, replans and errors", () => {
    const s = summarizeTrace(trace1, P);
    expect(s).toMatchObject({ name: "agent.run", status: "ok", route: "RAG", durationMs: 200, inputTokens: 1000, outputTokens: 100, llmCalls: 1, ragCalls: 1, rerankCalls: 2, replans: 1, errors: 1, spans: 5 });
    expect(s.cost).toBeCloseTo(0.01 + 0.003 + 0.002, 6);
  });
  it("is running until the root span ends", () => {
    expect(summarizeTrace(trace1.slice(0, 2), P).status).toBe("running");
  });
});

describe("aggregate", () => {
  it("computes count, error rate, percentiles and per-op latency", () => {
    const failed = [span({ traceId: "t2", spanId: "r2", name: "agent.run", start: 1000, durationMs: 400, status: "error" })];
    const running = [span({ traceId: "t3", spanId: "c", parentId: "gone", name: "llm.chat", start: 2000 })];
    const { summary, traces } = aggregate([trace1, failed, running], P);
    expect(summary).toMatchObject({ count: 2, running: 1, errorRate: 0.5, p50Ms: 200, p95Ms: 400, inputTokens: 1000, byStatus: { ok: 1, error: 1, running: 1 } });
    expect(summary.ops.find((o) => o.name === "node.plan")).toMatchObject({ count: 2, errors: 1, avgMs: 50 });
    expect(traces.map((t) => t.traceId)).toEqual(["t3", "t2", "t1"]); // newest first
  });
});

describe("percentile", () => {
  it("uses nearest rank", () => {
    expect(percentile([], 0.5)).toBe(0);
    expect(percentile([5, 1, 3, 2, 4], 0.5)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
  });
});

describe("spanTree", () => {
  it("orders depth-first by start with depth; orphans become roots", () => {
    const t = spanTree([...trace1, span({ spanId: "o", parentId: "missing", name: "orphan", start: 500 })]);
    expect(t.map((s) => `${s.depth}:${s.name}`)).toEqual(["0:agent.run", "1:node.plan", "2:llm.chat", "1:node.plan", "2:rag.search", "0:orphan"]);
  });
});

describe("TraceBuffer", () => {
  it("keeps the newest N traces", () => {
    const b = new TraceBuffer(2);
    for (const id of ["a", "b", "a", "c"]) b.add(span({ traceId: id }));
    expect(b.get("a")).toBeUndefined();
    expect(b.all().map((t) => t[0].traceId)).toEqual(["b", "c"]);
  });
});
