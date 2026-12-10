/**
 * Retrieval eval runner: vector vs hybrid vs hybrid+rerank over eval/queries.json.
 * Run: npm run test:rerank -- [--limit N] [--modes vector,hybrid,hybrid+rerank] [--out dir] [--no-rerank]
 * Every mode fetches top 10: P@5/NDCG@5 use the first 5, RR uses all 10 (so rerank topN = 10).
 */
import { readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { searchKb } from "../src/lib/kb/search";
import type { SearchOptions, SearchTrace } from "../src/lib/kb/types";
import { ndcgAtK, precisionAtK, reciprocalRank, type Labels } from "./metrics";
import { MODES, summarize, writeReports, type Mode, type QueryResult } from "./report";

const TOP = 10;
const CANDIDATES = 30;
const CONCURRENCY = 3;
const INVALID_RATIO = 0.2;

interface Q { id: string; query: string; type: string; labels: Labels }

const OPTS: Record<Mode, SearchOptions> = {
  vector: { mode: "vector", rerank: false, top: TOP },
  hybrid: { mode: "hybrid", rerank: false, top: TOP },
  "hybrid+rerank": { mode: "hybrid", rerank: true, candidates: CANDIDATES, top: TOP },
};

function parseArgs(argv: string[]) {
  const get = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
  let modes = (get("--modes")?.split(",") ?? MODES) as Mode[];
  if (argv.includes("--no-rerank")) modes = modes.filter((m) => m !== "hybrid+rerank");
  const bad = modes.filter((m) => !MODES.includes(m));
  if (bad.length) throw new Error(`unknown modes: ${bad.join(",")}`);
  const limit = get("--limit");
  return { limit: limit ? Number(limit) : undefined, modes, out: get("--out") ?? "eval/out" };
}

async function runOne(q: Q, mode: Mode): Promise<QueryResult> {
  const trace: SearchTrace = {};
  const t0 = Date.now();
  const base = { id: q.id, query: q.query, type: q.type, mode, rerankCalls: 0, rerankMs: 0 };
  try {
    const hits = await searchKb(q.query, OPTS[mode], trace);
    const totalMs = Date.now() - t0;
    const rankedKeys = hits.map((h) => `${h.docId}#${h.chunkIndex}`);
    return {
      ...base,
      rankedKeys,
      p5: precisionAtK(rankedKeys, q.labels, 5),
      rr: reciprocalRank(rankedKeys, q.labels),
      ndcg5: ndcgAtK(rankedKeys, q.labels, 5),
      retrievalMs: trace.candidateMs ?? totalMs,
      rerankMs: trace.rerank?.ms ?? 0,
      totalMs,
      rerankCalls: trace.rerank?.calls ?? 0,
      rerankTokens: trace.rerank?.tokens,
      rerankError: trace.rerank?.error,
    };
  } catch (e) {
    // Failed query: zero metrics, error recorded (counted as rerankError only for the rerank mode so fail-open stats stay honest).
    const msg = `query failed: ${e instanceof Error ? e.message : String(e)}`;
    console.error(`${q.id} ${mode}: ${msg}`);
    return { ...base, rankedKeys: [], p5: 0, rr: 0, ndcg5: 0, retrievalMs: 0, totalMs: Date.now() - t0, rerankError: msg };
  }
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
    }),
  );
  return out;
}

async function main(): Promise<number> {
  const { limit, modes, out } = parseArgs(process.argv.slice(2));
  const data = JSON.parse(readFileSync(path.join(__dirname, "queries.json"), "utf8"));
  const queries: Q[] = limit ? data.queries.slice(0, limit) : data.queries;
  console.log(`${queries.length} queries x [${modes.join(", ")}], top ${TOP}, concurrency ${CONCURRENCY}`);

  const jobs = queries.flatMap((q) => modes.map((m) => ({ q, m })));
  let done = 0;
  const results = await pool(jobs, CONCURRENCY, async ({ q, m }) => {
    const r = await runOne(q, m);
    if (++done % 10 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length}`);
    return r;
  });

  const summary = summarize(results);
  const rr = summary.modes["hybrid+rerank"];
  const invalid = !!rr && rr.n > 0 && rr.errorCount / rr.n > INVALID_RATIO;
  const warning = rr
    ? `WARNING: ${rr.errorCount}/${rr.n} hybrid+rerank queries had rerankError; rerank failed open (= hybrid order), so rerank metrics are NOT valid.`
    : "";
  const meta: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    queryCount: queries.length,
    candidates: CANDIDATES,
    topK: TOP,
    rerankProvider: "Azure Cosmos DB Semantic Reranker",
    pricePerCall: 0.001,
    labelMethod: data.meta?.labelMethod,
    note: "P@5/NDCG@5 on first 5 of top-10 results; MRR over top 10.",
    ...(invalid ? { warning } : {}),
  };
  writeReports(out, results, summary, meta);
  if (invalid) appendFileSync(path.join(out, "report.md"), `\n> ${warning}\n`);

  const f = (n: number | undefined, d = 3) => (n === undefined ? "-" : n.toFixed(d));
  console.table(
    Object.entries(summary.modes).map(([mode, s]) => ({
      mode, n: s!.n, "P@5": f(s!.precision5), MRR: f(s!.mrr), "NDCG@5": f(s!.ndcg5),
      "retr p50": f(s!.retrievalMsP50, 0), "rerank p50": f(s!.rerankMsP50, 0), "total p50": f(s!.totalMsP50, 0),
      calls: s!.rerankCalls, "$": f(s!.costUsd, 4), errors: s!.errorCount,
    })),
  );
  console.log(`reports: ${path.resolve(out)}`);
  if (invalid) {
    console.error(`\n${"!".repeat(70)}\n${warning}\n${"!".repeat(70)}`);
    return 2;
  }
  return 0;
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(1); });
