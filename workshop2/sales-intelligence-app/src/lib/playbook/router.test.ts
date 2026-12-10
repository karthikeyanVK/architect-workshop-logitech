import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { extractWithRegex, routeMessage } from "./router";

const EXAMPLE = "Run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing.";
const extractor = vi.fn();

beforeEach(() => {
  extractor.mockReset().mockResolvedValue({});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("routeMessage", () => {
  it("routes the example via regex only", async () => {
    expect(await routeMessage(EXAMPLE, extractor)).toEqual({
      kind: "playbook",
      id: "enterprise_sales_assessment",
      input: { company_name: "Contoso", website: "contoso.com", industry: "manufacturing" },
    });
    expect(extractor).not.toHaveBeenCalled();
  });

  it("handles url websites and phrasing variants", async () => {
    const a = await routeMessage("enterprise sales assessment for Acme Corp (https://www.acme.io/about), industry: retail.", extractor);
    expect(a).toMatchObject({ kind: "playbook", input: { company_name: "Acme Corp", website: "acme.io", industry: "retail" } });
    const b = await routeMessage("sales opportunity assessment for Globex (globex.com), industry is logistics", extractor);
    expect(b).toMatchObject({ kind: "playbook", input: { company_name: "Globex", website: "globex.com", industry: "logistics" } });
    expect(extractor).not.toHaveBeenCalled();
  });

  it.each(["Show the top 5 open deals", "Do a risk assessment for Contoso", "Give me an assessment of our pipeline"])(
    "non-trigger %j -> none",
    async (t) => {
      expect(await routeMessage(t, extractor)).toEqual({ kind: "none" });
      expect(extractor).not.toHaveBeenCalled();
    },
  );

  it("asks the extractor only for missing fields and merges", async () => {
    extractor.mockResolvedValue({ industry: " retail " });
    const r = await routeMessage("sales assessment for Contoso (contoso.com)", extractor);
    expect(extractor).toHaveBeenCalledTimes(1);
    expect(extractor.mock.calls[0][1]).toEqual(["industry"]);
    expect(r).toMatchObject({ kind: "playbook", input: { company_name: "Contoso", website: "contoso.com", industry: "retail" } });
  });

  it("never lets the LLM override a regex-found field", async () => {
    extractor.mockResolvedValue({ industry: "retail", company_name: "Evil", website: "evil.com" });
    const r = await routeMessage("sales assessment for Contoso (contoso.com)", extractor);
    expect(r).toMatchObject({ kind: "playbook", input: { company_name: "Contoso", website: "contoso.com", industry: "retail" } });
    expect(extractor.mock.calls[0][1]).toEqual(["industry"]);
  });

  it.each([
    ["nulls", { industry: null }],
    ["blank", { industry: "   " }],
    ["too long", { industry: "x".repeat(201) }],
    ["non-string", { industry: 5 }],
  ])("extractor %s -> incomplete", async (_n, ret) => {
    extractor.mockResolvedValue(ret);
    expect(await routeMessage("sales assessment for Contoso (contoso.com)", extractor)).toEqual({
      kind: "incomplete", id: "enterprise_sales_assessment", missing: ["industry"],
    });
  });

  it("extractor throwing -> incomplete, not a throw", async () => {
    extractor.mockRejectedValue(new Error("llm down"));
    const r = await routeMessage("sales assessment for Contoso (contoso.com)", extractor);
    expect(r).toMatchObject({ kind: "incomplete", missing: ["industry"] });
    expect(console.warn).toHaveBeenCalled();
  });

  it("trigger with nothing extractable lists all inputs missing", async () => {
    const r = await routeMessage("sales assessment", extractor);
    expect(r).toMatchObject({ kind: "incomplete" });
    expect((r as { missing: string[] }).missing.sort()).toEqual(["company_name", "industry", "website"]);
  });
});

describe("extractWithRegex", () => {
  it("does not take a domain as the company name", () => {
    expect(extractWithRegex("assessment for contoso.com").company_name).toBeUndefined();
    expect(extractWithRegex("assessment for contoso.com").website).toBe("contoso.com");
  });
  it("no industry -> undefined", () => {
    expect(extractWithRegex("sales assessment for Contoso (contoso.com)").industry).toBeUndefined();
  });
  it("extracts all three", () => {
    expect(extractWithRegex(EXAMPLE)).toEqual({ company_name: "Contoso", website: "contoso.com", industry: "manufacturing" });
  });
  it("industry from 'in the X industry'", () => {
    expect(extractWithRegex("assessment for Contoso in the retail industry").industry).toBe("retail");
  });
});
