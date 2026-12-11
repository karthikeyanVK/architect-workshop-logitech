export type RankedDocIds = string[];
export type RelevantDocIds = Set<string>;

/** Fraction of top-k results that are relevant (0..1). */
export function precisionAtK(
  ranked: RankedDocIds,
  relevant: RelevantDocIds,
  k: number,
): number {
  if (k <= 0) return 0;
  const slice = ranked.slice(0, k);
  const hits = slice.filter((id) => relevant.has(id)).length;
  return hits / k;
}

/** Reciprocal rank of the first relevant result (0 when none found). */
export function reciprocalRank(
  ranked: RankedDocIds,
  relevant: RelevantDocIds,
): number {
  for (let i = 0; i < ranked.length; i++) {
    if (relevant.has(ranked[i])) {
      return 1 / (i + 1);
    }
  }
  return 0;
}

/** Normalized Discounted Cumulative Gain at k, binary gains (0..1).
 *
 * DCG  = Σ gain_i / log2(i+2)  for i = 0..k-1
 * IDCG = Σ 1     / log2(i+2)  for i = 0..min(relevant.size, k)-1
 * Returns DCG / IDCG (0 when IDCG = 0).
 */
export function ndcgAtK(
  ranked: RankedDocIds,
  relevant: RelevantDocIds,
  k: number,
): number {
  if (k <= 0 || relevant.size === 0) return 0;

  let dcg = 0;
  for (let i = 0; i < Math.min(ranked.length, k); i++) {
    if (relevant.has(ranked[i])) {
      dcg += 1 / Math.log2(i + 2);
    }
  }

  const idealHits = Math.min(relevant.size, k);
  let idcg = 0;
  for (let i = 0; i < idealHits; i++) {
    idcg += 1 / Math.log2(i + 2);
  }

  return idcg === 0 ? 0 : dcg / idcg;
}

export interface PerQueryResult {
  queryId: string;
  mode: "vector" | "hybrid" | "hybrid+rerank";
  ranked: RankedDocIds;
  relevant: RelevantDocIds;
  p5: number;
  mrr: number;
  ndcg5: number;
  retrievalMs: number;
  rerankMs: number;
  tokens?: number;
}

export interface AggregateResult {
  mode: "vector" | "hybrid" | "hybrid+rerank";
  queryCount: number;
  meanP5: number;
  meanMRR: number;
  meanNDCG5: number;
  meanRetrievalMs: number;
  meanRerankMs: number;
  totalRerankCalls: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

/** Aggregate per-query results for one mode. */
export function aggregate(results: PerQueryResult[]): AggregateResult {
  if (results.length === 0) {
    throw new Error("aggregate requires at least one PerQueryResult");
  }

  const mode = results[0].mode;
  const n = results.length;

  let sumP5 = 0;
  let sumMRR = 0;
  let sumNDCG5 = 0;
  let sumRetrievalMs = 0;
  let sumRerankMs = 0;
  let totalRerankCalls = 0;
  let totalTokens = 0;

  for (const r of results) {
    sumP5 += r.p5;
    sumMRR += r.mrr;
    sumNDCG5 += r.ndcg5;
    sumRetrievalMs += r.retrievalMs;
    sumRerankMs += r.rerankMs;
    if (r.rerankMs > 0) totalRerankCalls += 1;
    totalTokens += r.tokens ?? 0;
  }

  const estimatedCostUsd = (totalRerankCalls / 1000) * 1;

  return {
    mode,
    queryCount: n,
    meanP5: sumP5 / n,
    meanMRR: sumMRR / n,
    meanNDCG5: sumNDCG5 / n,
    meanRetrievalMs: sumRetrievalMs / n,
    meanRerankMs: sumRerankMs / n,
    totalRerankCalls,
    totalTokens,
    estimatedCostUsd,
  };
}
