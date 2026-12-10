import "server-only";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Written by `npm run test:rerank` (eval/run.ts). Read at request time, so new runs show up without config. */
export const REPORTS_DIR = path.join(process.cwd(), "eval", "rerank", "reports");
export const RAG_PASS = 0.5; // NDCG@5

type Num = number | null | undefined;
export type RagModeMetrics = Record<string, Num>;
export interface LlmMetrics extends Record<string, unknown> {
  n: number;
  byCategory?: Record<string, { n: number; score: number; correctness: number; passRate: number }>;
}

export interface RunSummary {
  id: string; // folder name, YYYY-MM-DDTHH-mm-ss
  timestamp: string;
  meta: Record<string, unknown>;
  rag: { modes: Record<string, RagModeMetrics> };
  llm: LlmMetrics | null;
}

export interface EvalRow {
  key: string;
  kind: "rag" | "llm";
  id: string;
  question: string;
  mode: string; // retrieval mode, or "agent"
  type: string; // query type / QA category
  score: number;
  pass: boolean;
  metrics: Record<string, number | null>;
  answer?: string;
  expected?: string;
  rationale?: string;
  route?: string;
  retrieved: string[];
  relevant: string[];
  latencyMs: number;
  error?: string;
}

const RUN_ID = /^[\w-]+$/; // folder names only: no path traversal via ?run=

const readJson = (f: string): unknown => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null; // partial/corrupt run folder: skip it
  }
};

/** All runs with a readable summary.json, newest first. */
export function listRuns(dir = REPORTS_DIR): RunSummary[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && RUN_ID.test(d.name))
    .flatMap((d) => {
      const s = readJson(path.join(dir, d.name, "summary.json")) as Omit<RunSummary, "id" | "timestamp"> | null;
      if (!s?.rag?.modes) return [];
      const ts = typeof s.meta?.generatedAt === "string" ? s.meta.generatedAt : d.name;
      return [{ id: d.name, timestamp: ts, meta: s.meta ?? {}, rag: s.rag, llm: s.llm ?? null }];
    })
    .sort((a, b) => b.id.localeCompare(a.id));
}

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Per-item rows (RAG queries x mode + agent QA items) of one run, in a single shape for the table. */
export function loadRows(id: string, dir = REPORTS_DIR): EvalRow[] {
  if (!RUN_ID.test(id)) return [];
  const r = readJson(path.join(dir, id, "results.json")) as { rag?: Raw[]; llm?: Raw[] } | null;
  if (!r) return [];
  const rag = (r.rag ?? []).map((q): EvalRow => {
    const ndcg = num(q.ndcg5) ?? 0;
    return {
      key: `rag:${q.id}:${q.mode}`, kind: "rag", id: String(q.id), question: String(q.query ?? ""), mode: String(q.mode), type: String(q.type ?? ""),
      score: ndcg, pass: ndcg >= RAG_PASS && !q.rerankError,
      metrics: { "P@5": num(q.p5), RR: num(q.rr), "NDCG@5": ndcg, "ctx precision": num(q.contextPrecision), "ctx recall": num(q.contextRecall), faithfulness: num(q.faithfulness), "answer relevance": num(q.answerRelevance) },
      answer: str(q.answer), rationale: str(q.rationale), retrieved: strs(q.rankedKeys), relevant: [], latencyMs: num(q.totalMs) ?? 0, error: str(q.rerankError),
    };
  });
  const llm = (r.llm ?? []).map((q): EvalRow => ({
    key: `llm:${q.id}`, kind: "llm", id: String(q.id), question: String(q.question ?? ""), mode: "agent", type: String(q.category ?? ""),
    score: num(q.score) ?? 0, pass: q.pass === true,
    metrics: { correctness: num(q.correctness), relevance: num(q.relevance), faithfulness: num(q.faithfulness), "answer relevance": num(q.answerRelevance), consistency: num(q.consistency), format: num(q.format) },
    answer: str(q.answer), expected: str(q.expectedAnswer), rationale: str(q.rationale), route: `${q.route ?? "-"} (expected ${q.expectedRoute})`,
    retrieved: strs(q.retrievedKeys), relevant: strs(q.relevantKeys), latencyMs: num(q.latencyMs) ?? 0, error: str(q.error),
  }));
  return [...llm, ...rag];
}

/** Flat metric map for run-vs-run comparison: "rag/<mode>/<metric>" and "llm/<metric>". */
export function flattenMetrics(s: RunSummary): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [mode, m] of Object.entries(s.rag.modes))
    for (const [k, v] of Object.entries(m)) if (typeof v === "number") out[`rag/${mode}/${k}`] = v;
  for (const [k, v] of Object.entries(s.llm ?? {})) if (typeof v === "number") out[`llm/${k}`] = v;
  return out;
}
