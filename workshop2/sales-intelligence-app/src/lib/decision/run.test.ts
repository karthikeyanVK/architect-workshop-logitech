import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const executeTool = vi.fn();
vi.mock("../config", () => ({ loadConfig: () => ({ logLevel: "error", openai: { chatDeployment: "dep" } }) }));
vi.mock("../openai", () => ({ getOpenAI: () => ({ chat: { completions: { create } } }) }));
vi.mock("../tools", () => ({ openAiTools: () => [{ type: "function", function: { name: "run_sql" } }, { type: "function", function: { name: "other" } }], executeTool: (...a: unknown[]) => executeTool(...a) }));

import { cleanInput, MAX_STEPS, runDecision } from "./run";
import { DecisionError } from "./types";

const reply = (o: unknown) => ({ choices: [{ message: { content: typeof o === "string" ? o : JSON.stringify(o) } }] });
const toolCall = (name: string, args = "{}") => ({ choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name, arguments: args } }] } }] });
const draft = {
  summary: "Context [S1]",
  criteria: [{ name: "Revenue", weight: 3, rationale: "" }, { name: "Risk", weight: 1, rationale: "" }],
  options: [
    { name: "Discount", description: "", risks: [], scores: [{ criterion: "Revenue", score: 2, rationale: "costly [S1]" }, { criterion: "Risk", score: 3, rationale: "meh [S1]" }] },
    { name: "Value reset", description: "", risks: ["exec time"], scores: [{ criterion: "Revenue", score: 5, rationale: "keeps ARR [S1]" }, { criterion: "Risk", score: 4, rationale: "fine [S404]" }] },
  ],
};
const rec = { rationale: "Value reset wins [S1][S404]", next_steps: [{ action: "Run session", owner: "VP CS", due: "this week", impact: "High" }] };
const isRec = (req: { messages: { content: string }[] }) => req.messages[0].content.includes("write the recommendation");

beforeEach(() => {
  create.mockReset();
  executeTool.mockReset();
  executeTool.mockImplementation(async (_n: string, _a: string, ctx: { addSource: (s: unknown) => string }) => {
    ctx.addSource({ kind: "sql", label: "arr", query: "select 1", rowCount: 1 });
    return { args: {}, result: { ok: true, data: [{ arr: 480 }], rowCount: 1 }, ms: 3 };
  });
});

describe("cleanInput", () => {
  it("trims, dedupes and validates", () => {
    expect(cleanInput({ question: " q ", options: [" a ", "a", "b", ""] })).toEqual({ question: "q", options: ["a", "b"] });
    for (const bad of [{ question: "" }, { question: "x".repeat(1001) }, { question: "q", options: ["only"] }, { question: "q", options: Array(7).fill(0).map((_, i) => `o${i}`) }, { question: "q", options: [1 as never, 2 as never] }])
      expect(() => cleanInput(bad as never)).toThrow(DecisionError);
  });
});

describe("runDecision", () => {
  it("gathers evidence, scores in code and recommends the computed winner", async () => {
    create.mockImplementation(async (req) => {
      if (isRec(req)) return reply(rec);
      return req.tools && !req.messages.some((m: { role: string }) => m.role === "tool") ? toolCall("run_sql", '{"sql":"select 1"}') : reply(draft);
    });
    const r = await runDecision({ question: "Offer a discount?" });
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(r.recommendation.title).toBe("Value reset"); // 0.75*5+0.25*4 = 4.75 vs 2.25
    expect(r.options.map((o) => o.total).sort()).toEqual([2.25, 4.75]);
    expect(r.recommendation.confidence.level).toMatch(/High|Medium|Low/);
    expect(r.sources.map((s) => [s.id, s.cited])).toEqual([["S1", true]]);
    expect(r.recommendation.rationale).toBe("Value reset wins [S1]"); // unknown [S404] stripped
    expect(r.activity[0]).toMatch(/^run_sql\(.*\) → 1 rows \[S1\]/);
    expect(r.nextSteps[0].impact).toBe("High");
  });

  it("refuses tools outside the allow-list without executing them", async () => {
    let n = 0;
    create.mockImplementation(async (req) => (isRec(req) ? reply(rec) : n++ === 0 ? toolCall("drop_everything") : reply(draft)));
    const r = await runDecision({ question: "q" });
    expect(executeTool).not.toHaveBeenCalled();
    expect(r.activity[0]).toMatch(/refused/);
    expect(r.sources).toEqual([]);
    expect(r.recommendation.confidence.level).toBe("Low"); // no evidence
  });

  it("feeds a malformed draft back and accepts the corrected one", async () => {
    let n = 0;
    create.mockImplementation(async (req) => (isRec(req) ? reply(rec) : n++ === 0 ? reply("not json") : reply(draft)));
    const r = await runDecision({ question: "q" });
    expect(create.mock.calls[1][0].messages.at(-1).content).toMatch(/rejected/);
    expect(r.options).toHaveLength(2);
  });

  it("fails with agent_failed when the model never returns a usable draft", async () => {
    create.mockImplementation(async () => reply("nope"));
    await expect(runDecision({ question: "q" })).rejects.toMatchObject({ code: "agent_failed" });
    expect(create).toHaveBeenCalledTimes(MAX_STEPS);
    expect(create.mock.calls.at(-1)![0].tools).toBeUndefined(); // last step forces an answer
  });

  it("requires the requested options to be compared", async () => {
    create.mockImplementation(async (req) => (isRec(req) ? reply(rec) : reply(draft)));
    await expect(runDecision({ question: "q", options: ["Discount", "Something else"] })).rejects.toMatchObject({ code: "agent_failed" });
  });

  it("rejects a recommendation without next steps after one retry", async () => {
    create.mockImplementation(async (req) => (isRec(req) ? reply({ rationale: "r", next_steps: [] }) : reply(draft)));
    await expect(runDecision({ question: "q" })).rejects.toMatchObject({ code: "agent_failed" });
  });

  it("reports cancellation as aborted", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(runDecision({ question: "q" }, { signal: ctrl.signal })).rejects.toMatchObject({ code: "aborted" });
    expect(create).not.toHaveBeenCalled();
  });
});
