import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "./types";

const { create, executeTool } = vi.hoisted(() => ({ create: vi.fn(), executeTool: vi.fn() }));
vi.mock("../config", () => ({
  loadConfig: () => ({ logLevel: "error", agent: { historyMessages: 10, maxSteps: 3 }, openai: { chatDeployment: "dep" } }),
}));
vi.mock("../openai", () => ({ getOpenAI: () => ({ chat: { completions: { create } } }) }));
vi.mock("../tools", () => ({ openAiTools: () => [], executeTool, toolKind: () => "sql" }));

import { buildSystemPrompt } from "./prompt";
import { runAgent } from "./run";

const json = (o: unknown) => ({ choices: [{ message: { content: JSON.stringify(o) } }] });
async function* toolStream(name: string) {
  yield { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name, arguments: "{}" } }] } }] };
}
async function* noTools() {
  yield { choices: [{ delta: {} }] };
}

/** Scripted LLM: JSON replies (plan, reason) and execution streams are consumed in call order. */
const script = (...replies: (object | "tool" | "none")[]) => {
  const q = [...replies];
  create.mockImplementation(async (req: { stream?: boolean }) => {
    const r = q.shift();
    if (r === "tool") return toolStream("run_sql");
    if (r === "none") return noTools();
    if (r === undefined) throw new Error("unexpected LLM call");
    expect(req.stream).toBeFalsy();
    return json(r);
  });
};
const collect = async (q = "hi") => {
  const events: AgentEvent[] = [];
  for await (const e of runAgent([{ role: "user", content: q }])) events.push(e);
  return events;
};
const stages = (ev: AgentEvent[]) => ev.flatMap((e) => (e.type === "stage" ? [`${e.stage}:${e.status}:${e.iteration}`] : []));

beforeEach(() => {
  create.mockReset();
  executeTool.mockReset().mockResolvedValue({ args: {}, result: { ok: true, data: [{ n: 1 }], rowCount: 1 }, ms: 3 });
});

describe("runAgent (LangGraph plan -> execute -> reason)", () => {
  it("skips execution when the plan needs no data; sends the system prompt first", async () => {
    script({ tasks: [] }, { sufficient: true, gaps: "", answer: "Hello." });
    const ev = await collect();

    expect(stages(ev)).toEqual(["planning:start:0", "planning:end:0", "reasoning:start:0", "reasoning:end:0"]);
    expect(ev.filter((e) => e.type === "text")).toEqual([{ type: "text", delta: "Hello." }]);
    expect(ev.at(-1)).toMatchObject({ type: "done", route: "DIRECT" });
    const { messages, model } = create.mock.calls[0][0];
    expect(model).toBe("dep");
    expect(messages[0].content).toContain(buildSystemPrompt({} as never));
    expect(messages[1]).toEqual({ role: "user", content: "hi" });
  });

  it("executes tools, replans once on insufficient evidence, and shows the answer only at the end", async () => {
    script(
      { tasks: ["query revenue"] }, "tool", "none",
      { sufficient: false, gaps: "need churn data", answer: "" },
      { tasks: ["query churn"] }, "tool", "none",
      { sufficient: true, gaps: "", answer: "Churn is **5** [S1]." },
    );
    const ev = await collect("revenue and churn?");

    expect(stages(ev)).toEqual([
      "planning:start:0", "planning:end:0", "execution:start:0", "execution:end:0", "reasoning:start:0", "reasoning:end:0",
      "planning:start:1", "planning:end:1", "execution:start:1", "execution:end:1", "reasoning:start:1", "reasoning:end:1",
    ]);
    expect(ev.filter((e) => e.type === "stage" && e.status === "end" && e.replan)).toHaveLength(1);
    expect(ev.filter((e) => e.type === "tool_end")).toHaveLength(2);
    const textAt = ev.findIndex((e) => e.type === "text");
    expect(textAt).toBe(ev.map((e) => e.type).lastIndexOf("stage") + 1);
    expect(ev[textAt]).toEqual({ type: "text", delta: "Churn is **5** [S1]." });
    expect(ev.at(-1)).toMatchObject({ type: "done", route: "SQL" });
  });

  it("stops replanning after two replans and answers with what it has", async () => {
    const miss = { sufficient: false, gaps: "still missing", answer: "" };
    script(
      { tasks: ["a"] }, "none", miss,
      { tasks: ["b"] }, "none", miss,
      { tasks: ["c"] }, "none", { ...miss, answer: "Best effort." },
    );
    const ev = await collect();

    expect(ev.filter((e) => e.type === "stage" && e.stage === "planning" && e.status === "start")).toHaveLength(3);
    expect(ev.filter((e) => e.type === "text")).toEqual([{ type: "text", delta: "Best effort." }]);
    expect(ev.at(-1)).toMatchObject({ type: "done" });
  });
});
