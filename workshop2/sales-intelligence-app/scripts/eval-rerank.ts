/**
 * eval-rerank.ts — RAG reranking evaluation runner
 *
 * Usage:
 *   node --env-file=.env --import ./scripts/server-only-loader.mjs --import tsx/esm scripts/eval-rerank.ts
 *   node --env-file=.env --import ./scripts/server-only-loader.mjs --import tsx/esm scripts/eval-rerank.ts --smoke
 */

import fs from "node:fs";
import path from "node:path";
import { embed } from "../src/lib/openai.js";
import { retrieve } from "../src/lib/kb/search.js";
import { rerank, type RerankCandidate } from "../src/lib/kb/rerank.js";
import { loadConfig } from "../src/lib/config.js";
import {
  precisionAtK,
  reciprocalRank,
  ndcgAtK,
  aggregate,
  type PerQueryResult,
} from "../src/lib/eval/metrics.js";
import { writeJson, writeCsv } from "../src/lib/eval/report.js";

// ── Dataset shape ─────────────────────────────────────────────────────────────

interface EvalQuery {
  id: string;
  query: string;
  relevantDocIds: string[];
}

// ── Inline pLimit ─────────────────────────────────────────────────────────────

async function pLimit<T>(
  tasks: (() => Promise<T>)[],
  concurrency: number,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < tasks.length) {
      const index = nextIndex++;
      results[index] = await tasks[index]();
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

// ── Smoke test ────────────────────────────────────────────────────────────────

async function runSmoke(): Promise<void> {
  console.log("Running smoke test…");

  const candidates: RerankCandidate[] = [
    { id: "smoke-a", title: "Test", text: "Sales intelligence smoke test" },
    { id: "smoke-b", title: "Example", text: "Another document" },
  ];

  const outcome = await rerank("sales performance metrics", candidates, { topN: 2 });

  console.log(
    `Smoke result: ok=${outcome.ok}, ms=${outcome.ms}, order=${JSON.stringify(outcome.order)}`,
  );

  if (outcome.ok) {
    console.log("Smoke test passed.");
    process.exit(0);
  } else {
    console.error(
      "Smoke test FAILED. Check COSMOS_INFERENCE_ENDPOINT, COSMOS_INFERENCE_KEY, and RERANK_PATH.",
    );
    process.exit(1);
  }
}

// ── Main evaluation ───────────────────────────────────────────────────────────

interface CsvRow {
  queryId: string;
  query: string;
  mode: string;
  p5: number;
  mrr: number;
  ndcg5: number;
  retrievalMs: number;
  rerankMs: number;
  tokens: number | "";
}

async function runEval(): Promise<void> {
  const cfg = loadConfig();
  const datasetPath = path.join(
    path.dirname(new URL(import.meta.url).pathname),
    "..",
    "src",
    "lib",
    "eval",
    "dataset",
    "rerank-queries.json",
  );

  if (!fs.existsSync(datasetPath)) {
    console.error(`Dataset not found at: ${datasetPath}`);
    console.error("Run: npm run gen:rerank-dataset first.");
    process.exit(1);
  }

  const rawDataset = fs.readFileSync(datasetPath, "utf-8");
  const dataset = JSON.parse(rawDataset) as EvalQuery[];

  console.log(`Loaded ${dataset.length} queries from dataset.`);
  console.log(`Running evaluation with concurrency=4, poolSize=${cfg.rerank.candidates}…\n`);

  const allVectorResults: PerQueryResult[] = [];
  const allHybridResults: PerQueryResult[] = [];
  const allRerankResults: PerQueryResult[] = [];
  const csvRows: Record<string, unknown>[] = [];

  const tasks = dataset.map((query) => async () => {
    const relevant = new Set(query.relevantDocIds);

    // 1. Embed once
    const embedding = await embed(query.query);

    // 2. Vector retrieval
    let t0 = Date.now();
    const vectorHits = await retrieve(query.query, {
      mode: "vector",
      embedding,
      poolSize: cfg.rerank.candidates,
    });
    const retrievalMsVector = Date.now() - t0;

    // 3. Hybrid retrieval
    t0 = Date.now();
    const hybridHits = await retrieve(query.query, {
      mode: "hybrid",
      embedding,
      poolSize: cfg.rerank.candidates,
    });
    const retrievalMsHybrid = Date.now() - t0;

    // 4. Rerank on hybrid candidates
    const rerankCandidates: RerankCandidate[] = hybridHits.map((h) => ({
      id: h.docId,
      title: h.title,
      text: h.text,
    }));

    t0 = Date.now();
    const outcome = await rerank(query.query, rerankCandidates, { topN: 5 });
    const rerankMs = Date.now() - t0;

    // 5. Build ranked docId arrays — deduplicated to unique docIds (first occurrence
    //    wins) so chunk-level retrieval is evaluated at document-level granularity.
    const dedup = (ids: string[]): string[] => {
      const seen = new Set<string>();
      return ids.filter((id) => !seen.has(id) && seen.add(id));
    };

    const rankedVector = dedup(vectorHits.map((h) => h.docId)).slice(0, 5);
    const rankedHybrid = dedup(hybridHits.map((h) => h.docId)).slice(0, 5);
    const rankedRerank = dedup(
      outcome.ok ? outcome.order.map((i) => hybridHits[i].docId) : hybridHits.map((h) => h.docId),
    ).slice(0, 5);

    // 6. Compute per-query metrics
    const vectorResult: PerQueryResult = {
      queryId: query.id,
      mode: "vector",
      ranked: rankedVector,
      relevant,
      p5: precisionAtK(rankedVector, relevant, 5),
      mrr: reciprocalRank(rankedVector, relevant),
      ndcg5: ndcgAtK(rankedVector, relevant, 5),
      retrievalMs: retrievalMsVector,
      rerankMs: 0,
    };

    const hybridResult: PerQueryResult = {
      queryId: query.id,
      mode: "hybrid",
      ranked: rankedHybrid,
      relevant,
      p5: precisionAtK(rankedHybrid, relevant, 5),
      mrr: reciprocalRank(rankedHybrid, relevant),
      ndcg5: ndcgAtK(rankedHybrid, relevant, 5),
      retrievalMs: retrievalMsHybrid,
      rerankMs: 0,
    };

    const rerankResult: PerQueryResult = {
      queryId: query.id,
      mode: "hybrid+rerank",
      ranked: rankedRerank,
      relevant,
      p5: precisionAtK(rankedRerank, relevant, 5),
      mrr: reciprocalRank(rankedRerank, relevant),
      ndcg5: ndcgAtK(rankedRerank, relevant, 5),
      retrievalMs: retrievalMsHybrid,
      rerankMs,
      tokens: outcome.tokens,
    };

    return { vectorResult, hybridResult, rerankResult, query };
  });

  const processed = await pLimit(tasks, 4);

  for (const { vectorResult, hybridResult, rerankResult, query } of processed) {
    allVectorResults.push(vectorResult);
    allHybridResults.push(hybridResult);
    allRerankResults.push(rerankResult);

    const makeRow = (r: PerQueryResult): CsvRow => ({
      queryId: r.queryId,
      query: query.query,
      mode: r.mode,
      p5: r.p5,
      mrr: r.mrr,
      ndcg5: r.ndcg5,
      retrievalMs: r.retrievalMs,
      rerankMs: r.rerankMs,
      tokens: r.tokens ?? "",
    });

    csvRows.push(makeRow(vectorResult) as unknown as Record<string, unknown>);
    csvRows.push(makeRow(hybridResult) as unknown as Record<string, unknown>);
    csvRows.push(makeRow(rerankResult) as unknown as Record<string, unknown>);
  }

  // 7. Aggregate
  const aggVector = aggregate(allVectorResults);
  const aggHybrid = aggregate(allHybridResults);
  const aggRerank = aggregate(allRerankResults);

  // 8. Print comparison table
  const fmt3 = (n: number) => n.toFixed(3);
  const fmtMs = (n: number) => Math.round(n).toString();
  const fmtCost = (n: number) => `$${n.toFixed(2)}`;

  const col = (s: string, w: number) => s.padEnd(w);

  console.log(
    "┌─────────────────┬────────┬────────┬────────────────┐",
  );
  console.log(
    "│ Metric          │ Vector │ Hybrid │ Hybrid+Rerank  │",
  );
  console.log(
    "├─────────────────┼────────┼────────┼────────────────┤",
  );
  console.log(
    `│ ${col("P@5", 15)} │ ${col(fmt3(aggVector.meanP5), 6)} │ ${col(fmt3(aggHybrid.meanP5), 6)} │ ${col(fmt3(aggRerank.meanP5), 14)} │`,
  );
  console.log(
    `│ ${col("MRR", 15)} │ ${col(fmt3(aggVector.meanMRR), 6)} │ ${col(fmt3(aggHybrid.meanMRR), 6)} │ ${col(fmt3(aggRerank.meanMRR), 14)} │`,
  );
  console.log(
    `│ ${col("NDCG@5", 15)} │ ${col(fmt3(aggVector.meanNDCG5), 6)} │ ${col(fmt3(aggHybrid.meanNDCG5), 6)} │ ${col(fmt3(aggRerank.meanNDCG5), 14)} │`,
  );
  console.log(
    `│ ${col("Mean Latency ms", 15)} │ ${col(fmtMs(aggVector.meanRetrievalMs), 6)} │ ${col(fmtMs(aggHybrid.meanRetrievalMs), 6)} │ ${col(fmtMs(aggRerank.meanRetrievalMs + aggRerank.meanRerankMs), 14)} │`,
  );
  console.log(
    `│ ${col("Rerank calls", 15)} │ ${col("-", 6)} │ ${col("-", 6)} │ ${col(aggRerank.totalRerankCalls.toString(), 14)} │`,
  );
  console.log(
    `│ ${col("Est. cost USD", 15)} │ ${col("-", 6)} │ ${col("-", 6)} │ ${col(fmtCost(aggRerank.estimatedCostUsd), 14)} │`,
  );
  console.log(
    "└─────────────────┴────────┴────────┴────────────────┘",
  );

  // 9. Write reports
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = path.join("reports", `rerank-eval-${timestamp}.json`);
  const csvPath = path.join("reports", `rerank-eval-${timestamp}.csv`);

  writeJson(jsonPath, {
    aggregates: { vector: aggVector, hybrid: aggHybrid, rerank: aggRerank },
    perQueryResults: {
      vector: allVectorResults,
      hybrid: allHybridResults,
      rerank: allRerankResults,
    },
  });

  writeCsv(csvPath, csvRows);

  console.log(`\nReports written:`);
  console.log(`  JSON: ${jsonPath}`);
  console.log(`  CSV:  ${csvPath}`);
}

// ── Entry point ───────────────────────────────────────────────────────────────

const isSmoke = process.argv.includes("--smoke");

(async () => {
  if (isSmoke) {
    await runSmoke();
  } else {
    await runEval();
  }
})().catch((err: unknown) => {
  console.error("Fatal:", err);
  process.exit(1);
});
