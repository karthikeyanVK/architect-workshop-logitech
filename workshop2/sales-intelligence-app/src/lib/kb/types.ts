export interface KbHit {
  docId: string;
  title: string;
  category: string;
  subcategory: string;
  source: string;
  path: string; // <kbBlobContainer>/<blob_path>
  heading: string;
  chunkIndex: number;
  text: string;
  /** 1/rank in the FINAL order (post-rerank when applied), higher = better. */
  score: number;
  /** 1/rank in the pre-rerank candidate order. */
  originalScore: number;
  /** 1-based rank in the pre-rerank candidate order. */
  originalRank: number;
  /** Raw reranker relevance score; set only when reranking succeeded. */
  rerankScore?: number;
  linked: { customers: string[]; opportunities: string[]; reps: string[]; leads: string[] };
}

export type SearchMode = "vector" | "hybrid";

export interface RerankOptions {
  topN?: number; // default 5
  timeoutMs?: number; // default cfg.rerank.timeoutMs
}

export interface RerankResult {
  hits: KbHit[]; // reranked top N; on failure the original order truncated to topN (fail-open)
  ms: number; // wall time of the rerank call
  calls: number; // billable rerank calls made (0 if skipped/failed before sending)
  tokens?: number; // meta.tokenUsage.totalTokens when reported
  error?: string; // set when fail-open path was taken
}

/** Contract implemented in kb/rerank.ts: rerank(query, candidates, opts) => Promise<RerankResult>. Never throws. */
export type RerankFn = (query: string, hits: KbHit[], opts?: RerankOptions) => Promise<RerankResult>;

export interface SearchOptions {
  top?: number; // final count, default 5, max 10
  category?: string;
  mode?: SearchMode; // default "hybrid"
  rerank?: boolean; // default cfg.rerank.enabled
  candidates?: number; // default cfg.rerank.candidates (20-50)
}

/** Optional telemetry sink so the eval can read rerank cost/latency without changing return type. */
export interface SearchTrace {
  candidateMs?: number;
  rerank?: Omit<RerankResult, "hits">;
}
