/** Pure trace storage + aggregation (no OTel / server imports, so the UI can share the types and tests stay simple). */

export interface SpanRecord {
  traceId: string;
  spanId: string;
  parentId?: string;
  name: string;
  start: number; // epoch ms
  durationMs: number;
  status: "ok" | "error";
  error?: string;
  attrs: Record<string, unknown>;
}

const MAX_SPANS_PER_TRACE = 1000;

/** Last `max` traces by first-seen order; oldest evicted first. */
export class TraceBuffer {
  private traces = new Map<string, SpanRecord[]>();
  constructor(private readonly max = 200) {}
  add(s: SpanRecord) {
    let spans = this.traces.get(s.traceId);
    if (!spans) {
      spans = [];
      this.traces.set(s.traceId, spans);
      if (this.traces.size > this.max) this.traces.delete(this.traces.keys().next().value!);
    }
    if (spans.length < MAX_SPANS_PER_TRACE) spans.push(s);
  }
  get(traceId: string): SpanRecord[] | undefined {
    return this.traces.get(traceId);
  }
  all(): SpanRecord[][] {
    return [...this.traces.values()];
  }
}

export interface Prices { inputPer1K: number; outputPer1K: number; rerankPerCall: number }

const envNum = (k: string, d: number) => {
  const n = Number(process.env[k]);
  return Number.isFinite(n) && n >= 0 && process.env[k]?.trim() ? n : d;
};
/** Defaults approximate gpt-4o list prices (USD); override per deployment via env. */
export const pricesFromEnv = (): Prices => ({
  inputPer1K: envNum("LLM_PRICE_INPUT_PER_1K", 0.0025),
  outputPer1K: envNum("LLM_PRICE_OUTPUT_PER_1K", 0.01),
  rerankPerCall: envNum("RERANK_PRICE_PER_CALL", 0.001),
});

export interface TraceSummary {
  traceId: string;
  name: string;
  start: number;
  durationMs: number;
  status: "ok" | "error" | "running";
  error?: string;
  route?: string;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  llmCalls: number;
  toolCalls: number;
  sqlCalls: number;
  ragCalls: number;
  rerankCalls: number;
  replans: number;
  errors: number;
  spans: number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function summarizeTrace(spans: SpanRecord[], p: Prices): TraceSummary {
  const root = spans.find((s) => !s.parentId);
  const start = Math.min(...spans.map((s) => s.start));
  let inputTokens = 0, outputTokens = 0, llmCalls = 0, toolCalls = 0, sqlCalls = 0, ragCalls = 0, rerankCalls = 0, replans = 0, errors = 0;
  for (const s of spans) {
    inputTokens += num(s.attrs["gen_ai.usage.input_tokens"]);
    outputTokens += num(s.attrs["gen_ai.usage.output_tokens"]);
    rerankCalls += num(s.attrs["rerank.calls"]);
    if (s.name.startsWith("llm.")) llmCalls++;
    if (s.name.startsWith("tool.")) toolCalls++;
    if (s.name === "sql.query") sqlCalls++;
    if (s.name === "rag.search") ragCalls++;
    if (s.attrs["agent.replan"] === true) replans++;
    if (s.status === "error") errors++;
  }
  const cost = (inputTokens / 1000) * p.inputPer1K + (outputTokens / 1000) * p.outputPer1K + rerankCalls * p.rerankPerCall;
  return {
    traceId: spans[0]?.traceId ?? "",
    name: root?.name ?? spans[0]?.name ?? "",
    start,
    durationMs: root ? root.durationMs : Math.max(...spans.map((s) => s.start + s.durationMs)) - start,
    status: !root ? "running" : root.status,
    error: root?.error,
    route: typeof root?.attrs["agent.route"] === "string" ? (root.attrs["agent.route"] as string) : undefined,
    inputTokens, outputTokens, cost: Math.round(cost * 1e6) / 1e6,
    llmCalls, toolCalls, sqlCalls, ragCalls, rerankCalls, replans, errors, spans: spans.length,
  };
}

/** Nearest-rank percentile; 0 for empty input. */
export function percentile(values: number[], q: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

export interface OpStats { name: string; count: number; errors: number; avgMs: number; p50Ms: number; p95Ms: number }

export interface Aggregate {
  count: number; // finished requests
  running: number;
  errorRate: number;
  p50Ms: number;
  p95Ms: number;
  inputTokens: number;
  outputTokens: number;
  cost: number;
  byStatus: Record<string, number>;
  ops: OpStats[]; // latency per span name: node.*, llm.*, tool.*, sql.query, rag.search, ...
}

export function aggregate(traces: SpanRecord[][], p: Prices): { summary: Aggregate; traces: TraceSummary[] } {
  const sums = traces.filter((t) => t.length).map((t) => summarizeTrace(t, p));
  const done = sums.filter((t) => t.status !== "running");
  const byStatus: Record<string, number> = {};
  for (const t of sums) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;

  const byName = new Map<string, SpanRecord[]>();
  for (const t of traces) for (const s of t) (byName.get(s.name) ?? byName.set(s.name, []).get(s.name)!).push(s);
  const ops = [...byName].map(([name, ss]): OpStats => {
    const d = ss.map((s) => s.durationMs);
    return {
      name, count: ss.length, errors: ss.filter((s) => s.status === "error").length,
      avgMs: Math.round(d.reduce((a, b) => a + b, 0) / d.length), p50Ms: percentile(d, 0.5), p95Ms: percentile(d, 0.95),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));

  const dur = done.map((t) => t.durationMs);
  const total = (k: "inputTokens" | "outputTokens" | "cost") => sums.reduce((a, t) => a + t[k], 0);
  return {
    summary: {
      count: done.length,
      running: sums.length - done.length,
      errorRate: done.length ? done.filter((t) => t.status === "error").length / done.length : 0,
      p50Ms: percentile(dur, 0.5),
      p95Ms: percentile(dur, 0.95),
      inputTokens: total("inputTokens"),
      outputTokens: total("outputTokens"),
      cost: Math.round(total("cost") * 1e6) / 1e6,
      byStatus,
      ops,
    },
    traces: sums.sort((a, b) => b.start - a.start),
  };
}

/** Depth-first span order (children by start time) with depth, for a waterfall. Orphans render as roots. */
export function spanTree(spans: SpanRecord[]): (SpanRecord & { depth: number })[] {
  const ids = new Set(spans.map((s) => s.spanId));
  const kids = new Map<string | undefined, SpanRecord[]>();
  for (const s of spans) {
    const parent = s.parentId && ids.has(s.parentId) ? s.parentId : undefined;
    (kids.get(parent) ?? kids.set(parent, []).get(parent)!).push(s);
  }
  const out: (SpanRecord & { depth: number })[] = [];
  const walk = (parent: string | undefined, depth: number) => {
    for (const s of (kids.get(parent) ?? []).sort((a, b) => a.start - b.start)) {
      out.push({ ...s, depth });
      walk(s.spanId, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}
