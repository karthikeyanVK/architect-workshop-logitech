import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import type { Config } from "../config";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Minimal config that enables reranking. */
function makeConfig(overrides: Partial<Config["rerank"]> = {}): Config {
  return {
    audience: "test",
    openai: { endpoint: "", apiKey: "", apiVersion: "", chatDeployment: "", embeddingDeployment: "", dimensions: 1536 },
    cosmos: { endpoint: "", key: "", database: "", container: "" },
    kbBlobContainer: "",
    sql: { connectionString: "", allowedTables: [], maxRows: 200, timeoutMs: 15000 },
    agent: { maxSteps: 6, historyMessages: 20 },
    logLevel: "silent",
    rerank: {
      enabled: true,
      endpoint: "https://inference.example.com",
      key: "test-key",
      model: "aisearch-reranker",
      apiVersion: "2025-05-01-preview",
      path: "/rerank",
      candidates: 30,
      topN: 5,
      timeoutMs: 10000,
      ...overrides,
    },
  };
}

/** Build a minimal Response-like object that `fetch` can return. */
function mockResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

/** Two-candidate list used by most tests. */
const TWO_CANDIDATES = [
  { id: "a", title: "Doc A", text: "text a" },
  { id: "b", title: "Doc B", text: "text b" },
];

// ── Suite ─────────────────────────────────────────────────────────────────────

describe("rerank", () => {
  // Mock `loadConfig` before importing `rerank` so each test can steer the config.
  // The module is re-imported each time via the mock factory.
  beforeEach(() => {
    vi.mock("../config", () => ({
      loadConfig: vi.fn(() => makeConfig()),
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  // ── Happy path ───────────────────────────────────────────────────────────────

  it("happy path: returns ok:true with reordered indices and scores", async () => {
    const apiResponse = {
      scores: [
        { index: 1, score: 0.9 },
        { index: 0, score: 0.6 },
      ],
      meta: { tokenUsage: { totalTokens: 42 } },
    };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(mockResponse(apiResponse)));

    const { rerank } = await import("./rerank");
    const result = await rerank("query", TWO_CANDIDATES);

    expect(result.ok).toBe(true);
    // Best-first order: index 1 (score 0.9) before index 0 (score 0.6)
    expect(result.order).toEqual([1, 0]);
    expect(result.scores.get(1)).toBe(0.9);
    expect(result.scores.get(0)).toBe(0.6);
    expect(result.tokens).toBe(42);
  });

  // ── topN cap ─────────────────────────────────────────────────────────────────

  it("topN cap: order length is capped to topK even with more candidates", async () => {
    const candidates = [
      { id: "a", title: "A", text: "a" },
      { id: "b", title: "B", text: "b" },
      { id: "c", title: "C", text: "c" },
    ];

    // Service returns only the top-2 it was asked for
    const apiResponse = {
      scores: [
        { index: 2, score: 0.95 },
        { index: 0, score: 0.7 },
      ],
      meta: {},
    };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(mockResponse(apiResponse)));

    const { rerank } = await import("./rerank");
    const result = await rerank("query", candidates, { topN: 2 });

    expect(result.ok).toBe(true);
    expect(result.order.length).toBe(2);
  });

  // ── HTTP error ───────────────────────────────────────────────────────────────

  it("HTTP 500: returns ok:false with fallback retrieval order", async () => {
    const errorResponse = {
      ok: false,
      status: 500,
      text: async () => "Internal Server Error",
      json: async () => { throw new Error("not json"); },
    } as unknown as Response;

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(errorResponse));

    const { rerank } = await import("./rerank");
    const candidates = [
      { id: "a", title: "A", text: "a" },
      { id: "b", title: "B", text: "b" },
      { id: "c", title: "C", text: "c" },
    ];
    const result = await rerank("query", candidates);

    expect(result.ok).toBe(false);
    // Fallback preserves original retrieval order [0, 1, 2] up to topN
    expect(result.order).toEqual([0, 1, 2]);
    expect(result.scores.size).toBe(0);
  });

  // ── Timeout / abort ──────────────────────────────────────────────────────────

  it("fetch AbortError: returns ok:false without throwing", async () => {
    const abortError = Object.assign(new Error("AbortError"), { name: "AbortError" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(abortError));

    const { rerank } = await import("./rerank");
    const result = await rerank("query", TWO_CANDIDATES);

    expect(result.ok).toBe(false);
    expect(result.order).toEqual([0, 1]);
  });

  // ── Empty candidates ─────────────────────────────────────────────────────────

  it("empty candidates: returns ok:false without calling fetch", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const { rerank } = await import("./rerank");
    const result = await rerank("query", []);

    expect(result.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // ── Index out of bounds ──────────────────────────────────────────────────────

  it("out-of-bounds index in response: skipped silently, falls back to retrieval order", async () => {
    // Service returns an index (99) that doesn't exist in a 2-document input
    const apiResponse = {
      scores: [{ index: 99, score: 0.8 }],
      meta: {},
    };

    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(mockResponse(apiResponse)));

    const { rerank } = await import("./rerank");
    const result = await rerank("query", TWO_CANDIDATES);

    // The invalid index is skipped → order is empty → fallback activates
    expect(result.ok).toBe(false);
    expect(result.order).toEqual([0, 1]);
  });

  // ── Disabled config ──────────────────────────────────────────────────────────

  it("disabled config: returns ok:false without calling fetch", async () => {
    // Override the loadConfig mock for this test only to return enabled:false
    const { loadConfig } = await import("../config");
    vi.mocked(loadConfig).mockReturnValueOnce(makeConfig({ enabled: false }));

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const { rerank } = await import("./rerank");
    const result = await rerank("query", TWO_CANDIDATES);

    expect(result.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
