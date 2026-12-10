import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({ loadConfig: vi.fn() }));
import { loadConfig } from "../config";
import { rerank } from "./rerank";
import type { KbHit } from "./types";

const cfg = (over = {}) => ({
  rerank: { enabled: true, candidates: 30, timeoutMs: 200, endpoint: "https://x.test", key: "k", model: "m", ...over },
});
const hit = (n: number): KbHit => ({
  docId: `d${n}`, title: `t${n}`, category: "c", subcategory: "s", source: "src", path: "p", heading: "h",
  chunkIndex: n, text: `text ${n}`, score: 1 / (n + 1), originalScore: 1 / (n + 1), originalRank: n + 1,
  linked: { customers: [`c${n}`], opportunities: [], reps: [], leads: [] },
});
const hits = [0, 1, 2, 3].map(hit);
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => { vi.mocked(loadConfig).mockReturnValue(cfg() as never); });
afterEach(() => vi.unstubAllGlobals());

describe("rerank", () => {
  it("reorders, preserves fields, rescales score", async () => {
    const f = vi.fn().mockResolvedValue(ok({ scores: [{ index: 2, score: 0.9 }, { index: 0, score: 0.5 }], meta: { tokenUsage: { totalTokens: 42 } } }));
    vi.stubGlobal("fetch", f);
    const r = await rerank("q", hits, { topN: 2 });
    expect(r.hits.map((h) => h.docId)).toEqual(["d2", "d0"]);
    expect(r.hits[0]).toMatchObject({ linked: hits[2].linked, originalRank: 3, originalScore: hits[2].originalScore, rerankScore: 0.9, score: 1 });
    expect(r.hits[1].score).toBe(0.5);
    expect(r).toMatchObject({ calls: 1, tokens: 42 });
    expect(r.error).toBeUndefined();
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ topK: 2, documentType: "json", targetPaths: "title,heading,text" });
  });

  it("times out fail-open", async () => {
    vi.stubGlobal("fetch", vi.fn((_u, init: RequestInit) => new Promise((_, rej) => init.signal!.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" }))))));
    const r = await rerank("q", hits, { topN: 3, timeoutMs: 20 });
    expect(r.hits.map((h) => h.docId)).toEqual(["d0", "d1", "d2"]);
    expect(r).toMatchObject({ calls: 1, error: "rerank timeout" });
  });

  it("500 fail-open without retry", async () => {
    const f = vi.fn().mockResolvedValue(ok({}, 500));
    vi.stubGlobal("fetch", f);
    const r = await rerank("q", hits, { topN: 2 });
    expect(r.hits).toHaveLength(2);
    expect(r.error).toBe("rerank http 500");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("retries once on 429 then succeeds", async () => {
    const f = vi.fn().mockResolvedValueOnce(ok({}, 429)).mockResolvedValueOnce(ok({ scores: [{ index: 1, score: 0.7 }] }));
    vi.stubGlobal("fetch", f);
    const r = await rerank("q", hits, { topN: 1 });
    expect(r).toMatchObject({ calls: 2 });
    expect(r.hits[0].docId).toBe("d1");
  });

  it("missing config", async () => {
    vi.mocked(loadConfig).mockReturnValue(cfg({ key: "" }) as never);
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await rerank("q", hits, { topN: 2 });
    expect(r).toMatchObject({ calls: 0, error: "rerank not configured" });
    expect(r.hits).toHaveLength(2);
    expect(f).not.toHaveBeenCalled();
  });

  it("skips empty / single hit", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await rerank("q", [])).toMatchObject({ hits: [], calls: 0 });
    const r = await rerank("q", [hits[0]]);
    expect(r).toMatchObject({ calls: 0 });
    expect(r.error).toBeUndefined();
    expect(f).not.toHaveBeenCalled();
  });

  it("ignores missing/invalid indices; falls back if none usable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok({ scores: [{ index: 99, score: 1 }, { index: 3, score: 0.4 }, { index: 3, score: 0.3 }] })));
    const r = await rerank("q", hits, { topN: 5 });
    expect(r.hits.map((h) => h.docId)).toEqual(["d3"]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(ok({ scores: [{ index: 99, score: 1 }] })));
    const r2 = await rerank("q", hits, { topN: 2 });
    expect(r2.hits.map((h) => h.docId)).toEqual(["d0", "d1"]);
    expect(r2.error).toBeDefined();
  });
});
