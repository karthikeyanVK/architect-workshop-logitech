/**
 * gen-rerank-dataset.ts
 *
 * Generates a deterministic 200-query evaluation dataset for the RAG reranking pipeline.
 * Reads chunks from Cosmos DB and a SQL sample, then produces rerank-queries.json.
 *
 * Run with:
 *   node --env-file=.env \
 *        --import ./scripts/server-only-loader.mjs \
 *        --import tsx/esm \
 *        scripts/gen-rerank-dataset.ts
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CosmosClient } from "@azure/cosmos";
import { loadConfig } from "../src/lib/config.js";
import { runQuery } from "../src/lib/sql/db.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type SearchMode = "hybrid" | "vector";
export type QuerySource = "kb" | "identifier";

export interface QueryRecord {
  id: string;
  query: string;
  category?: string;
  mode_hint?: SearchMode;
  relevantDocIds: string[];
  source: QuerySource;
}

interface ChunkRow {
  id: string;
  docId: string;
  title: string;
  category: string;
  subcategory: string;
  heading_path: string;
  chunk_index: number;
  text: string;
  customer_ids?: string[];
  opportunity_ids?: string[];
  sales_rep_ids?: string[];
  lead_ids?: string[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const KB_CATEGORIES = [
  "Customer Intelligence",
  "Market Intelligence",
  "Product Knowledge",
  "Sales Operations",
  "Sales Playbooks",
] as const;

type KbCategory = (typeof KB_CATEGORIES)[number];

const QUERIES_PER_CATEGORY = 32; // 5 × 32 = 160 KB-derived queries
const IDENTIFIER_TARGET = 40;
const TOTAL_TARGET = 200;

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could",
  "should", "may", "might", "shall", "can", "need", "must", "ought",
  "i", "me", "my", "we", "our", "you", "your", "he", "she", "it", "they",
  "in", "on", "at", "to", "for", "of", "with", "by", "from", "as",
  "and", "or", "but", "not", "this", "that", "these", "those",
  "what", "how", "when", "where", "who", "which", "why", "get", "give",
  "its", "also", "into", "than", "more", "their", "about", "over",
  "each", "such", "then", "thus", "both", "here", "there", "been",
]);

// ---------------------------------------------------------------------------
// Deterministic helpers (no Math.random())
// ---------------------------------------------------------------------------

/**
 * Returns every Nth item from the array to yield approximately `target` items.
 * When the array is shorter than target, returns the full array.
 */
function sampleEveryNth<T>(items: T[], target: number): T[] {
  if (items.length <= target) return items;
  const step = Math.floor(items.length / target);
  const result: T[] = [];
  for (let i = 0; i < items.length && result.length < target; i += step) {
    result.push(items[i]);
  }
  return result;
}

/**
 * Deterministic Fisher-Yates shuffle using a simple LCG seeded by a string hash.
 * Produces the same output for the same input.
 */
function deterministicShuffle<T>(arr: T[], seed: string): T[] {
  const copy = [...arr];
  // Simple djb2-style hash -> seed for LCG
  let s = 5381;
  for (let i = 0; i < seed.length; i++) {
    s = ((s << 5) + s) ^ seed.charCodeAt(i);
    s = s >>> 0; // keep 32-bit unsigned
  }

  // LCG parameters (Numerical Recipes)
  const a = 1664525;
  const c = 1013904223;
  const m = 2 ** 32;

  function next(): number {
    s = ((a * s + c) >>> 0) % m;
    return s / m;
  }

  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ---------------------------------------------------------------------------
// Keyword extraction (mirrors search.ts style)
// ---------------------------------------------------------------------------

function extractSalientKeywords(text: string, maxCount = 3): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));

  // Count frequency for saliency
  const freq = new Map<string, number>();
  for (const w of words) {
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }

  // Sort by frequency desc, then alphabetically for determinism
  const sorted = [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([w]) => w);

  // Deduplicate and return first maxCount
  const seen = new Set<string>();
  const result: string[] = [];
  for (const w of sorted) {
    if (!seen.has(w)) {
      seen.add(w);
      result.push(w);
      if (result.length >= maxCount) break;
    }
  }
  return result;
}

function buildKbQuery(chunk: ChunkRow): string {
  const parts: string[] = [];

  // Title (strip leading/trailing whitespace)
  if (chunk.title) parts.push(chunk.title.trim());

  // Last segment of heading path gives context
  if (chunk.heading_path) {
    const lastHeading = chunk.heading_path.split(" > ").pop()?.trim() ?? "";
    if (lastHeading && lastHeading.toLowerCase() !== chunk.title.toLowerCase()) {
      parts.push(lastHeading);
    }
  }

  // 2-3 salient keywords from text
  const keywords = extractSalientKeywords(chunk.text, 3);
  if (keywords.length > 0) parts.push(keywords.join(" "));

  return parts.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Cosmos DB fetch
// ---------------------------------------------------------------------------

async function fetchAllChunks(cfg: ReturnType<typeof loadConfig>): Promise<ChunkRow[]> {
  console.log("Connecting to Cosmos DB...");
  const client = new CosmosClient({ endpoint: cfg.cosmos.endpoint, key: cfg.cosmos.key });
  const container = client.database(cfg.cosmos.database).container(cfg.cosmos.container);

  const query =
    "SELECT c.id, c.docId, c.title, c.category, c.subcategory, c.heading_path, " +
    "c.chunk_index, c.text, c.customer_ids, c.opportunity_ids, c.sales_rep_ids, c.lead_ids " +
    "FROM c WHERE c.type = 'chunk'";

  console.log("Fetching chunks from Cosmos DB...");
  const { resources } = await container.items
    .query<ChunkRow>({ query })
    .fetchAll();

  console.log(`  Fetched ${resources.length} chunks.`);
  return resources;
}

// ---------------------------------------------------------------------------
// SQL sample fetch
// ---------------------------------------------------------------------------

interface CustomerRow {
  customer_code: string;
  company_name: string;
}

interface OpportunityRow {
  opportunity_code: string;
  deal_name: string;
}

async function fetchSqlContext(): Promise<{
  customers: CustomerRow[];
  opportunities: OpportunityRow[];
}> {
  console.log("Fetching SQL context (customers + opportunities)...");
  const [custResult, oppResult] = await Promise.all([
    runQuery<CustomerRow>("SELECT TOP 50 customer_code, company_name FROM dbo.customers"),
    runQuery<OpportunityRow>("SELECT TOP 50 opportunity_code, deal_name FROM dbo.opportunities"),
  ]);
  console.log(
    `  Fetched ${custResult.rows.length} customers, ${oppResult.rows.length} opportunities from SQL.`,
  );
  return { customers: custResult.rows, opportunities: oppResult.rows };
}

// ---------------------------------------------------------------------------
// KB-derived query generation
// ---------------------------------------------------------------------------

function generateKbQueries(chunks: ChunkRow[]): QueryRecord[] {
  // Group chunks by category
  const byCategory = new Map<string, ChunkRow[]>();
  for (const cat of KB_CATEGORIES) {
    byCategory.set(cat, []);
  }
  for (const chunk of chunks) {
    const cat = chunk.category as KbCategory;
    if (byCategory.has(cat)) {
      byCategory.get(cat)!.push(chunk);
    }
  }

  // Build a docId -> Set<sibling docIds> mapping (all chunks in same doc)
  // For relevantDocIds we just need the docId itself — any chunk from that doc counts.
  const records: QueryRecord[] = [];

  for (const cat of KB_CATEGORIES) {
    const catChunks = byCategory.get(cat) ?? [];

    // Sort deterministically by docId + chunk_index
    const sorted = [...catChunks].sort((a, b) => {
      const docCmp = a.docId.localeCompare(b.docId);
      return docCmp !== 0 ? docCmp : (a.chunk_index ?? 0) - (b.chunk_index ?? 0);
    });

    // Sample to target 32 queries per category
    const sampled = sampleEveryNth(sorted, QUERIES_PER_CATEGORY);

    for (const chunk of sampled) {
      const query = buildKbQuery(chunk);
      if (!query) continue;

      // mode_hint: "vector" if no keywords extractable, else "hybrid"
      const keywords = extractSalientKeywords(chunk.text, 1);
      const mode_hint: SearchMode = keywords.length > 0 ? "hybrid" : "vector";

      records.push({
        id: "", // filled in later
        query,
        category: cat,
        mode_hint,
        relevantDocIds: [chunk.docId],
        source: "kb",
      });
    }
  }

  return records;
}

// ---------------------------------------------------------------------------
// Identifier-based query generation
// ---------------------------------------------------------------------------

type IdType = "customer" | "opportunity" | "sales_rep" | "lead";

interface IdentifierEntry {
  id: string;
  type: IdType;
}

function buildIdentifierQuery(id: string, type: IdType): string {
  switch (type) {
    case "customer":
      return `account context for ${id}`;
    case "opportunity":
      return `what do we know about ${id}`;
    case "sales_rep":
      return `sales representative profile ${id}`;
    case "lead":
      return `lead information for ${id}`;
  }
}

function generateIdentifierQueries(
  chunks: ChunkRow[],
  sqlCustomers: CustomerRow[],
  sqlOpportunities: OpportunityRow[],
): QueryRecord[] {
  // Collect: identifier -> set of docIds containing it
  const idToDocIds = new Map<string, { type: IdType; docIds: Set<string> }>();

  function add(id: string, type: IdType, docId: string) {
    if (!id) return;
    const key = `${type}:${id}`;
    if (!idToDocIds.has(key)) {
      idToDocIds.set(key, { type, docIds: new Set() });
    }
    idToDocIds.get(key)!.docIds.add(docId);
  }

  for (const chunk of chunks) {
    for (const id of chunk.customer_ids ?? []) add(id, "customer", chunk.docId);
    for (const id of chunk.opportunity_ids ?? []) add(id, "opportunity", chunk.docId);
    for (const id of chunk.sales_rep_ids ?? []) add(id, "sales_rep", chunk.docId);
    for (const id of chunk.lead_ids ?? []) add(id, "lead", chunk.docId);
  }

  // Also seed from SQL codes that may not appear in chunk arrays
  for (const row of sqlCustomers) {
    if (row.customer_code) {
      const key = `customer:${row.customer_code}`;
      if (!idToDocIds.has(key)) {
        idToDocIds.set(key, { type: "customer", docIds: new Set() });
      }
    }
  }
  for (const row of sqlOpportunities) {
    if (row.opportunity_code) {
      const key = `opportunity:${row.opportunity_code}`;
      if (!idToDocIds.has(key)) {
        idToDocIds.set(key, { type: "opportunity", docIds: new Set() });
      }
    }
  }

  // Filter to entries that have at least one relevant docId (SQL-only entries have none — skip)
  const withDocs = [...idToDocIds.entries()].filter(([, v]) => v.docIds.size > 0);

  // Sort deterministically by key
  withDocs.sort(([a], [b]) => a.localeCompare(b));

  // Deterministic shuffle with fixed seed, then take first IDENTIFIER_TARGET
  const shuffled = deterministicShuffle(withDocs, "identifier-seed-v1");
  const sampled = shuffled.slice(0, IDENTIFIER_TARGET);

  return sampled.map(([key, { type, docIds }]) => {
    const id = key.slice(type.length + 1); // strip "type:" prefix
    return {
      id: "",
      query: buildIdentifierQuery(id, type),
      mode_hint: "hybrid" as SearchMode,
      relevantDocIds: [...docIds].sort(),
      source: "identifier" as QuerySource,
    };
  });
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const cfg = loadConfig();

  // 1. Fetch all chunks from Cosmos DB
  const chunks = await fetchAllChunks(cfg);

  // 2. Fetch SQL context
  let sqlCustomers: CustomerRow[] = [];
  let sqlOpportunities: OpportunityRow[] = [];
  try {
    const sqlCtx = await fetchSqlContext();
    sqlCustomers = sqlCtx.customers;
    sqlOpportunities = sqlCtx.opportunities;
  } catch (err) {
    console.warn("Warning: SQL fetch failed, proceeding with identifier queries from chunks only.", err);
  }

  // 3. Generate KB-derived queries (target ≥ 160)
  const kbRecords = generateKbQueries(chunks);

  // 4. Generate identifier-based queries (target ~40)
  const idRecords = generateIdentifierQueries(chunks, sqlCustomers, sqlOpportunities);

  // 5. Merge, trim to 200 total, assign sequential IDs
  //    Interleave so final list is representative: KB first, identifier queries after
  const combined: QueryRecord[] = [...kbRecords, ...idRecords].slice(0, TOTAL_TARGET);

  for (let i = 0; i < combined.length; i++) {
    combined[i].id = `q${String(i + 1).padStart(3, "0")}`;
  }

  // 6. Write output
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(__dirname, "../src/lib/eval/dataset");
  const outFile = path.join(outDir, "rerank-queries.json");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(combined, null, 2) + "\n", "utf-8");

  // 7. Print summary
  const categoryCounts = new Map<string, number>();
  let identifierCount = 0;
  for (const r of combined) {
    if (r.source === "kb" && r.category) {
      categoryCounts.set(r.category, (categoryCounts.get(r.category) ?? 0) + 1);
    } else if (r.source === "identifier") {
      identifierCount++;
    }
  }

  console.log("\n=== Dataset Generation Summary ===");
  console.log(`Total records written: ${combined.length}`);
  console.log("\nKB-derived queries by category:");
  for (const cat of KB_CATEGORIES) {
    console.log(`  ${cat}: ${categoryCounts.get(cat) ?? 0}`);
  }
  console.log(`\nIdentifier-based queries: ${identifierCount}`);
  console.log(`\nOutput: ${outFile}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
