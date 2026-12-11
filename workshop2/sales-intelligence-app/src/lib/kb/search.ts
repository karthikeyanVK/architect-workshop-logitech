import "server-only";
import { Container, CosmosClient } from "@azure/cosmos";
import { loadConfig } from "../config";
import { embed } from "../openai";
import { rerank as rerankDocs } from "./rerank";

export const KB_CATEGORIES = [
  "Customer Intelligence",
  "Market Intelligence",
  "Product Knowledge",
  "Sales Operations",
  "Sales Playbooks",
] as const;

export type SearchMode = "vector" | "hybrid";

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
  score: number; // weighted RRF score (higher = more relevant); vector-only fallback uses VectorDistance (lower = closer)
  rerankScore?: number; // relevance score from semantic reranker (0..1); present only when reranking was applied
  linked: { customers: string[]; opportunities: string[]; reps: string[]; leads: string[] };
}

const g = globalThis as unknown as { __cosmos?: CosmosClient };

function getContainer(): Container {
  const { cosmos: c } = loadConfig();
  g.__cosmos ??= new CosmosClient({ endpoint: c.endpoint, key: c.key });
  return g.__cosmos.database(c.database).container(c.container);
}

interface Row {
  id: string;
  docId: string; title: string; category: string; subcategory: string; source: string; blob_path: string;
  heading_path: string; chunk_index: number; text: string; score: number;
  customer_ids?: string[]; opportunity_ids?: string[]; sales_rep_ids?: string[]; lead_ids?: string[];
}

/** Matches exact identifiers like OPP-0663, CUST-123, LEAD-7, REP-42 */
const IDENTIFIER_RE = /\b[A-Z]{2,6}-[A-Z0-9]{2,8}\b/g;

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could",
  "should", "may", "might", "shall", "can", "need", "must", "ought",
  "i", "me", "my", "we", "our", "you", "your", "he", "she", "it", "they",
  "in", "on", "at", "to", "for", "of", "with", "by", "from", "as",
  "and", "or", "but", "not", "this", "that", "these", "those",
  "what", "how", "when", "where", "who", "which", "why", "get", "give",
]);

function extractKeywords(query: string): { keywords: string[]; identifiers: string[] } {
  const identifiers = [...query.matchAll(IDENTIFIER_RE)].map((m) => m[0]);
  const identifierSet = new Set(identifiers.map((id) => id.toLowerCase()));
  const words = query
    .replace(IDENTIFIER_RE, " ")
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !identifierSet.has(w));
  return { keywords: [...new Set([...identifiers, ...words])], identifiers };
}

const RRF_K = 60;

function rowKey(r: Row): string {
  return r.id ?? `${r.docId}:${r.chunk_index}`;
}

function applyWeightedRRF(
  vectorHits: Row[],
  keywordHits: Row[],
  vectorWeight: number,
  keywordWeight: number,
): Row[] {
  const scores = new Map<string, number>();
  const hitMap = new Map<string, Row>();

  for (const [rank, hit] of vectorHits.entries()) {
    const key = rowKey(hit);
    scores.set(key, (scores.get(key) ?? 0) + vectorWeight / (rank + RRF_K));
    hitMap.set(key, hit);
  }
  for (const [rank, hit] of keywordHits.entries()) {
    const key = rowKey(hit);
    scores.set(key, (scores.get(key) ?? 0) + keywordWeight / (rank + RRF_K));
    hitMap.set(key, hit);
  }

  return [...hitMap.entries()]
    .sort((a, b) => (scores.get(b[0]) ?? 0) - (scores.get(a[0]) ?? 0))
    .map(([key, hit]) => ({ ...hit, score: Number(((scores.get(key) ?? 0) * 1000).toFixed(4)) }));
}

function toHit(r: Row, kbBlobContainer: string): KbHit {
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
    score: Number(r.score.toFixed(4)),
    linked: {
      customers: r.customer_ids ?? [],
      opportunities: r.opportunity_ids ?? [],
      reps: r.sales_rep_ids ?? [],
      leads: r.lead_ids ?? [],
    },
  };
}

const SELECT_COLS =
  "c.id, c.docId, c.title, c.category, c.subcategory, c.source, c.blob_path, " +
  "c.heading_path, c.chunk_index, c.text, c.customer_ids, c.opportunity_ids, c.sales_rep_ids, c.lead_ids";

/**
 * Adds a full-text policy + index on /text to the knowledge-base container.
 * Idempotent — safe to call repeatedly; skips the replace when already configured.
 * Call once during deployment or at application startup before hybrid search is used.
 */
export async function ensureFullTextIndex(): Promise<void> {
  const container = getContainer();
  const { resource: def } = await container.read();
  if (!def) throw new Error("Container not found");

  // Type-assert through unknown: fullTextPolicy / fullTextIndexes are not in older SDK typings
  type AnyPolicy = Record<string, unknown>;
  const policy = (def.indexingPolicy ?? {}) as AnyPolicy;
  const ftPolicy = policy.fullTextPolicy as { fullTextPaths?: { path: string }[] } | undefined;
  const ftIndexes = (policy.fullTextIndexes as { path: string }[] | undefined) ?? [];

  if (ftPolicy?.fullTextPaths?.some((p) => p.path === "/text") && ftIndexes.some((i) => i.path === "/text")) {
    return; // already configured
  }

  const updatedPolicy: AnyPolicy = {
    ...policy,
    fullTextPolicy: {
      defaultLanguage: "en-US",
      fullTextPaths: [...(ftPolicy?.fullTextPaths ?? []).filter((p) => p.path !== "/text"), { path: "/text", language: "en-US" }],
    },
    fullTextIndexes: [...ftIndexes.filter((i) => i.path !== "/text"), { path: "/text" }],
  };

  await container.replace({ ...def, indexingPolicy: updatedPolicy as never });
}

/**
 * Raw retrieval without reranking — returns a candidate pool of `KbHit`s in retrieval order.
 * Used by the eval runner to share one embedding across modes and reranking.
 *
 * @param embedding  Optional pre-computed embedding vector; if omitted one is computed.
 */
export async function retrieve(
  query: string,
  opts: { mode?: SearchMode; category?: string; poolSize?: number; embedding?: number[] } = {},
): Promise<KbHit[]> {
  const { cosmos: c, kbBlobContainer } = loadConfig();
  void c; // accessed via getContainer()
  const poolSize = Math.min(Math.max(opts.poolSize ?? 30, 1), 50);
  const mode: SearchMode = opts.mode ?? "hybrid";

  const { keywords, identifiers } = extractKeywords(query);
  const where = opts.category ? "c.type = 'chunk' AND c.category = @cat" : "c.type = 'chunk'";
  const catParam = opts.category ? [{ name: "@cat", value: opts.category }] : [];
  const embedding = opts.embedding ?? (await embed(query));

  // ── Vector search ──────────────────────────────────────────────────────────
  const vectorPromise = getContainer()
    .items.query<Row>({
      query:
        `SELECT TOP @pool ${SELECT_COLS}, VectorDistance(c.embedding, @e) AS score ` +
        `FROM c WHERE ${where} ORDER BY VectorDistance(c.embedding, @e)`,
      parameters: [{ name: "@pool", value: poolSize }, { name: "@e", value: embedding }, ...catParam],
    })
    .fetchAll();

  // ── BM25 keyword search (hybrid mode only) ─────────────────────────────────
  const keywordPromise =
    mode === "hybrid" && keywords.length > 0
      ? getContainer()
          .items.query<Row>({
            query:
              `SELECT TOP @pool ${SELECT_COLS}, FullTextScore(c.text, @keywords) AS score ` +
              `FROM c WHERE ${where} AND FullTextContainsAny(c.text, @keywords) ` +
              `ORDER BY FullTextScore(c.text, @keywords) DESC`,
            parameters: [{ name: "@pool", value: poolSize }, { name: "@keywords", value: keywords }, ...catParam],
          })
          .fetchAll()
          .catch(() => ({ resources: [] as Row[] }))
      : Promise.resolve({ resources: [] as Row[] });

  const [{ resources: vectorHits }, { resources: keywordHits }] = await Promise.all([vectorPromise, keywordPromise]);

  const fused =
    mode === "hybrid" ? applyWeightedRRF(vectorHits, keywordHits, 3, 1) : vectorHits;

  // ── Identifier priority ────────────────────────────────────────────────────
  if (identifiers.length > 0) {
    const containsClause = identifiers.map((_, i) => `CONTAINS(c.text, @id${i})`).join(" OR ");
    const idParams = identifiers.map((id, i) => ({ name: `@id${i}`, value: id }));
    const { resources: idRows } = await getContainer()
      .items.query<Row>({
        query:
          `SELECT TOP @pool ${SELECT_COLS}, 1.0 AS score ` +
          `FROM c WHERE c.type = 'chunk' AND (${containsClause})`,
        parameters: [{ name: "@pool", value: poolSize }, ...idParams],
      })
      .fetchAll()
      .catch(() => ({ resources: [] as Row[] }));

    if (idRows.length > 0) {
      const idKeySet = new Set(idRows.map(rowKey));
      const idResults = idRows.map((r) => toHit(r, kbBlobContainer));
      const rest = fused.filter((r) => !idKeySet.has(rowKey(r))).map((r) => toHit(r, kbBlobContainer));
      return [...idResults, ...rest].slice(0, poolSize);
    }
  }

  return fused.slice(0, poolSize).map((r) => toHit(r, kbBlobContainer));
}

/**
 * Hybrid retrieval: vector search (semantic) + BM25 keyword search (full-text), fused with
 * weighted RRF (vector 3 : keyword 1). If the query contains an exact identifier such as
 * OPP-0663, chunks containing that identifier are prepended before the RRF-ranked results.
 *
 * Falls back to vector-only search when the full-text index is not yet configured.
 * Pass `rerank: true` (or rely on the config default) to apply semantic reranking after retrieval.
 */
export async function searchKb(
  query: string,
  opts: { top?: number; category?: string; mode?: SearchMode; rerank?: boolean } = {},
): Promise<KbHit[]> {
  const cfg = loadConfig();
  const top = Math.min(Math.max(opts.top ?? 5, 1), 10);
  const shouldRerank = opts.rerank ?? cfg.rerank.enabled;
  const poolSize = shouldRerank ? cfg.rerank.candidates : top * 4;

  // ── Retrieve candidate pool ────────────────────────────────────────────────
  const candidates = await retrieve(query, {
    mode: opts.mode ?? "hybrid",
    category: opts.category,
    poolSize,
  });

  if (!shouldRerank) {
    return candidates.slice(0, top);
  }

  // ── Semantic reranking ─────────────────────────────────────────────────────
  const rerankCandidates = candidates.map((h) => ({ id: h.docId, title: h.title, text: h.text }));
  const outcome = await rerankDocs(query, rerankCandidates, { topN: top });

  if (!outcome.ok) {
    // Reranking failed gracefully — fall back to retrieval order
    return candidates.slice(0, top);
  }

  return outcome.order.map((idx) => ({
    ...candidates[idx],
    rerankScore: outcome.scores.get(idx),
  }));
}

/** Health probe: number of KB documents (manifest rows). */
export async function kbDocCount(): Promise<number> {
  const { resources } = await getContainer()
    .items.query<number>("SELECT VALUE COUNT(1) FROM c WHERE c.type = 'doc'")
    .fetchAll();
  return resources[0] ?? 0;
}
