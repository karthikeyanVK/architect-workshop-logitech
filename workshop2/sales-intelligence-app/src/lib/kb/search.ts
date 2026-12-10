import "server-only";
import { Container, CosmosClient } from "@azure/cosmos";
import { loadConfig } from "../config";
import { withSpan } from "../obs/tracing";
import { embed } from "../openai";
import { rerank } from "./rerank";
import type { KbHit, SearchMode, SearchOptions, SearchTrace } from "./types";

export const KB_CATEGORIES = [
  "Customer Intelligence",
  "Market Intelligence",
  "Product Knowledge",
  "Sales Operations",
  "Sales Playbooks",
] as const;

export type { KbHit, SearchMode, SearchOptions, SearchTrace };

const g = globalThis as unknown as { __cosmos?: CosmosClient };

function getContainer(): Container {
  const { cosmos: c } = loadConfig();
  g.__cosmos ??= new CosmosClient({ endpoint: c.endpoint, key: c.key });
  return g.__cosmos.database(c.database).container(c.container);
}

interface Row {
  docId: string; title: string; category: string; subcategory: string; source: string; blob_path: string;
  heading_path: string; chunk_index: number; text: string;
  customer_ids?: string[]; opportunity_ids?: string[]; sales_rep_ids?: string[]; lead_ids?: string[];
}

const FIELDS =
  "c.docId, c.title, c.category, c.subcategory, c.source, c.blob_path, c.heading_path, c.chunk_index, c.text, " +
  "c.customer_ids, c.opportunity_ids, c.sales_rep_ids, c.lead_ids";

/** Exact identifiers like OPP-0663 / CUST-0001 in a query, uppercased, deduped, max 5. */
export function extractIds(query: string): string[] {
  return [...new Set((query.match(/\b[A-Z]{2,6}-\d{3,6}\b/gi) ?? []).map((s) => s.toUpperCase()))].slice(0, 5);
}

// [a-z0-9] only, so terms are safe to inline as literals in FullTextScore (it takes literal terms).
const keywordTerms = (query: string): string[] => [...new Set(query.toLowerCase().match(/[a-z0-9]+/g) ?? [])].filter((t) => t.length > 1).slice(0, 12);

export const clampCandidates = (n: number): number => Math.min(Math.max(Math.trunc(n), 20), 50);

/**
 * Search over the KB chunks written by the ingestion job.
 * - mode "hybrid" (default): chunks containing an exact identifier from the query first, then BM25 + vector fused with weighted RRF (vector 3 : keyword 1).
 *   Needs the full-text policy/index on /text (npm run fulltext:add in sales-intelligence-jobs).
 * - mode "vector": pure vector baseline, no exact-ID injection, no full-text.
 * - rerank (default cfg.rerank.enabled): fetch N candidates (exact-ID chunks first, then the mode's ranking), rerank, return top.
 *   Exact-ID chunks are guaranteed to be in the candidate set but the reranker decides final order (it may demote them).
 *   Rerank is fail-open: on failure the original order truncated to top is returned.
 * Category filter is parameterized.
 */
export const searchKb = (query: string, opts: SearchOptions = {}, trace: SearchTrace = {}): Promise<KbHit[]> =>
  withSpan("rag.search", { "rag.mode": opts.mode ?? "hybrid", "rag.top": opts.top ?? 5, "rag.category": opts.category ?? "" }, async (span) => {
    const hits = await search(query, opts, trace);
    const r = trace.rerank;
    span.setAttributes({
      "rag.hits": hits.length,
      "rag.doc_refs": hits.map((h) => `${h.docId}#${h.chunkIndex}`).join(","),
      "rag.candidate_ms": trace.candidateMs ?? 0,
      "rag.rerank": !!r,
      ...(r && { "rerank.ms": r.ms, "rerank.calls": r.calls, ...(r.error && { "rerank.error": r.error }) }),
    });
    return hits;
  });

async function search(query: string, opts: SearchOptions, trace: SearchTrace): Promise<KbHit[]> {
  const t0 = Date.now();
  const cfg = loadConfig();
  const top = Math.min(Math.max(opts.top ?? 5, 1), 10);
  const mode: SearchMode = opts.mode ?? "hybrid";
  const useRerank = opts.rerank ?? cfg.rerank.enabled;
  const n = useRerank ? clampCandidates(opts.candidates ?? cfg.rerank.candidates) : top;
  const embedding = await embed(query);
  const where = opts.category ? "c.type = 'chunk' AND c.category = @cat" : "c.type = 'chunk'";
  const cat = opts.category ? [{ name: "@cat", value: opts.category }] : [];
  const container = getContainer();

  const ids = mode === "hybrid" ? extractIds(query) : [];
  const exact = ids.length
    ? (
        await container.items
          .query<Row>({
            query: `SELECT TOP @top ${FIELDS} FROM c WHERE ${where} AND (${ids.map((_, i) => `CONTAINS(c.text, @id${i})`).join(" OR ")})`,
            parameters: [{ name: "@top", value: n }, ...cat, ...ids.map((v, i) => ({ name: `@id${i}`, value: v }))],
          })
          .fetchAll()
      ).resources
    : [];

  const terms = mode === "hybrid" ? keywordTerms(query) : [];
  const ranked = terms.length
    ? `RRF(VectorDistance(c.embedding, @e), FullTextScore(c.text, ${terms.map((t) => `"${t}"`).join(", ")}), [3, 1])`
    : "VectorDistance(c.embedding, @e)";
  const { resources: hybrid } = await container.items
    .query<Row>({
      query: `SELECT TOP @top ${FIELDS} FROM c WHERE ${where} ORDER BY ${terms.length ? "RANK " : ""}${ranked}`,
      parameters: [{ name: "@top", value: n }, { name: "@e", value: embedding }, ...cat],
    })
    .fetchAll();

  const key = (r: Row) => `${r.docId}#${r.chunk_index}`;
  const seen = new Set(exact.map(key));
  const rows = [...exact, ...hybrid.filter((r) => !seen.has(key(r)))].slice(0, n);
  const { kbBlobContainer } = cfg;
  // Fused RRF scores aren't projectable; report rank-derived relevance (1 = best) instead.
  const candidates: KbHit[] = rows.map((r, i) => {
    const s = Number((1 / (i + 1)).toFixed(4));
    return {
      docId: r.docId,
      title: r.title,
      category: r.category,
      subcategory: r.subcategory,
      source: r.source,
      path: `${kbBlobContainer}/${r.blob_path}`,
      heading: r.heading_path ?? "",
      chunkIndex: r.chunk_index,
      text: r.text,
      score: s,
      originalScore: s,
      originalRank: i + 1,
      linked: { customers: r.customer_ids ?? [], opportunities: r.opportunity_ids ?? [], reps: r.sales_rep_ids ?? [], leads: r.lead_ids ?? [] },
    };
  });
  trace.candidateMs = Date.now() - t0;
  if (!useRerank) return candidates;
  const { hits, ...meta } = await rerank(query, candidates, { topN: top });
  trace.rerank = meta;
  return hits;
}

/** Health probe: number of KB documents (manifest rows). */
export async function kbDocCount(): Promise<number> {
  const { resources } = await getContainer().items.query<number>("SELECT VALUE COUNT(1) FROM c WHERE c.type = 'doc'").fetchAll();
  return resources[0] ?? 0;
}
