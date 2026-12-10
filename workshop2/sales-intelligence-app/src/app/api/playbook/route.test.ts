import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/config", () => ({ missingConfig: vi.fn(() => [] as string[]) }));
vi.mock("@/lib/tools", () => ({
  TOOLS: [
    "list_tables", "describe_schema", "run_sql", "lookup_customer",
    "lookup_deal", "revenue_analysis", "pipeline_report", "search_knowledge_base",
  ].map((name) => ({ name })),
  openAiTools: () => [],
  executeTool: vi.fn(),
}));
vi.mock("@/lib/openai", () => ({ getOpenAI: vi.fn() }));
vi.mock("@/lib/playbook/run", async () => {
  const actual = await vi.importActual<typeof import("@/lib/playbook/run")>("@/lib/playbook/run");
  return { ...actual, runPlaybook: vi.fn() };
});

import { missingConfig } from "@/lib/config";
import { runPlaybook } from "@/lib/playbook/run";
import { POST, runtime } from "./route";

const valid = { company_name: "Acme", website: "https://acme.com", industry: "Retail" };
const URL = "http://x/api/playbook";
const post = (body: unknown, signal?: AbortSignal) =>
  POST(new Request(URL, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), signal }));

beforeEach(() => {
  vi.mocked(missingConfig).mockReturnValue([]);
  vi.mocked(runPlaybook).mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/playbook", () => {
  it("exports nodejs runtime", () => expect(runtime).toBe("nodejs"));

  describe("400", () => {
    for (const field of Object.keys(valid)) {
      it(`missing ${field}`, async () => {
        const { [field as keyof typeof valid]: _omit, ...rest } = valid;
        expect((await post(rest)).status).toBe(400);
        expect(runPlaybook).not.toHaveBeenCalled();
      });
      it(`blank ${field}`, async () => {
        expect((await post({ ...valid, [field]: "   " })).status).toBe(400);
        expect(runPlaybook).not.toHaveBeenCalled();
      });
      it(`non-string ${field}`, async () => {
        expect((await post({ ...valid, [field]: 42 })).status).toBe(400);
        expect(runPlaybook).not.toHaveBeenCalled();
      });
      it(`too long ${field}`, async () => {
        expect((await post({ ...valid, [field]: "a".repeat(201) })).status).toBe(400);
        expect(runPlaybook).not.toHaveBeenCalled();
      });
    }

    it("invalid JSON", async () => {
      const res = await post("{not json");
      expect(res.status).toBe(400);
      expect(runPlaybook).not.toHaveBeenCalled();
    });
  });

  it("503 with missing config names", async () => {
    vi.mocked(missingConfig).mockReturnValue(["AZURE_OPENAI_KEY"]);
    const res = await post(valid);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Missing configuration", missing: ["AZURE_OPENAI_KEY"] });
    expect(runPlaybook).not.toHaveBeenCalled();
  });

  it("200 returns only {agents, report} and passes trimmed input + signal", async () => {
    const agents = [{ id: "company_research", wave: 0, ok: true, ms: 1, toolCalls: 0, output: {} }];
    vi.mocked(runPlaybook).mockResolvedValue({ agents, report: "# R", sources: [] });
    const res = await post({ company_name: "  Acme ", website: " https://acme.com ", industry: " Retail ", extra: "x" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ agents, report: "# R" });
    const [, input, opts] = vi.mocked(runPlaybook).mock.calls[0];
    expect(input).toEqual(valid);
    expect(opts).toHaveProperty("signal");
    expect(opts?.signal).toBeInstanceOf(AbortSignal);
  });

  it("500 generic error, no leak", async () => {
    vi.mocked(runPlaybook).mockRejectedValue(new Error("secret-detail"));
    const res = await post(valid);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("secret-detail");
    expect(JSON.parse(text)).toHaveProperty("error");
    expect(console.error).toHaveBeenCalled();
  });

  it("499 empty body when request already aborted", async () => {
    vi.mocked(runPlaybook).mockRejectedValue(new Error("aborted"));
    const ctrl = new AbortController();
    ctrl.abort();
    const res = await post(valid, ctrl.signal);
    expect(res.status).toBe(499);
    expect(await res.text()).toBe("");
  });
});
