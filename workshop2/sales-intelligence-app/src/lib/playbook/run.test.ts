import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "../agent/types";

const { create, executeTool } = vi.hoisted(() => ({ create: vi.fn(), executeTool: vi.fn() }));
vi.mock("../config", () => ({ loadConfig: () => ({ logLevel: "error", openai: { chatDeployment: "dep" } }) }));
vi.mock("../openai", () => ({ getOpenAI: () => ({ chat: { completions: { create } } }) }));
vi.mock("../tools", () => {
  const TOOLS = [
    "list_tables", "describe_schema", "run_sql", "lookup_customer", "lookup_deal",
    "revenue_analysis", "pipeline_report", "search_knowledge_base",
  ].map((name) => ({ name }));
  return {
    TOOLS,
    openAiTools: () => TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: "", parameters: {} } })),
    executeTool,
  };
});

import { loadPlaybook, parsePlaybook, PlaybookError, runPlaybook, validateInput } from "./run";

const AGENTS = ["company_research", "sales_intelligence", "opportunity_analysis", "solution_mapping", "sales_strategy"];
const input = { company_name: "Acme", website: "acme.com", industry: "retail" };

const reply = (content: string | null, tool_calls?: unknown[]) => ({ choices: [{ message: { content, tool_calls } }] });
const toolCall = (name: string, id = "c1") => reply(null, [{ id, type: "function", function: { name, arguments: "{}" } }]);

type Req = { messages: { role: string; content: string }[]; tools?: { function: { name: string } }[]; tool_choice?: string };
type Handler = (n: number, req: Req) => unknown | Promise<unknown>;

let handlers: Record<string, Handler> = {};
let calls: Record<string, Req[]> = {};
const sysOf = (req: Req) => req.messages[0].content;
const keysOf = (sys: string) => /exactly these keys: (.+)\.$/m.exec(sys)![1].split(", ");
const defaultOut = (id: string, keys: string[]) => Object.fromEntries(keys.map((k) => [k, `${id}:${k}`]));

beforeEach(() => {
  handlers = {};
  calls = {};
  create.mockReset().mockImplementation(async (req: Req) => {
    const sys = sysOf(req);
    const id = sys.startsWith("Write the final") ? "__render" : /You are the "(\w+)" agent/.exec(sys)![1];
    (calls[id] ??= []).push(req);
    const h = handlers[id];
    if (h) return h(calls[id].length, req);
    return id === "__render" ? reply("REPORT") : reply(JSON.stringify(defaultOut(id, keysOf(sys))));
  });
  executeTool.mockReset().mockResolvedValue({ args: {}, result: { ok: true, data: [{ n: 1 }] }, ms: 1 });
});

const pb = () => loadPlaybook("enterprise_sales_assessment");
const md = (body: string) => `# T\ninput: a\n${body}\n## final_output\nsections: x\n`;
const agent = (id: string, extra = "") => `\n## ${id}\nobjective: o\noutput: out\n${extra}`;
const deferred = () => {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const collect = () => {
  const events: AgentEvent[] = [];
  return { events, emit: (e: AgentEvent) => events.push(e) };
};

describe("parsePlaybook", () => {
  it("parses the real playbook", () => {
    const p = pb();
    expect(p.agents.map((a) => a.id)).toEqual(AGENTS);
    expect(p.inputs).toEqual(["company_name", "website", "industry"]);
    expect(p.final.sections).toEqual(["company_profile", "opportunity_analysis", "recommended_solutions", "sales_strategy", "next_actions"]);
    const si = p.agents.find((a) => a.id === "sales_intelligence")!;
    expect(si.tools).toEqual(["lookup_customer", "lookup_deal", "pipeline_report"]);
    expect(si.output).toEqual(["existing_customers", "sales_history", "existing_opportunities"]);
    expect(p.agents.find((a) => a.id === "opportunity_analysis")!.dependsOn).toEqual(["company_research", "sales_intelligence"]);
  });

  it("computes waves", () => {
    expect(pb().waves).toEqual([["company_research", "sales_intelligence"], ["opportunity_analysis"], ["solution_mapping"], ["sales_strategy"]]);
  });

  it("throws on invalid playbooks", () => {
    expect(() => parsePlaybook(md(agent("a", "tools: nope\n")))).toThrow(/unknown tool/);
    expect(() => parsePlaybook(md(agent("a", "depends_on: ghost\n")))).toThrow(/unknown agent/);
    expect(() => parsePlaybook(md(agent("a", "depends_on: b\n") + agent("b", "depends_on: a\n")))).toThrow(/cycle/i);
    expect(() => parsePlaybook(md(agent("a", "depends_on: a\n")))).toThrow(/itself/);
    expect(() => parsePlaybook(md(agent("a") + agent("a")))).toThrow(/Duplicate/);
    expect(() => parsePlaybook(`# T\ninput: a\n${agent("a")}`)).toThrow(/final_output/);
  });
});

describe("validateInput", () => {
  it("rejects missing, blank and too-long fields; trims and drops extras", () => {
    const p = pb();
    expect(validateInput(p, { website: "w", industry: "i" })).toBeNull();
    expect(validateInput(p, { ...input, website: "   " })).toBeNull();
    expect(validateInput(p, { ...input, industry: "x".repeat(201) })).toBeNull();
    expect(validateInput(p, { ...input, company_name: 5 })).toBeNull();
    expect(validateInput(p, { company_name: " Acme ", website: "w", industry: "i", extra: "x" })).toEqual({ company_name: "Acme", website: "w", industry: "i" });
    expect(validateInput(p, { ...input, industry: "x".repeat(200) })).not.toBeNull();
  });
});

describe("runPlaybook", () => {
  it("happy path returns agent runs, report and sources", async () => {
    const res = await runPlaybook(pb(), input);
    expect(res.agents.map((a) => a.id)).toEqual(AGENTS);
    expect(res.agents.every((a) => a.ok)).toBe(true);
    expect(res.report).toBe("REPORT");
    expect(res.sources).toEqual([]);
  });

  it("passes upstream outputs to dependents", async () => {
    await runPlaybook(pb(), input);
    const user = JSON.parse(calls.opportunity_analysis[0].messages[1].content);
    expect(user.input).toEqual(input);
    expect(user.upstream).toEqual({
      company_research: defaultOut("company_research", ["company_profile", "industry", "business_model", "key_challenges"]),
      sales_intelligence: defaultOut("sales_intelligence", ["existing_customers", "sales_history", "existing_opportunities"]),
    });
  });

  it("enforces the tool allowlist at execution time", async () => {
    handlers.company_research = (n) => (n === 1 ? toolCall("run_sql") : reply("{}"));
    handlers.sales_intelligence = (n) => (n === 1 ? toolCall("lookup_customer") : reply("{}"));
    await runPlaybook(pb(), input);

    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool.mock.calls[0][0]).toBe("lookup_customer");
    const toolMsg = calls.company_research[1].messages.find((m) => m.role === "tool")!;
    expect(toolMsg.content).toContain("not allowed");
    expect(calls.sales_intelligence[0].tools!.map((t) => t.function.name)).toEqual(["lookup_customer", "lookup_deal", "pipeline_report"]);
  });

  it("runs agents of one wave concurrently", async () => {
    const d1 = deferred();
    const d2 = deferred();
    handlers.company_research = () => d1.promise;
    handlers.sales_intelligence = () => d2.promise;
    const { events, emit } = collect();
    const p = runPlaybook(pb(), input, { emit });

    await vi.waitFor(() => {
      expect(calls.company_research).toHaveLength(1);
      expect(calls.sales_intelligence).toHaveLength(1);
    });
    expect(events.filter((e) => e.type === "agent_start").map((e) => (e as { agent: string }).agent)).toEqual(["company_research", "sales_intelligence"]);
    expect(events.some((e) => e.type === "agent_end")).toBe(false);

    d1.resolve(reply("{}"));
    d2.resolve(reply("{}"));
    await p;
  });

  it("fails after 4 steps and does not start downstream waves", async () => {
    handlers.company_research = () => toolCall("search_knowledge_base");
    const { events, emit } = collect();
    const err = await runPlaybook(pb(), input, { emit }).catch((e) => e);

    expect(err).toBeInstanceOf(PlaybookError);
    expect(err.message).toContain("4 steps");
    expect(calls.company_research).toHaveLength(4);
    expect(calls.company_research[3].tool_choice).toBe("none");
    expect(calls.opportunity_analysis).toBeUndefined();
    expect(calls.__render).toBeUndefined();
    expect(events).toContainEqual(expect.objectContaining({ type: "agent_end", agent: "company_research", ok: false }));
  });

  it("reports an execution error, still finishes the sibling, and skips the report", async () => {
    handlers.company_research = () => { throw new Error("boom"); };
    const { events, emit } = collect();
    const err = await runPlaybook(pb(), input, { emit }).catch((e) => e);

    expect(err).toBeInstanceOf(PlaybookError);
    expect(err.agent).toBe("company_research");
    expect(events).toContainEqual(expect.objectContaining({ type: "agent_end", agent: "company_research", ok: false, error: expect.stringContaining("boom") }));
    expect(events).toContainEqual(expect.objectContaining({ type: "agent_end", agent: "sales_intelligence", ok: true }));
    expect(calls.__render).toBeUndefined();
    expect(calls.opportunity_analysis).toBeUndefined();
  });

  it("emits events in order", async () => {
    const { events, emit } = collect();
    await runPlaybook(pb(), input, { emit });

    expect(events[0]).toMatchObject({ type: "playbook_start", waves: pb().waves });
    for (const id of AGENTS) {
      const s = events.findIndex((e) => e.type === "agent_start" && (e as { agent: string }).agent === id);
      const e = events.findIndex((x) => x.type === "agent_end" && (x as { agent: string }).agent === id);
      expect(s).toBeGreaterThan(0);
      expect(e).toBeGreaterThan(s);
    }
    const end = events.find((e) => e.type === "agent_end") as { toolCalls: number; preview: string };
    expect(end.toolCalls).toBe(0);
    expect(typeof end.preview).toBe("string");
  });

  it("cancels when aborted during a wave", async () => {
    const d = deferred();
    handlers.company_research = () => d.promise;
    const ac = new AbortController();
    const p = runPlaybook(pb(), input, { signal: ac.signal }).catch((e) => e);
    await vi.waitFor(() => expect(calls.company_research).toHaveLength(1));
    ac.abort();
    d.resolve(reply("{}"));

    const err = await p;
    expect(err.name).toBe("AbortError");
    expect(calls.opportunity_analysis).toBeUndefined();
    expect(calls.__render).toBeUndefined();
  });
});
