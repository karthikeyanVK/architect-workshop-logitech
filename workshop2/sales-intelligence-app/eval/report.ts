import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cost, mean, percentile, type FormatCheck, type Route } from "./metrics";

export type Mode = "vector" | "hybrid" | "hybrid+rerank";
export const MODES: Mode[] = ["vector", "hybrid", "hybrid+rerank"];

export interface QueryResult {
  id: string;
  query: string;
  type: string;
  mode: Mode;
  rankedKeys: string[];
  p5: number;
  rr: number;
  ndcg5: number;
  retrievalMs: number;
  rerankMs: number;
  totalMs: number;
  rerankCalls: number;
  rerankTokens?: number;
  rerankError?: string;
  contextPrecision: number;
  contextRecall: number;
  /** judge scores of a plain answer generated from the top-5 contexts; absent with --skip-llm */
  faithfulness?: number;
  answerRelevance?: number;
  answer?: string;
  rationale?: string;
}

export interface ModeSummary {
  n: number;
  precision5: number;
  mrr: number;
  ndcg5: number;
  contextPrecision: number;
  contextRecall: number;
  faithfulness?: number;
  answerRelevance?: number;
  retrievalMsP50: number;
  retrievalMsP95: number;
  rerankMsP50?: number;
  rerankMsP95?: number;
  totalMsP50: number;
  totalMsP95: number;
  rerankCalls: number;
  costUsd: number;
  errorCount: number;
  /** rerank requested but errored -> fell back to hybrid order */
  failOpenCount: number;
}

export interface Delta {
  precision5: { abs: number; relPct: number | null };
  mrr: { abs: number; relPct: number | null };
  ndcg5: { abs: number; relPct: number | null };
}

export interface Summary {
  modes: Partial<Record<Mode, ModeSummary>>;
  byType: Record<string, Partial<Record<Mode, { n: number; precision5: number; mrr: number; ndcg5: number }>>>;
  deltas: { rerankVsHybrid: Delta | null; rerankVsVector: Delta | null };
  extraLatencyMs: number | null;
  costPer1kQueries: number;
}

const isRerank = (m: Mode) => m === "hybrid+rerank";
/** {key: mean} over the defined values, or {} when none are defined. */
const optMean = <K extends string>(key: K, vs: (number | undefined | null)[]) => {
  const d = vs.filter((v): v is number => typeof v === "number");
  return (d.length ? { [key]: mean(d) } : {}) as Partial<Record<K, number>>;
};

function summarizeMode(mode: Mode, rs: QueryResult[]): ModeSummary {
  const calls = rs.reduce((s, r) => s + r.rerankCalls, 0);
  const errs = rs.filter((r) => r.rerankError).length;
  const out: ModeSummary = {
    n: rs.length,
    precision5: mean(rs.map((r) => r.p5)),
    mrr: mean(rs.map((r) => r.rr)),
    ndcg5: mean(rs.map((r) => r.ndcg5)),
    contextPrecision: mean(rs.map((r) => r.contextPrecision)),
    contextRecall: mean(rs.map((r) => r.contextRecall)),
    ...optMean("faithfulness", rs.map((r) => r.faithfulness)),
    ...optMean("answerRelevance", rs.map((r) => r.answerRelevance)),
    retrievalMsP50: percentile(rs.map((r) => r.retrievalMs), 50),
    retrievalMsP95: percentile(rs.map((r) => r.retrievalMs), 95),
    totalMsP50: percentile(rs.map((r) => r.totalMs), 50),
    totalMsP95: percentile(rs.map((r) => r.totalMs), 95),
    rerankCalls: calls,
    costUsd: cost(calls),
    errorCount: errs,
    failOpenCount: isRerank(mode) ? errs : 0,
  };
  if (isRerank(mode)) {
    out.rerankMsP50 = percentile(rs.map((r) => r.rerankMs), 50);
    out.rerankMsP95 = percentile(rs.map((r) => r.rerankMs), 95);
  }
  return out;
}

const rel = (a: number, b: number) => (b === 0 ? null : ((a - b) / b) * 100);
const mkDelta = (a: ModeSummary, b: ModeSummary): Delta => ({
  precision5: { abs: a.precision5 - b.precision5, relPct: rel(a.precision5, b.precision5) },
  mrr: { abs: a.mrr - b.mrr, relPct: rel(a.mrr, b.mrr) },
  ndcg5: { abs: a.ndcg5 - b.ndcg5, relPct: rel(a.ndcg5, b.ndcg5) },
});

export function summarize(results: QueryResult[]): Summary {
  const modes: Summary["modes"] = {};
  const byType: Summary["byType"] = {};
  for (const m of MODES) {
    const rs = results.filter((r) => r.mode === m);
    if (rs.length) modes[m] = summarizeMode(m, rs);
  }
  for (const t of [...new Set(results.map((r) => r.type))].sort()) {
    byType[t] = {};
    for (const m of MODES) {
      const rs = results.filter((r) => r.type === t && r.mode === m);
      if (rs.length)
        byType[t][m] = {
          n: rs.length,
          precision5: mean(rs.map((r) => r.p5)),
          mrr: mean(rs.map((r) => r.rr)),
          ndcg5: mean(rs.map((r) => r.ndcg5)),
        };
    }
  }
  const rr = modes["hybrid+rerank"];
  const hy = modes.hybrid;
  const ve = modes.vector;

  const hybridById = new Map(results.filter((r) => r.mode === "hybrid").map((r) => [r.id, r]));
  const diffs = results
    .filter((r) => r.mode === "hybrid+rerank" && hybridById.has(r.id))
    .map((r) => r.totalMs - hybridById.get(r.id)!.totalMs);

  return {
    modes,
    byType,
    deltas: {
      rerankVsHybrid: rr && hy ? mkDelta(rr, hy) : null,
      rerankVsVector: rr && ve ? mkDelta(rr, ve) : null,
    },
    extraLatencyMs: diffs.length ? mean(diffs) : null,
    costPer1kQueries: rr && rr.n ? (rr.costUsd / rr.n) * 1000 : 0,
  };
}

export function csvCell(v: unknown): string {
  const s = v === undefined || v === null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_COLS = [
  "id", "query", "type", "mode", "p5", "rr", "ndcg5", "contextPrecision", "contextRecall", "faithfulness", "answerRelevance", "retrievalMs", "rerankMs",
  "totalMs", "rerankCalls", "rerankTokens", "rerankError", "rankedKeys",
] as const;

export function toCsv(results: QueryResult[]): string {
  const rows = results.map((r) =>
    CSV_COLS.map((c) => csvCell(c === "rankedKeys" ? r.rankedKeys.join(" | ") : r[c])).join(","),
  );
  return [CSV_COLS.join(","), ...rows].join("\n") + "\n";
}

// ---------- LLM (agent answer quality) ----------

export interface LlmResult {
  id: string;
  question: string;
  category: string;
  expectedRoute: Route;
  route?: Route;
  expectedAnswer: string;
  requiredFacts: string[];
  /** first repeat's answer; all repeats in `answers` */
  answer: string;
  answers: string[];
  correctness: number;
  relevance: number;
  faithfulness: number;
  answerRelevance: number;
  /** null with a single repeat */
  consistency: number | null;
  /** mean of deterministic checks and judge format grade */
  format: number;
  formatCheck: FormatCheck;
  score: number;
  pass: boolean;
  rationale: string;
  retrievedKeys: string[];
  relevantKeys: string[];
  latencyMs: number;
  steps: number;
  error?: string;
}

export interface LlmSummary {
  n: number;
  passRate: number;
  score: number;
  correctness: number;
  relevance: number;
  faithfulness: number;
  answerRelevance: number;
  consistency: number | null;
  format: number;
  citationsValidRate: number;
  routeAccuracy: number;
  latencyMsP50: number;
  latencyMsP95: number;
  errorCount: number;
  byCategory: Record<string, { n: number; score: number; correctness: number; passRate: number }>;
}

export const LLM_PASS = 0.6;

export function summarizeLlm(rs: LlmResult[]): LlmSummary | null {
  if (!rs.length) return null;
  const m = (f: (r: LlmResult) => number) => mean(rs.map(f));
  const cons = rs.map((r) => r.consistency).filter((v): v is number => v !== null);
  const byCategory: LlmSummary["byCategory"] = {};
  for (const c of [...new Set(rs.map((r) => r.category))].sort()) {
    const g = rs.filter((r) => r.category === c);
    byCategory[c] = { n: g.length, score: mean(g.map((r) => r.score)), correctness: mean(g.map((r) => r.correctness)), passRate: mean(g.map((r) => Number(r.pass))) };
  }
  return {
    n: rs.length,
    passRate: m((r) => Number(r.pass)),
    score: m((r) => r.score),
    correctness: m((r) => r.correctness),
    relevance: m((r) => r.relevance),
    faithfulness: m((r) => r.faithfulness),
    answerRelevance: m((r) => r.answerRelevance),
    consistency: cons.length ? mean(cons) : null,
    format: m((r) => r.format),
    citationsValidRate: m((r) => Number(r.formatCheck.citationsValid)),
    routeAccuracy: m((r) => Number(r.formatCheck.routeOk)),
    latencyMsP50: percentile(rs.map((r) => r.latencyMs), 50),
    latencyMsP95: percentile(rs.map((r) => r.latencyMs), 95),
    errorCount: rs.filter((r) => r.error).length,
    byCategory,
  };
}

const LLM_COLS = [
  "id", "category", "question", "expectedRoute", "route", "pass", "score", "correctness", "relevance", "faithfulness",
  "answerRelevance", "consistency", "format", "latencyMs", "steps", "error", "answer", "expectedAnswer", "rationale",
] as const;

export function toLlmCsv(results: LlmResult[]): string {
  return [LLM_COLS.join(","), ...results.map((r) => LLM_COLS.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n";
}

const f = (n: number | undefined, d = 3) => (n === undefined ? "-" : n.toFixed(d));
const ms = (n: number | undefined) => (n === undefined ? "-" : n.toFixed(0));
const pct = (n: number | null) => (n === null ? "n/a" : `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`);
const sgn = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(3)}`;

export function toMarkdown(summary: Summary, meta: Record<string, unknown>, llm: LlmSummary | null = null): string {
  const L: string[] = ["# RAG + LLM evaluation report", ""];
  for (const [k, v] of Object.entries(meta)) L.push(`- ${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`);
  L.push("", "## Mode comparison", "", "| Mode | n | P@5 | MRR | NDCG@5 | ctx precision@5 | ctx recall@10 | faithfulness | answer relevance |", "|---|---|---|---|---|---|---|---|---|");
  for (const m of MODES) {
    const s = summary.modes[m];
    if (s) L.push(`| ${m} | ${s.n} | ${f(s.precision5)} | ${f(s.mrr)} | ${f(s.ndcg5)} | ${f(s.contextPrecision)} | ${f(s.contextRecall)} | ${f(s.faithfulness)} | ${f(s.answerRelevance)} |`);
  }
  L.push("", "## Deltas (hybrid+rerank)", "", "| Versus | dP@5 | dMRR | dNDCG@5 |", "|---|---|---|---|");
  for (const [name, d] of [["hybrid", summary.deltas.rerankVsHybrid], ["vector", summary.deltas.rerankVsVector]] as const) {
    if (d)
      L.push(
        `| ${name} | ${sgn(d.precision5.abs)} (${pct(d.precision5.relPct)}) | ${sgn(d.mrr.abs)} (${pct(d.mrr.relPct)}) | ${sgn(d.ndcg5.abs)} (${pct(d.ndcg5.relPct)}) |`,
      );
  }
  L.push("", "## Latency and cost", "", "| Mode | retrieval p50/p95 ms | rerank p50/p95 ms | total p50/p95 ms | rerank calls | cost USD | errors | fail-open |", "|---|---|---|---|---|---|---|---|");
  for (const m of MODES) {
    const s = summary.modes[m];
    if (s)
      L.push(
        `| ${m} | ${ms(s.retrievalMsP50)}/${ms(s.retrievalMsP95)} | ${s.rerankMsP50 === undefined ? "-" : `${ms(s.rerankMsP50)}/${ms(s.rerankMsP95)}`} | ${ms(s.totalMsP50)}/${ms(s.totalMsP95)} | ${s.rerankCalls} | ${s.costUsd.toFixed(4)} | ${s.errorCount} | ${s.failOpenCount} |`,
      );
  }
  L.push(
    "",
    `- Extra latency of rerank vs hybrid (mean, paired): ${summary.extraLatencyMs === null ? "n/a" : `${summary.extraLatencyMs.toFixed(0)} ms`}`,
    `- Cost per 1k queries: $${summary.costPer1kQueries.toFixed(2)}`,
    "",
    "## By query type",
    "",
    "| Type | Mode | n | P@5 | MRR | NDCG@5 |",
    "|---|---|---|---|---|---|",
  );
  for (const [t, ms_] of Object.entries(summary.byType))
    for (const m of MODES) {
      const s = ms_[m];
      if (s) L.push(`| ${t} | ${m} | ${s.n} | ${f(s.precision5)} | ${f(s.mrr)} | ${f(s.ndcg5)} |`);
    }
  L.push(
    "",
    ...llmMarkdown(llm),
    "## Caveats",
    "",
    "- Relevance labels are silver (LLM/heuristic-generated, not human-adjudicated); treat absolute numbers as indicative, relative deltas as the signal.",
    "- Unlabeled chunks count as non-relevant, which penalizes modes that surface good but unlabeled chunks.",
    "- Small query set: deltas may not be statistically significant. Latency is from a single run.",
    "- Rerank errors fail open to hybrid order and are counted in fail-open.",
    "",
  );
  return L.join("\n");
}

function llmMarkdown(s: LlmSummary | null): string[] {
  if (!s) return ["## LLM answer quality", "", "Skipped (--skip-llm).", ""];
  const c = (v: number | null) => (v === null ? "n/a (1 repeat)" : v.toFixed(3));
  return [
    "## LLM answer quality (agent, judged)",
    "",
    `- n ${s.n}, pass rate ${(s.passRate * 100).toFixed(1)}% (score >= ${LLM_PASS}, no error), errors ${s.errorCount}`,
    `- correctness ${f(s.correctness)}, relevance ${f(s.relevance)}, faithfulness ${f(s.faithfulness)}, answer relevance ${f(s.answerRelevance)}, consistency ${c(s.consistency)}, format ${f(s.format)}`,
    `- citations valid ${(s.citationsValidRate * 100).toFixed(1)}%, route accuracy ${(s.routeAccuracy * 100).toFixed(1)}%, latency p50/p95 ${ms(s.latencyMsP50)}/${ms(s.latencyMsP95)} ms`,
    "",
    "| Category | n | score | correctness | pass rate |",
    "|---|---|---|---|---|",
    ...Object.entries(s.byCategory).map(([k, v]) => `| ${k} | ${v.n} | ${f(v.score)} | ${f(v.correctness)} | ${(v.passRate * 100).toFixed(1)}% |`),
    "",
  ];
}

/** One run folder: summary.json (meta + overall metrics), results.json (per item), rag.csv, llm.csv, report.md. */
export function writeReports(
  dir: string,
  results: QueryResult[],
  summary: Summary,
  meta: Record<string, unknown>,
  llmResults: LlmResult[] = [],
): void {
  mkdirSync(dir, { recursive: true });
  const llm = summarizeLlm(llmResults);
  writeFileSync(path.join(dir, "summary.json"), JSON.stringify({ meta, rag: summary, llm }, null, 2));
  writeFileSync(path.join(dir, "results.json"), JSON.stringify({ meta, rag: results, llm: llmResults }, null, 2));
  writeFileSync(path.join(dir, "rag.csv"), toCsv(results));
  writeFileSync(path.join(dir, "llm.csv"), toLlmCsv(llmResults));
  writeFileSync(path.join(dir, "report.md"), toMarkdown(summary, meta, llm));
}
