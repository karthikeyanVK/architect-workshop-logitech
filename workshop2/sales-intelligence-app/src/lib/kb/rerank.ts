import "server-only";
import { loadConfig } from "../config";
import type { KbHit, RerankFn, RerankResult } from "./types";

const MAX_DOCS = 50;
const API_VERSION = "2026-10-30";

interface ProviderOut {
  ranked: { index: number; score: number }[];
  tokens?: number;
}

/** Provider seam: Azure Cosmos DB Semantic Reranker (POST /inference/semanticReranking). Swap this to change provider. */
async function callProvider(
  cfg: { endpoint: string; key: string; model: string },
  query: string,
  hits: KbHit[],
  topK: number,
  signal: AbortSignal,
): Promise<ProviderOut> {
  const res = await fetch(`${cfg.endpoint}/inference/semanticReranking?api-version=${API_VERSION}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "Ocp-Apim-Subscription-Key": cfg.key },
    body: JSON.stringify({
      query,
      documents: hits.map((h) => JSON.stringify({ title: h.title, heading: h.heading, text: h.text })),
      model: cfg.model,
      documentType: "json",
      targetPaths: "title,heading,text",
      returnDocuments: false,
      topK,
      sort: true,
    }),
    signal,
  });
  if (!res.ok) {
    await res.text().catch(() => undefined);
    throw new HttpError(res.status, res.headers.get("retry-after"));
  }
  const j = (await res.json()) as { scores?: { index: number; score: number }[]; meta?: { tokenUsage?: { totalTokens?: number } } };
  return { ranked: j.scores ?? [], tokens: j.meta?.tokenUsage?.totalTokens };
}

class HttpError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null) {
    super(`rerank http ${status}`);
  }
}

export const rerank: RerankFn = async (query, hits, opts = {}) => {
  const start = Date.now();
  const topN = opts.topN ?? 5;
  const fallback = (error: string | undefined, calls: number): RerankResult => ({
    hits: hits.slice(0, topN),
    ms: Date.now() - start,
    calls,
    ...(error ? { error } : {}),
  });
  if (hits.length <= 1) return fallback(undefined, 0);
  const cfg = loadConfig().rerank;
  if (!cfg.endpoint || !cfg.key) return fallback("rerank not configured", 0);

  const budget = opts.timeoutMs ?? cfg.timeoutMs;
  const candidates = hits.slice(0, MAX_DOCS);
  const topK = Math.min(topN, candidates.length);
  let calls = 0;
  try {
    for (let attempt = 0; ; attempt++) {
      const remaining = budget - (Date.now() - start);
      if (remaining <= 0) return fallback("rerank timeout", calls);
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), remaining);
      calls++;
      try {
        const out = await callProvider(cfg, query, candidates, topK, ac.signal);
        const seen = new Set<number>();
        const picked: KbHit[] = [];
        for (const { index, score } of out.ranked) {
          const h = candidates[index];
          if (!h || seen.has(index) || typeof score !== "number") continue;
          seen.add(index);
          picked.push({ ...h, rerankScore: score });
        }
        if (!picked.length) return fallback("rerank returned no usable results", calls);
        const final = picked.slice(0, topN).map((h, i) => ({ ...h, score: Math.round((1 / (i + 1)) * 1e4) / 1e4 }));
        return { hits: final, ms: Date.now() - start, calls, ...(out.tokens !== undefined ? { tokens: out.tokens } : {}) };
      } catch (e) {
        const retriable = e instanceof HttpError && (e.status === 429 || e.status === 503);
        if (!retriable || attempt > 0) throw e;
        const wait = Math.max(0, Number(e.retryAfter ?? 0) * 1000);
        if (Date.now() - start + wait >= budget) throw e;
        await new Promise((r) => setTimeout(r, wait));
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (e) {
    const msg =
      e instanceof HttpError ? e.message : (e as Error)?.name === "AbortError" ? "rerank timeout" : "rerank request failed";
    return fallback(msg, calls);
  }
};
