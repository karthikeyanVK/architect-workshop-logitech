import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "../agent/types";
import { computeWaves, parsePlaybook, runPlaybook } from "./run";

// ── hoisted mocks ─────────────────────────────────────────────────────────────

const { mockCreate, mockExecuteTool } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockExecuteTool: vi.fn(),
}));

vi.mock("../config", () => ({
  loadConfig: () => ({
    logLevel: "warn",
    openai: {
      chatDeployment: "gpt-4o",
      endpoint: "http://localhost",
      apiKey: "test-key",
      apiVersion: "2024-02-01",
      embeddingDeployment: "emb",
      dimensions: 1536,
    },
    cosmos: { endpoint: "", key: "", database: "", container: "" },
    kbBlobContainer: "",
    sql: { connectionString: "", allowedTables: [], maxRows: 200, timeoutMs: 15000 },
    agent: { maxSteps: 6, historyMessages: 20 },
    rerank: {
      endpoint: "", key: "", model: "", apiVersion: "", path: "",
      enabled: false, candidates: 20, topN: 5, timeoutMs: 10000,
    },
  }),
}));

vi.mock("../tools/index", () => ({
  TOOLS: [
    { name: "list_tables", description: "List tables", parameters: {}, kind: "sql", run: vi.fn() },
    { name: "describe_schema", description: "Describe schema", parameters: {}, kind: "sql", run: vi.fn() },
    { name: "run_sql", description: "Run SQL", parameters: {}, kind: "sql", run: vi.fn() },
    { name: "lookup_customer", description: "Lookup customer", parameters: {}, kind: "sql", run: vi.fn() },
    { name: "lookup_deal", description: "Lookup deal", parameters: {}, kind: "sql", run: vi.fn() },
    { name: "revenue_analysis", description: "Revenue analysis", parameters: {}, kind: "sql", run: vi.fn() },
    { name: "pipeline_report", description: "Pipeline report", parameters: {}, kind: "sql", run: vi.fn() },
    { name: "search_knowledge_base", description: "Search KB", parameters: {}, kind: "rag", run: vi.fn() },
  ],
  executeTool: mockExecuteTool,
  openAiTools: () => [],
  toolKind: () => undefined,
}));

vi.mock("../openai", () => ({
  getOpenAI: () => ({ chat: { completions: { create: mockCreate } } }),
}));

// ── helpers ───────────────────────────────────────────────────────────────────

const REAL_MD = fs.readFileSync(
  path.join(process.cwd(), "src/lib/playbook/enterprise_sales_assessment.md"),
  "utf-8",
);

function nonStreamResponse(content: string | null, toolCalls: object[] = []) {
  return Promise.resolve({ choices: [{ message: { content, tool_calls: toolCalls } }] });
}

function streamResponse(text: string) {
  const chars = text.split("").map((c) => ({ choices: [{ delta: { content: c } }] }));
  let i = 0;
  return Promise.resolve({
    [Symbol.asyncIterator]() {
      return {
        next(): Promise<{ value: (typeof chars)[0] | undefined; done: boolean }> {
          if (i < chars.length) return Promise.resolve({ value: chars[i++], done: false });
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  });
}

const INPUT = { company_name: "Contoso", website: "contoso.com", industry: "manufacturing" };

const AGENT_RESP: Record<string, string> = {
  company_research: JSON.stringify({
    company_profile: "Test Corp",
    industry: "Manufacturing",
    business_model: "B2B",
    key_challenges: "scaling",
  }),
  sales_intelligence: JSON.stringify({
    existing_customers: [],
    sales_history: [],
    existing_opportunities: [],
  }),
  opportunity_analysis: JSON.stringify({ opportunity_areas: ["growth"], opportunity_score: 8 }),
  solution_mapping: JSON.stringify({
    recommended_products: ["Enterprise"],
    solution_fit: "High",
    supporting_evidence: ["doc1"],
  }),
  sales_strategy: JSON.stringify({
    engagement_strategy: "Direct",
    next_actions: ["call"],
    sales_assessment: "Promising",
  }),
};

function defaultCreate(params: { messages: { role: string; content: string }[]; stream?: boolean }) {
  if (params.stream) return streamResponse("# Report\n\nSynthesized report.");
  const sys = params.messages.find((m) => m.role === "system")?.content ?? "";
  for (const [name, resp] of Object.entries(AGENT_RESP)) {
    if (sys.includes(`Your name: ${name}`)) return nonStreamResponse(resp);
  }
  return nonStreamResponse("{}");
}

async function collectAll(pb: ReturnType<typeof parsePlaybook>, signal?: AbortSignal) {
  const evts: AgentEvent[] = [];
  for await (const ev of runPlaybook(pb, INPUT, signal)) evts.push(ev);
  return evts;
}

// ── parsePlaybook ─────────────────────────────────────────────────────────────

describe("parsePlaybook", () => {
  it("parses the real enterprise_sales_assessment.md correctly", () => {
    const pb = parsePlaybook(REAL_MD);

    expect(pb.name).toBe("Enterprise Sales Opportunity Assessment");
    expect(pb.version).toBe("1.0");
    expect(pb.input).toEqual(["company_name", "website", "industry"]);

    const names = pb.agents.map((a) => a.name);
    expect(names).toEqual([
      "company_research",
      "sales_intelligence",
      "opportunity_analysis",
      "solution_mapping",
      "sales_strategy",
    ]);

    const cr = pb.agents.find((a) => a.name === "company_research")!;
    expect(cr.tools).toEqual(["search_knowledge_base"]);
    expect(cr.dependsOn).toEqual([]);
    expect(cr.output).toContain("company_profile");

    const si = pb.agents.find((a) => a.name === "sales_intelligence")!;
    expect(si.tools).toEqual(["lookup_customer", "lookup_deal", "pipeline_report"]);
    expect(si.dependsOn).toEqual([]);
    expect(si.output).toContain("existing_customers");

    const oa = pb.agents.find((a) => a.name === "opportunity_analysis")!;
    expect(oa.tools).toEqual([]);
    expect(oa.dependsOn).toEqual(["company_research", "sales_intelligence"]);
    expect(oa.output).toEqual(["opportunity_areas", "opportunity_score"]);

    const sm = pb.agents.find((a) => a.name === "solution_mapping")!;
    expect(sm.tools).toEqual(["search_knowledge_base"]);
    expect(sm.dependsOn).toEqual(["opportunity_analysis"]);

    const ss = pb.agents.find((a) => a.name === "sales_strategy")!;
    expect(ss.tools).toEqual([]);
    expect(ss.dependsOn).toEqual(["solution_mapping"]);
    expect(ss.output).toContain("engagement_strategy");

    expect(pb.finalOutput.format).toBe("structured_report");
    expect(pb.finalOutput.sections).toContain("company_profile");
  });

  it("throws on unknown tool", () => {
    const md = "# T\ninput: x\n\n## agent_a\nobjective: do\ntools: ghost_tool\noutput: r\n";
    expect(() => parsePlaybook(md)).toThrow(/Unknown tool/);
  });

  it("throws on cycle", () => {
    const md =
      "# T\ninput: x\n\n## a\nobjective: do a\ndepends_on: b\noutput: r\n\n## b\nobjective: do b\ndepends_on: a\noutput: r\n";
    expect(() => parsePlaybook(md)).toThrow(/Cycle/);
  });

  it("throws on duplicate agent names", () => {
    const md =
      "# T\ninput: x\n\n## agent_a\nobjective: first\noutput: r\n\n## agent_a\nobjective: second\noutput: r\n";
    expect(() => parsePlaybook(md)).toThrow(/Duplicate/);
  });

  it("throws when depends_on references an unknown agent", () => {
    const md = "# T\ninput: x\n\n## a\nobjective: do\ndepends_on: nonexistent\noutput: r\n";
    expect(() => parsePlaybook(md)).toThrow(/unknown agent/);
  });
});

// ── computeWaves ──────────────────────────────────────────────────────────────

describe("computeWaves", () => {
  it("produces correct wave order for the real playbook", () => {
    const pb = parsePlaybook(REAL_MD);
    expect(computeWaves(pb.agents)).toEqual([
      ["company_research", "sales_intelligence"],
      ["opportunity_analysis"],
      ["solution_mapping"],
      ["sales_strategy"],
    ]);
  });

  it("throws on a dependency cycle", () => {
    const agents = [
      { name: "a", objective: "", tools: [], dependsOn: ["b"], output: [] },
      { name: "b", objective: "", tools: [], dependsOn: ["a"], output: [] },
    ];
    expect(() => computeWaves(agents)).toThrow(/Cycle/);
  });
});

// ── runPlaybook ───────────────────────────────────────────────────────────────

describe("runPlaybook", () => {
  beforeEach(() => {
    mockCreate.mockReset();
    mockExecuteTool.mockReset();
    mockCreate.mockImplementation(defaultCreate);
    mockExecuteTool.mockResolvedValue({ result: { ok: true, data: { rows: [] } }, ms: 5 });
  });

  it("emits playbook_start with metadata and correct waves", async () => {
    const pb = parsePlaybook(REAL_MD);
    const evts = await collectAll(pb);

    const start = evts.find((e) => e.type === "playbook_start") as Extract<
      AgentEvent,
      { type: "playbook_start" }
    >;
    expect(start).toBeDefined();
    expect(start.playbook).toBe("Enterprise Sales Opportunity Assessment");
    expect(start.agents).toEqual([
      "company_research", "sales_intelligence", "opportunity_analysis", "solution_mapping", "sales_strategy",
    ]);
    expect(start.waves).toEqual([
      ["company_research", "sales_intelligence"],
      ["opportunity_analysis"],
      ["solution_mapping"],
      ["sales_strategy"],
    ]);
  });

  it("upstream outputs reach dependents — opportunity_analysis sees wave-0 results", async () => {
    const captured: string[] = [];
    mockCreate.mockImplementation((params: Parameters<typeof defaultCreate>[0]) => {
      if (!params.stream) {
        const sys = params.messages.find((m) => m.role === "system")?.content ?? "";
        captured.push(sys);
      }
      return defaultCreate(params);
    });

    const pb = parsePlaybook(REAL_MD);
    const evts = await collectAll(pb);

    const oaSys = captured.find((s) => s.includes("Your name: opportunity_analysis"));
    expect(oaSys).toBeDefined();
    expect(oaSys).toContain("company_research");
    expect(oaSys).toContain("Test Corp");
    expect(oaSys).toContain("sales_intelligence");

    const oaEnd = evts.find(
      (e) => e.type === "agent_end" && (e as Extract<AgentEvent, { type: "agent_end" }>).agent === "opportunity_analysis",
    ) as Extract<AgentEvent, { type: "agent_end" }>;
    expect(oaEnd?.outputs).toMatchObject({ opportunity_areas: ["growth"], opportunity_score: 8 });
  });

  it("tool allowlist enforced at execution time — blocked tool is never executed", async () => {
    let crCalls = 0;
    mockCreate.mockImplementation((params: Parameters<typeof defaultCreate>[0]) => {
      if (params.stream) return streamResponse("# Report");
      const sys = params.messages.find((m) => m.role === "system")?.content ?? "";
      if (sys.includes("Your name: company_research")) {
        crCalls++;
        // On first call, request run_sql — not in company_research's allowlist
        if (crCalls === 1) {
          return nonStreamResponse(null, [
            { id: "tc-blocked", type: "function", function: { name: "run_sql", arguments: '{"query":"SELECT 1"}' } },
          ]);
        }
        return nonStreamResponse(AGENT_RESP.company_research);
      }
      return defaultCreate(params);
    });

    const pb = parsePlaybook(REAL_MD);
    await collectAll(pb);

    const blockedCalls = mockExecuteTool.mock.calls.filter(([name]: string[]) => name === "run_sql");
    expect(blockedCalls).toHaveLength(0);
  });

  it("both wave-0 agents start before either finishes (concurrent execution)", async () => {
    const pb = parsePlaybook(REAL_MD);
    const evts = await collectAll(pb);

    const startAgents = evts
      .filter((e) => e.type === "agent_start")
      .map((e) => (e as Extract<AgentEvent, { type: "agent_start" }>).agent);
    expect(startAgents).toContain("company_research");
    expect(startAgents).toContain("sales_intelligence");

    const firstEndIdx = evts.findIndex((e) => e.type === "agent_end");
    const crStartIdx = evts.findIndex(
      (e) => e.type === "agent_start" && (e as any).agent === "company_research",
    );
    const siStartIdx = evts.findIndex(
      (e) => e.type === "agent_start" && (e as any).agent === "sales_intelligence",
    );

    expect(firstEndIdx).toBeGreaterThan(0);
    expect(crStartIdx).toBeLessThan(firstEndIdx);
    expect(siStartIdx).toBeLessThan(firstEndIdx);
  });

  it("cancels cleanly when signal is pre-aborted — waves do not run, no error event", async () => {
    const ctrl = new AbortController();
    ctrl.abort();

    const pb = parsePlaybook(REAL_MD);
    const evts: AgentEvent[] = [];
    for await (const ev of runPlaybook(pb, INPUT, ctrl.signal)) evts.push(ev);

    expect(evts.some((e) => e.type === "playbook_start")).toBe(true);
    expect(evts.some((e) => e.type === "agent_start")).toBe(false);
    expect(evts.some((e) => e.type === "error")).toBe(false);
  });

  it("enforces four-step limit — agent_end is emitted after exactly 4 LLM calls", async () => {
    const crCalls = { count: 0 };
    mockCreate.mockImplementation((params: Parameters<typeof defaultCreate>[0]) => {
      if (params.stream) return streamResponse("# Report");
      const sys = params.messages.find((m) => m.role === "system")?.content ?? "";
      if (sys.includes("Your name: company_research")) {
        crCalls.count++;
        // Always return a tool call — step limit must override
        return nonStreamResponse(null, [
          {
            id: `tc-${crCalls.count}`,
            type: "function",
            function: { name: "search_knowledge_base", arguments: '{"query":"test"}' },
          },
        ]);
      }
      return defaultCreate(params);
    });

    const pb = parsePlaybook(REAL_MD);
    const evts = await collectAll(pb);

    expect(crCalls.count).toBe(4);

    const crEnd = evts.find(
      (e) => e.type === "agent_end" && (e as Extract<AgentEvent, { type: "agent_end" }>).agent === "company_research",
    );
    expect(crEnd).toBeDefined();
  });

  it("handles LLM error — emits error event and closes generator cleanly", async () => {
    mockCreate.mockImplementation((params: Parameters<typeof defaultCreate>[0]) => {
      if (params.stream) return streamResponse("# Report");
      const sys = params.messages.find((m) => m.role === "system")?.content ?? "";
      if (sys.includes("Your name: sales_intelligence")) {
        return Promise.reject(new Error("OpenAI service unavailable"));
      }
      return defaultCreate(params);
    });

    const pb = parsePlaybook(REAL_MD);
    const evts = await collectAll(pb);

    const errEvt = evts.find((e) => e.type === "error") as
      | Extract<AgentEvent, { type: "error" }>
      | undefined;
    expect(errEvt).toBeDefined();
    expect(errEvt?.message).toContain("OpenAI service unavailable");
    expect(evts.some((e) => e.type === "done")).toBe(false);
  });

  it("completes with done event on a successful run", async () => {
    const pb = parsePlaybook(REAL_MD);
    const evts = await collectAll(pb);

    const done = evts.find((e) => e.type === "done") as
      | Extract<AgentEvent, { type: "done" }>
      | undefined;
    expect(done).toBeDefined();
    expect(done?.route).toBe("DIRECT");

    // All 5 agents produced agent_end
    const ends = evts.filter((e) => e.type === "agent_end").map(
      (e) => (e as Extract<AgentEvent, { type: "agent_end" }>).agent,
    );
    expect(ends).toContain("company_research");
    expect(ends).toContain("sales_intelligence");
    expect(ends).toContain("opportunity_analysis");
    expect(ends).toContain("solution_mapping");
    expect(ends).toContain("sales_strategy");
  });
});
