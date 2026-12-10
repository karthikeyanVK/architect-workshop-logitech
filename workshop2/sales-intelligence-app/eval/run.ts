/**
 * RAG + LLM eval runner.
 * RAG: vector vs hybrid vs hybrid+rerank over eval/queries.json (P@5, MRR, NDCG@5, context precision/recall, and
 *      unless --skip-llm, judge faithfulness/answer relevance of a plain answer built from the top-5 passages).
 * LLM: real runAgent over eval/qa.json, judged for correctness/relevance/faithfulness/answer relevance/format;
 *      consistency across --repeats runs.
 * Run: npm run test:rerank -- [--limit N] [--repeats N] [--skip-llm] [--modes vector,hybrid,hybrid+rerank] [--out dir] [--no-rerank]
 * Output: eval/rerank/reports/<YYYY-MM-DDTHH-mm-ss>/ (summary.json, results.json, rag.csv, llm.csv, report.md).
 * Every mode fetches top 10: P@5/NDCG@5 use the first 5, RR uses all 10 (so rerank topN = 10).
 */
import { readFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { searchKb } from "../src/lib/kb/search";
import type { SearchOptions, SearchTrace } from "../src/lib/kb/types";
import { runAgent } from "../src/lib/agent/run";
import type { Route, Source } from "../src/lib/agent/types";
import { answerFromContexts, judgeAnswer, judgeConsistency, usage, usageCostUsd } from "./judge";
import { checkFormat, contextPrecision, contextRecall, mean, ndcgAtK, precisionAtK, reciprocalRank, type Labels } from "./metrics";
import type { QaItem } from "./qa-dataset";
import { LLM_PASS, MODES, summarize, writeReports, type LlmResult, type Mode, type QueryResult } from "./report";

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
  const repeats = Math.max(1, Number(get("--repeats") ?? 2) || 1);
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  return {
    limit: limit ? Number(limit) : undefined, modes, repeats, skipLlm: argv.includes("--skip-llm"),
    out: get("--out") ?? path.join("eval", "rerank", "reports", stamp),
  };
}

async function runOne(q: Q, mode: Mode, skipLlm: boolean): Promise<QueryResult> {
  const trace: SearchTrace = {};
  const t0 = Date.now();
  const base = { id: q.id, query: q.query, type: q.type, mode, rerankCalls: 0, rerankMs: 0 };
  try {
    const hits = await searchKb(q.query, OPTS[mode], trace);
    const totalMs = Date.now() - t0;
    const rankedKeys = hits.map((h) => `${h.docId}#${h.chunkIndex}`);
    let gen = {};
    if (!skipLlm) {
      // Judge failure must not zero the retrieval metrics: record it and leave faithfulness unset.
      try {
        const contexts = hits.slice(0, 5).map((h) => h.text);
        const answer = await answerFromContexts(q.query, contexts);
        const j = await judgeAnswer({ question: q.query, answer, contexts });
        gen = { answer, faithfulness: j.faithfulness, answerRelevance: j.answerRelevance, rationale: j.rationale };
      } catch (e) {
        gen = { rationale: `judge failed: ${e instanceof Error ? e.message : String(e)}` };
      }
    }
    return {
      ...gen,
      contextPrecision: contextPrecision(rankedKeys, q.labels, 5),
      contextRecall: contextRecall(rankedKeys, q.labels, TOP),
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
    return { ...base, rankedKeys: [], p5: 0, rr: 0, ndcg5: 0, contextPrecision: 0, contextRecall: 0, retrievalMs: 0, totalMs: Date.now() - t0, rerankError: msg };
  }
}

interface AgentRun { answer: string; route?: Route; steps: number; sources: Source[]; previews: string[]; ms: number; error?: string }

async function askAgent(question: string): Promise<AgentRun> {
  const t0 = Date.now();
  const r: AgentRun = { answer: "", steps: 0, sources: [], previews: [], ms: 0 };
  for await (const e of runAgent([{ role: "user", content: question }])) {
    if (e.type === "text") r.answer = e.delta; // the graph emits the full final answer once
    else if (e.type === "citations") r.sources = e.items;
    else if (e.type === "tool_end") r.previews.push(`${e.name}: ${e.ok ? e.preview : `error ${e.error}`}`);
    else if (e.type === "done") { r.route = e.route; r.steps = e.steps; }
    else if (e.type === "error") r.error = e.message;
  }
  r.ms = Date.now() - t0;
  return r;
}

/** Agent answers judged per repeat (scores averaged); consistency judged across repeats. Never throws. */
async function runQa(item: QaItem, repeats: number): Promise<LlmResult> {
  const runs: AgentRun[] = [];
  for (let i = 0; i < repeats; i++) runs.push(await askAgent(item.question));
  const first = runs[0];
  const base = {
    id: item.id, question: item.question, category: item.category, expectedRoute: item.expectedRoute, route: first.route,
    expectedAnswer: item.expectedAnswer, requiredFacts: item.requiredFacts, answer: first.answer, answers: runs.map((r) => r.answer),
    relevantKeys: item.relevantKeys, latencyMs: mean(runs.map((r) => r.ms)), steps: first.steps,
    retrievedKeys: [...new Set(first.sources.flatMap((s) => (s.kind === "kb" ? [s.docId] : [])))],
  };
  const formatChecks = runs.map((r) => checkFormat(r.answer, r.sources.map((s) => s.id), r.route, item.expectedRoute, item.expectedFormat));
  try {
    const js = await Promise.all(
      runs.map((r) =>
        judgeAnswer({
          question: item.question, answer: r.answer, expectedAnswer: item.expectedAnswer, requiredFacts: item.requiredFacts,
          contexts: [...r.previews, ...r.sources.flatMap((s) => (s.kind === "kb" ? [`${s.title}: ${s.snippet}`] : []))],
        }),
      ),
    );
    const avg = (f: (k: number) => number) => mean(runs.map((_, k) => f(k)));
    const answered = runs.filter((r) => r.answer).map((r) => r.answer);
    const consistency = answered.length >= 2 ? await judgeConsistency(item.question, answered) : null;
    const correctness = avg((k) => js[k].correctness ?? 0);
    const faithfulness = avg((k) => js[k].faithfulness);
    const format = avg((k) => (formatChecks[k].score + js[k].format) / 2);
    const score = mean([correctness, faithfulness, format]);
    const error = runs.find((r) => r.error)?.error;
    return {
      ...base, correctness, faithfulness, format, score, error,
      relevance: avg((k) => js[k].relevance), answerRelevance: avg((k) => js[k].answerRelevance), consistency,
      formatCheck: formatChecks[0], pass: !error && score >= LLM_PASS, rationale: js[0].rationale,
    };
  } catch (e) {
    const error = `judge failed: ${e instanceof Error ? e.message : String(e)}`;
    console.error(`${item.id}: ${error}`);
    return {
      ...base, correctness: 0, relevance: 0, faithfulness: 0, answerRelevance: 0, consistency: null, format: formatChecks[0].score,
      formatCheck: formatChecks[0], score: 0, pass: false, rationale: "", error,
    };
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
  const { limit, modes, out, repeats, skipLlm } = parseArgs(process.argv.slice(2));
  const data = JSON.parse(readFileSync(path.join(__dirname, "queries.json"), "utf8"));
  const queries: Q[] = limit ? data.queries.slice(0, limit) : data.queries;
  console.log(`${queries.length} queries x [${modes.join(", ")}], top ${TOP}, concurrency ${CONCURRENCY}`);

  const jobs = queries.flatMap((q) => modes.map((m) => ({ q, m })));
  let done = 0;
  const results = await pool(jobs, CONCURRENCY, async ({ q, m }) => {
    const r = await runOne(q, m, skipLlm);
    if (++done % 10 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length}`);
    return r;
  });

  let llmResults: LlmResult[] = [];
  if (!skipLlm) {
    const qa: QaItem[] = JSON.parse(readFileSync(path.join(__dirname, "qa.json"), "utf8")).items;
    const items = limit ? qa.slice(0, limit) : qa;
    console.log(`${items.length} QA items x ${repeats} repeat(s) via runAgent`);
    let n = 0;
    llmResults = await pool(items, CONCURRENCY, async (it) => {
      const r = await runQa(it, repeats);
      if (++n % 5 === 0 || n === items.length) console.log(`  qa ${n}/${items.length}`);
      return r;
    });
  }

  const summary = summarize(results);
  const rr = summary.modes["hybrid+rerank"];
  const invalid = !!rr && rr.n > 0 && rr.errorCount / rr.n > INVALID_RATIO;
  const warning = rr
    ? `WARNING: ${rr.errorCount}/${rr.n} hybrid+rerank queries had rerankError; rerank failed open (= hybrid order), so rerank metrics are NOT valid.`
    : "";
  const meta: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    config: { limit: limit ?? null, repeats, skipLlm, modes, judgeModel: skipLlm ? null : process.env.DEPLOYMENT_NAME?.trim() },
    queryCount: queries.length,
    qaCount: llmResults.length,
    judgeTokens: { ...usage },
    judgeCostUsd: Number(usageCostUsd().toFixed(4)),
    candidates: CANDIDATES,
    topK: TOP,
    rerankProvider: "Azure Cosmos DB Semantic Reranker",
    pricePerCall: 0.001,
    labelMethod: data.meta?.labelMethod,
    note: "P@5/NDCG@5 on first 5 of top-10 results; MRR over top 10.",
    ...(invalid ? { warning } : {}),
  };
  writeReports(out, results, summary, meta, llmResults);
  if (invalid) appendFileSync(path.join(out, "report.md"), `\n> ${warning}\n`);

  const f = (n: number | undefined, d = 3) => (n === undefined ? "-" : n.toFixed(d));
  const f3 = (n: number) => f(n);
  console.table(
    Object.entries(summary.modes).map(([mode, s]) => ({
      mode, n: s!.n, "P@5": f(s!.precision5), MRR: f(s!.mrr), "NDCG@5": f(s!.ndcg5), CP: f(s!.contextPrecision), CR: f(s!.contextRecall), faith: f(s!.faithfulness),
      "retr p50": f(s!.retrievalMsP50, 0), "rerank p50": f(s!.rerankMsP50, 0), "total p50": f(s!.totalMsP50, 0),
      calls: s!.rerankCalls, "$": f(s!.costUsd, 4), errors: s!.errorCount,
    })),
  );
  if (llmResults.length) {
    const avg = (f: (r: LlmResult) => number) => f3(mean(llmResults.map(f)));
    console.log(`LLM: pass ${avg((r) => Number(r.pass))}, correctness ${avg((r) => r.correctness)}, faithfulness ${avg((r) => r.faithfulness)}, format ${avg((r) => r.format)}`);
  }
  console.log(`reports: ${path.resolve(out)}`);
  if (invalid) {
    console.error(`\n${"!".repeat(70)}\n${warning}\n${"!".repeat(70)}`);
    return 2;
  }
  return 0;
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(1); });
