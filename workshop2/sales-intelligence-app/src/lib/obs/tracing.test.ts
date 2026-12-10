import { describe, expect, it, vi } from "vitest";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("../config", () => ({
  loadConfig: () => ({ logLevel: "error", agent: { historyMessages: 10, maxSteps: 3 }, openai: { chatDeployment: "dep" } }),
}));
vi.mock("../openai", () => ({ getOpenAI: () => ({ chat: { completions: { create } } }) }));

import { runAgent } from "../agent/run";
import { redact } from "../logger";
import { executeTool } from "../tools";
import { traceBuffer, withSpan } from "./tracing";

const json = (o: unknown) => ({ choices: [{ message: { content: JSON.stringify(o) } }], usage: { prompt_tokens: 100, completion_tokens: 10 } });

describe("tracing processor", () => {
  it("records agent.run -> node.* -> llm.chat with tokens, parented through the async generator and LangGraph", async () => {
    create.mockResolvedValueOnce(json({ tasks: [] })).mockResolvedValueOnce(json({ sufficient: true, gaps: "", answer: "Hi." }));
    for await (const _ of runAgent([{ role: "user", content: "hi" }])) void _;

    const spans = traceBuffer().all().find((t) => t.some((s) => s.name === "agent.run"))!;
    const byName = (n: string) => spans.filter((s) => s.name === n);
    const [root] = byName("agent.run");
    expect(root.parentId).toBeUndefined();
    expect(root.attrs).toMatchObject({ "agent.route": "DIRECT" });
    for (const n of ["node.plan", "node.reason"]) expect(byName(n)[0].parentId).toBe(root.spanId);
    const llm = byName("llm.chat");
    expect(llm).toHaveLength(2);
    expect(new Set(llm.map((s) => s.parentId))).toEqual(new Set([byName("node.plan")[0].spanId, byName("node.reason")[0].spanId]));
    expect(llm[0].attrs).toMatchObject({ "gen_ai.request.model": "dep", "gen_ai.usage.input_tokens": 100, "gen_ai.usage.output_tokens": 10 });
  });

  it("marks failed spans with error status and HTTP status (429)", async () => {
    const err = Object.assign(new Error("Too Many Requests"), { status: 429 });
    await expect(withSpan("llm.chat", {}, () => Promise.reject(err))).rejects.toBe(err);
    const s = traceBuffer().all().flat().find((x) => x.error === "Too Many Requests")!;
    expect(s).toMatchObject({ status: "error", attrs: { "http.response.status_code": 429, "error.type": "rate_limited" } });
  });

  it("traces tool failures without throwing", async () => {
    const r = await executeTool("no_such_tool", "{}", { log: { warn() {} } as never, addSource: () => "S1" });
    expect(r.result.ok).toBe(false);
    const s = traceBuffer().all().flat().find((x) => x.name === "tool.no_such_tool")!;
    expect(s).toMatchObject({ status: "error", attrs: { "tool.ok": false } });
  });
});

describe("redact", () => {
  it("drops credential-like keys at any depth and keeps the rest", () => {
    const out = redact({ msg: "x", apiKey: "k", nested: { password: "p", Authorization: "b", rows: 3, list: [{ connectionString: "c", ok: 1 }] }, accessToken: "t" });
    expect(out).toEqual({ msg: "x", nested: { rows: 3, list: [{ ok: 1 }] } });
  });
});
