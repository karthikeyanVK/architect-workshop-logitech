import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "../agent/types";

vi.mock("../config", () => ({ loadConfig: () => ({ logLevel: "error", openai: { chatDeployment: "dep" } }) }));
vi.mock("../openai", () => ({ getOpenAI: () => ({ chat: { completions: { create: vi.fn() } } }) }));
vi.mock("../tools", () => ({
  TOOLS: [
    "list_tables", "describe_schema", "run_sql", "lookup_customer", "lookup_deal",
    "revenue_analysis", "pipeline_report", "search_knowledge_base",
  ].map((name) => ({ name })),
  openAiTools: () => [],
  executeTool: vi.fn(),
}));
vi.mock("../agent/run", () => ({ runAgent: vi.fn() }));

import { chatEvents, type ChatDeps } from "./chat";
import { routeMessage } from "./router";
import { loadPlaybook, PlaybookError, type PlaybookResult } from "./run";

const EXAMPLE = "Run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing.";
const INPUT = { company_name: "Contoso", website: "contoso.com", industry: "manufacturing" };
const user = (content: string) => ({ role: "user" as const, content });
const ev = (e: unknown) => e as AgentEvent;

const result: PlaybookResult = {
  agents: ["company_research", "sales_intelligence", "opportunity_analysis", "solution_mapping", "sales_strategy"].map((id, i) => ({
    id, wave: Math.min(i, 3) === 1 ? 0 : i < 2 ? 0 : i - 1, ok: true, ms: 1, toolCalls: 0, output: {},
  })),
  report: "## Report [S1]",
  sources: [{ kind: "sql", id: "S1", label: "l", query: "q", rowCount: 1 } as never],
};

const emitAll = (emit: (e: AgentEvent) => void) => {
  emit(ev({ type: "playbook_start", playbook: "enterprise_sales_assessment", title: "t", input: INPUT, waves: [] }));
  const plan: [string, number][] = [["company_research", 0], ["sales_intelligence", 0], ["opportunity_analysis", 1], ["solution_mapping", 2], ["sales_strategy", 3]];
  for (const [agent, wave] of plan) {
    emit(ev({ type: "agent_start", agent, wave }));
    emit(ev({ type: "agent_end", agent, wave, ok: true, ms: 1, toolCalls: 0 }));
  }
};

const run = vi.fn();
const agent = vi.fn();
const deps = (over: Partial<ChatDeps> = {}): ChatDeps => ({
  route: (t) => routeMessage(t, async () => ({})),
  load: loadPlaybook,
  run: run as never,
  agent: agent as never,
  ...over,
});
const collect = async (gen: AsyncGenerator<AgentEvent>) => {
  const out: AgentEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
};

beforeEach(() => {
  run.mockReset();
  agent.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("chatEvents", () => {
  it("runs the playbook for the example and streams events in order", async () => {
    run.mockImplementation(async (_pb, _in, opts) => { emitAll(opts.emit); return result; });
    const events = await collect(chatEvents([user(EXAMPLE)], undefined, deps()));

    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0].id).toBe("enterprise_sales_assessment");
    expect(run.mock.calls[0][1]).toEqual(INPUT);
    expect(agent).not.toHaveBeenCalled();

    const types = events.map((e) => e.type);
    expect(types).toEqual([
      "playbook_start",
      ...Array(5).fill(["agent_start", "agent_end"]).flat(),
      "text", "citations", "done",
    ]);
    expect(events.find((e) => e.type === "text")).toEqual({ type: "text", delta: "## Report [S1]" });
    expect(events.find((e) => e.type === "citations")).toMatchObject({ items: [{ id: "S1", cited: true }] });
    expect(events.at(-1)).toEqual({ type: "done", route: "PLAYBOOK", steps: 5 });
  });

  it("marks uncited sources cited:false and parses grouped cites", async () => {
    const src = (id: string) => ({ kind: "sql", id, label: "l", query: "q", rowCount: 1 }) as never;
    run.mockResolvedValue({ ...result, report: "x [S1, S3]", sources: [src("S1"), src("S2"), src("S3")] });
    const events = await collect(chatEvents([user(EXAMPLE)], undefined, deps()));
    const cit = events.find((e) => e.type === "citations") as { items: { id: string; cited: boolean }[] };
    expect(cit.items.map((i) => [i.id, i.cited])).toEqual([["S1", true], ["S2", false], ["S3", true]]);
  });

  it("non-playbook message goes to agent untouched", async () => {
    const own: AgentEvent[] = [{ type: "text", delta: "hi" }, { type: "done", route: "DIRECT", steps: 0 }];
    agent.mockImplementation(async function* () { yield* own; });
    const ctl = new AbortController();
    const msgs = [user("Show the top 5 open deals")];
    const events = await collect(chatEvents(msgs, ctl.signal, deps()));
    expect(events).toEqual(own);
    expect(agent).toHaveBeenCalledWith(msgs, ctl.signal);
    expect(run).not.toHaveBeenCalled();
  });

  it("routes only the last message", async () => {
    agent.mockImplementation(async function* () {});
    await collect(chatEvents([user(EXAMPLE), { role: "assistant", content: "ok" }, user("Show the top 5 open deals")], undefined, deps()));
    expect(agent).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("incomplete route asks for missing fields", async () => {
    const events = await collect(chatEvents([user("sales assessment")], undefined, deps()));
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ type: "text" });
    const delta = (events[0] as { delta: string }).delta;
    for (const f of ["company_name", "website", "industry"]) expect(delta).toContain(f);
    expect(events[1]).toEqual({ type: "done", route: "DIRECT", steps: 0 });
    expect(run).not.toHaveBeenCalled();
    expect(agent).not.toHaveBeenCalled();
  });

  it("route throwing falls back to agent", async () => {
    agent.mockImplementation(async function* () { yield ev({ type: "done", route: "DIRECT", steps: 0 }); });
    const events = await collect(chatEvents([user(EXAMPLE)], undefined, deps({ route: async () => { throw new Error("boom"); } })));
    expect(agent).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
  });

  it("PlaybookError message is surfaced", async () => {
    run.mockRejectedValue(new PlaybookError('Agent "x" failed: boom', "x"));
    const events = await collect(chatEvents([user(EXAMPLE)], undefined, deps()));
    expect(events.at(-1)).toEqual({ type: "error", message: 'Agent "x" failed: boom' });
  });

  it("generic error message is not leaked", async () => {
    run.mockRejectedValue(new Error("secret"));
    const events = await collect(chatEvents([user(EXAMPLE)], undefined, deps()));
    const last = events.at(-1) as { type: string; message: string };
    expect(last.type).toBe("error");
    expect(last.message).not.toContain("secret");
  });

  it("maps upstream status codes to friendly messages", async () => {
    run.mockRejectedValue(Object.assign(new Error("x"), { status: 429 }));
    const events = await collect(chatEvents([user(EXAMPLE)], undefined, deps()));
    expect((events.at(-1) as { message: string }).message).toMatch(/rate limiting/);
  });

  it("abort -> no error event", async () => {
    const ctl = new AbortController();
    run.mockImplementation(async () => { ctl.abort(); throw new DOMException("cancelled", "AbortError"); });
    const events = await collect(chatEvents([user(EXAMPLE)], ctl.signal, deps()));
    expect(events.some((e) => e.type === "error")).toBe(false);
  });

  it("streams incrementally, before run resolves", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    run.mockImplementation(async (_pb, _in, opts) => {
      opts.emit(ev({ type: "agent_start", agent: "company_research", wave: 0 }));
      await gate;
      return result;
    });
    const gen = chatEvents([user(EXAMPLE)], undefined, deps());
    const first = await gen.next();
    expect(first.value).toMatchObject({ type: "agent_start", agent: "company_research" });
    release();
    const rest: AgentEvent[] = [];
    for await (const e of gen) rest.push(e);
    expect(rest.at(-1)).toMatchObject({ type: "done", route: "PLAYBOOK" });
  });
});
