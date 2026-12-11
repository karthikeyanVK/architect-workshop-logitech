# Knowledge-base RAG search

The agent can search a Cosmos DB vector store (hybrid vector + BM25 keyword, optionally reranked) to answer policy, playbook, product, and market questions.

## Sub-features

- Vector search (embedding via Azure OpenAI `text-embedding-3-small`)
- Hybrid retrieval: vector + BM25 full-text, fused with weighted RRF (3:1)
- Identifier priority: exact matches for OPP-xxxx, CUST-xxxx etc. prepended
- Semantic reranking via Cosmos DB Semantic Reranker (graceful fallback on failure)
- KB sources shown with category, heading, snippet, and relevance score

## How to get to it (user POV)

Ask a policy, playbook, or competitive question:

> "What is our discount approval policy?"
> "What are the key objections for the enterprise tier?"

The agent calls `search_knowledge_base`. The activity panel shows "search_knowledge_base" with a result count. The Sources panel shows KB chips (violet "KB" badge).

## Driving it with Playwright / vitest

**Unit (vitest) — `src/lib/kb/search.test.ts`:**

```ts
// extractKeywords — stop words removed, identifiers detected
const { keywords, identifiers } = extractKeywords("Tell me about OPP-0663");
expect(identifiers).toEqual(["OPP-0663"]);

// applyWeightedRRF — document in both sets ranks highest
const fused = applyWeightedRRF(vectorHits, keywordHits, 3, 1);
expect(fused[0].id).toBe("in-both-sets");
```

**Unit (vitest) — `src/lib/kb/rerank.test.ts`:**

```ts
// Happy path: returns ok:true, best-first order
vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(mockResponse({ scores: [...] })));
const result = await rerank("query", candidates);
expect(result.ok).toBe(true);
expect(result.order[0]).toBe(highestScoredIndex);

// Graceful failure: HTTP 500 → ok:false, retrieval order preserved
// Graceful failure: disabled config → ok:false, fetch never called
```

**API (Playwright) — `e2e/rag-search.spec.ts`:**

```ts
// Stream is valid NDJSON with known event types
const events = parseNdjson(await res.text());
expect(events.length).toBeGreaterThan(0);
// Last event is "done" (success) or "error" (graceful failure)
expect(["done", "error"]).toContain(events[events.length - 1].type);
```

## Gotchas

- Full LLM-backed streaming can take 30–90 seconds. Set `test.setTimeout(130_000)` and `request timeout: 120_000` for API tests that read the full body.
- The reranker is optional — it falls back to retrieval order on HTTP errors, timeout, or missing config. Tests that assert `ok:false` are testing graceful degradation, not broken behaviour.
- The identifier regex `[A-Z]{2,6}-[A-Z0-9]{2,8}` requires at least 2 chars after the hyphen. `LEAD-7` does NOT match; `LEAD-07` does.
- Reranking is disabled in the vitest environment (config mock sets `enabled: false`); avoid importing from `search.ts` directly (it imports `server-only`).
