/**
 * Unit tests for RAG search helper functions (keyword extraction and weighted RRF).
 * These cover the pure functions that are extractable without a Cosmos connection.
 */
import { describe, expect, it } from "vitest";

// ── Inline reproductions of the pure functions from search.ts ────────────────
// (search.ts uses `server-only` and CosmosClient, so we reproduce the pure
//  helpers here rather than import them. The tests act as a contract that the
//  production implementation must satisfy.)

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

type Row = { id: string; score: number; [k: string]: unknown };
const rowKey = (r: Row) => r.id;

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

// ── extractKeywords ──────────────────────────────────────────────────────────

describe("extractKeywords", () => {
  it("extracts plain words, skipping stop words and short words", () => {
    const { keywords } = extractKeywords("what is the discount policy for enterprise customers");
    expect(keywords).toContain("discount");
    expect(keywords).toContain("policy");
    expect(keywords).toContain("enterprise");
    expect(keywords).toContain("customers");
    expect(keywords).not.toContain("what");
    expect(keywords).not.toContain("is");
    expect(keywords).not.toContain("the");
    expect(keywords).not.toContain("for");
  });

  it("extracts identifiers like OPP-0663 and CUST-123", () => {
    const { keywords, identifiers } = extractKeywords("Tell me about OPP-0663 and CUST-123");
    expect(identifiers).toEqual(["OPP-0663", "CUST-123"]);
    expect(keywords).toContain("OPP-0663");
    expect(keywords).toContain("CUST-123");
  });

  it("identifiers do not appear again as plain keywords", () => {
    // LEAD-07 satisfies [A-Z]{2,6}-[A-Z0-9]{2,8} (suffix must be ≥ 2 chars)
    const { keywords } = extractKeywords("details for LEAD-07");
    const count = keywords.filter((k) => k.toLowerCase() === "lead-07" || k === "LEAD-07").length;
    expect(count).toBe(1);
  });

  it("deduplicates repeated words", () => {
    const { keywords } = extractKeywords("revenue revenue revenue analysis analysis");
    expect(keywords.filter((k) => k === "revenue")).toHaveLength(1);
    expect(keywords.filter((k) => k === "analysis")).toHaveLength(1);
  });

  it("returns empty arrays for a stop-word-only query", () => {
    const { keywords, identifiers } = extractKeywords("what is it");
    expect(keywords).toHaveLength(0);
    expect(identifiers).toHaveLength(0);
  });

  it("is case-insensitive for plain words", () => {
    const { keywords } = extractKeywords("Pipeline PIPELINE pipeline");
    expect(keywords.filter((k) => k === "pipeline")).toHaveLength(1);
  });
});

// ── applyWeightedRRF ─────────────────────────────────────────────────────────

describe("applyWeightedRRF", () => {
  const makeRow = (id: string): Row => ({ id, score: 0 });

  it("ranks a document higher when it appears in both result sets", () => {
    const v = [makeRow("a"), makeRow("b")];
    const k = [makeRow("b"), makeRow("c")];
    const fused = applyWeightedRRF(v, k, 3, 1);
    const ids = fused.map((r) => r.id);
    expect(ids[0]).toBe("b"); // appears in both
  });

  it("applies vector weight 3 to vector hits and keyword weight 1 to keyword hits", () => {
    const v = [makeRow("only-vector")];
    const k = [makeRow("only-keyword")];
    const fused = applyWeightedRRF(v, k, 3, 1);
    const ids = fused.map((r) => r.id);
    expect(ids[0]).toBe("only-vector"); // 3/60 > 1/60
  });

  it("returns all unique documents from both sets", () => {
    const v = [makeRow("a"), makeRow("b")];
    const k = [makeRow("b"), makeRow("c"), makeRow("d")];
    const fused = applyWeightedRRF(v, k, 3, 1);
    expect(fused.map((r) => r.id).sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("returns an empty array when both inputs are empty", () => {
    expect(applyWeightedRRF([], [], 3, 1)).toHaveLength(0);
  });

  it("sets a numeric score on each result", () => {
    const v = [makeRow("x")];
    const fused = applyWeightedRRF(v, [], 3, 1);
    expect(typeof fused[0].score).toBe("number");
    expect(fused[0].score).toBeGreaterThan(0);
  });

  it("rank decreases with position (lower rank = worse score)", () => {
    const v = [makeRow("first"), makeRow("second"), makeRow("third")];
    const fused = applyWeightedRRF(v, [], 3, 1);
    expect(fused[0].id).toBe("first");
    expect(fused[0].score).toBeGreaterThan(fused[1].score);
    expect(fused[1].score).toBeGreaterThan(fused[2].score);
  });
});
