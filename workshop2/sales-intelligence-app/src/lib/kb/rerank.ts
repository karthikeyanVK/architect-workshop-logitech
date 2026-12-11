import "server-only";
import { DefaultAzureCredential, getBearerTokenProvider } from "@azure/identity";
import { errMsg, makeLogger } from "../logger";
import { loadConfig } from "../config";

// ── Public types ─────────────────────────────────────────────────────────────

export interface RerankCandidate {
  id: string;
  title: string;
  text: string;
}

export interface RerankOutcome {
  /** Candidate indices ordered best-first (length ≤ topN). */
  order: number[];
  /** index → relevance score (0..1). */
  scores: Map<number, number>;
  /** Wall-clock ms for the rerank call (0 on graceful failure). */
  ms: number;
  /** meta.tokenUsage.totalTokens if available (for cost estimation). */
  tokens?: number;
  /** false → caller should fall back to retrieval order. */
  ok: boolean;
}

// ── REST response shapes ─────────────────────────────────────────────────────

interface RerankScore {
  index: number;
  score: number;
}

interface RerankMeta {
  modelName?: string;
  modelVersion?: string;
  tokenUsage?: { totalTokens?: number };
  latency?: Record<string, unknown>;
}

interface RerankResponse {
  scores: RerankScore[];
  meta?: RerankMeta;
}

// ── Entra-token cache ─────────────────────────────────────────────────────────

const g = globalThis as unknown as { __rerankTokenProvider?: () => Promise<string> };

function getTokenProvider(): () => Promise<string> {
  g.__rerankTokenProvider ??= getBearerTokenProvider(
    new DefaultAzureCredential(),
    "https://dbinference.azure.com/.default",
  );
  return g.__rerankTokenProvider;
}

// ── Main function ─────────────────────────────────────────────────────────────

/**
 * Reranks `candidates` against `query` using the Cosmos DB Semantic Reranker.
 *
 * Never throws — on API error, timeout, or disabled config it returns
 * `{ ok: false, order: [0..n-1 capped], scores: empty, ms }` so callers
 * preserve retrieval order gracefully.
 *
 * Candidates are silently truncated to ≤ 50 (service limit).
 */
export async function rerank(
  query: string,
  candidates: RerankCandidate[],
  opts?: { topN?: number; signal?: AbortSignal },
): Promise<RerankOutcome> {
  const t0 = Date.now();
  const cfg = loadConfig();
  const log = makeLogger(cfg.logLevel).child({ fn: "rerank" });

  // Graceful no-ops
  if (!cfg.rerank.enabled || !cfg.rerank.endpoint || !cfg.rerank.key) {
    return fallback(candidates, opts?.topN ?? cfg.rerank.topN, Date.now() - t0);
  }
  if (!query.trim() || candidates.length === 0) {
    return fallback(candidates, opts?.topN ?? cfg.rerank.topN, Date.now() - t0);
  }

  const topN = opts?.topN ?? cfg.rerank.topN;
  const capped = candidates.slice(0, 50); // service hard limit

  const url = `${cfg.rerank.endpoint.replace(/\/$/, "")}${cfg.rerank.path}?api-version=${cfg.rerank.apiVersion}`;
  const documents = capped.map((c) => JSON.stringify({ title: c.title, text: c.text }));

  const body = JSON.stringify({
    query,
    documents,
    model: cfg.rerank.model,
    documentType: "json",
    targetPaths: "title,text",
    returnDocuments: false,
    topK: topN,
    sort: true,
  });

  // Key auth (Ocp-Apim-Subscription-Key) first; Entra Bearer token fallback.
  let extraHeaders: Record<string, string>;
  if (cfg.rerank.key) {
    extraHeaders = { "Ocp-Apim-Subscription-Key": cfg.rerank.key };
  } else {
    try {
      const token = await getTokenProvider()();
      extraHeaders = { Authorization: `Bearer ${token}` };
    } catch (e) {
      log.warn("rerank: Entra token fetch failed, disabling rerank", { error: errMsg(e) });
      return fallback(capped, topN, Date.now() - t0);
    }
  }

  const timeoutSignal = AbortSignal.timeout(cfg.rerank.timeoutMs);
  const signal = opts?.signal
    ? AbortSignal.any([opts.signal, timeoutSignal])
    : timeoutSignal;

  let raw: Response;
  try {
    raw = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extraHeaders },
      body,
      signal,
    });
  } catch (e) {
    log.warn("rerank: fetch failed", { error: errMsg(e) });
    return fallback(capped, topN, Date.now() - t0);
  }

  const ms = Date.now() - t0;

  if (!raw.ok) {
    const text = await raw.text().catch(() => "");
    log.warn("rerank: HTTP error", { status: raw.status, body: text.slice(0, 200) });
    return fallback(capped, topN, ms);
  }

  let json: RerankResponse;
  try {
    json = (await raw.json()) as RerankResponse;
  } catch (e) {
    log.warn("rerank: JSON parse failed", { error: errMsg(e) });
    return fallback(capped, topN, ms);
  }

  const scoreEntries = json.scores ?? [];
  const order: number[] = [];
  const scores = new Map<number, number>();

  for (const entry of scoreEntries) {
    const idx = entry.index;
    if (typeof idx !== "number" || idx < 0 || idx >= capped.length) continue;
    if (typeof entry.score !== "number" || !isFinite(entry.score)) continue;
    order.push(idx);
    scores.set(idx, entry.score);
  }

  if (order.length === 0) {
    log.warn("rerank: empty scores array in response");
    return fallback(capped, topN, ms);
  }

  const tokens = json.meta?.tokenUsage?.totalTokens;
  log.debug("rerank: ok", { ms, topN, returned: order.length, tokens });

  return { ok: true, order, scores, ms, tokens };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fallback(candidates: RerankCandidate[], topN: number, ms: number): RerankOutcome {
  const order = Array.from({ length: Math.min(candidates.length, topN) }, (_, i) => i);
  return { ok: false, order, scores: new Map(), ms };
}
