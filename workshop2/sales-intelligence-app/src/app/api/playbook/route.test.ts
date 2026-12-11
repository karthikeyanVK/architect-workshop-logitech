import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("@/lib/config", () => ({ missingConfig: vi.fn() }));
vi.mock("@/lib/playbook/run", () => ({
  loadPlaybook: vi.fn(),
  runPlaybook: vi.fn(),
}));

import { missingConfig } from "@/lib/config";
import { loadPlaybook, runPlaybook } from "@/lib/playbook/run";

const mockMissingConfig = missingConfig as ReturnType<typeof vi.fn>;
const mockLoadPlaybook = loadPlaybook as ReturnType<typeof vi.fn>;
const mockRunPlaybook = runPlaybook as ReturnType<typeof vi.fn>;

const VALID_BODY = { company_name: "Contoso", website: "contoso.com", industry: "manufacturing" };

function makeRequest(body: unknown, contentType = "application/json") {
  return new Request("http://localhost/api/playbook", {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const STUB_PLAYBOOK = { name: "Enterprise Sales Opportunity Assessment", agents: [], finalOutput: { sections: [] } };

beforeEach(() => {
  vi.clearAllMocks();
  mockMissingConfig.mockReturnValue([]);
  mockLoadPlaybook.mockReturnValue(STUB_PLAYBOOK);
});

// --- input validation ---

describe("input validation", () => {
  it("returns 400 for empty body {}", async () => {
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("company_name");
  });

  it("returns 400 when only company_name is provided", async () => {
    const res = await POST(makeRequest({ company_name: "X" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when industry is missing", async () => {
    const res = await POST(makeRequest({ company_name: "X", website: "x.com" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for non-JSON body", async () => {
    const req = new Request("http://localhost/api/playbook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json{{{",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Invalid JSON body");
  });

  it("returns 400 when a field is an empty string", async () => {
    const res = await POST(makeRequest({ company_name: "X", website: "", industry: "tech" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when a field exceeds max length", async () => {
    const res = await POST(makeRequest({ company_name: "X".repeat(501), website: "x.com", industry: "tech" }));
    expect(res.status).toBe(400);
  });
});

// --- happy path ---

describe("happy path", () => {
  it("returns 200 with agents and report", async () => {
    async function* gen() {
      yield { type: "agent_end", agent: "company_research", wave: 0, outputs: { company_profile: "Contoso" } };
      yield { type: "text", delta: "# Report" };
      yield { type: "done", route: "DIRECT", steps: 0 };
    }
    mockRunPlaybook.mockReturnValue(gen());

    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.agents).toHaveLength(1);
    expect(body.agents[0]).toMatchObject({ agent: "company_research", outputs: { company_profile: "Contoso" } });
    expect(body.report).toBe("# Report");
  });

  it("concatenates multiple text deltas into report", async () => {
    async function* gen() {
      yield { type: "text", delta: "Hello " };
      yield { type: "text", delta: "world" };
      yield { type: "done", route: "DIRECT", steps: 0 };
    }
    mockRunPlaybook.mockReturnValue(gen());

    const res = await POST(makeRequest(VALID_BODY));
    const body = await res.json();
    expect(body.report).toBe("Hello world");
  });

  it("passes trimmed params to runPlaybook", async () => {
    async function* gen() {
      yield { type: "done", route: "DIRECT", steps: 0 };
    }
    mockRunPlaybook.mockReturnValue(gen());

    await POST(makeRequest({ company_name: " Contoso ", website: " contoso.com ", industry: " manufacturing " }));
    expect(mockRunPlaybook).toHaveBeenCalledWith(
      STUB_PLAYBOOK,
      { company_name: "Contoso", website: "contoso.com", industry: "manufacturing" },
      expect.anything(),
    );
  });
});

// --- error cases ---

describe("error handling", () => {
  it("returns 503 when config is missing", async () => {
    mockMissingConfig.mockReturnValue(["API_KEY"]);
    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("Missing configuration");
    expect(body.missing).toContain("API_KEY");
  });

  it("returns 500 when loadPlaybook throws", async () => {
    mockLoadPlaybook.mockImplementation(() => { throw new Error("file not found"); });
    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("file not found");
  });

  it("returns 500 when runPlaybook emits an error event", async () => {
    async function* gen() {
      yield { type: "error", message: "execution failed" };
    }
    mockRunPlaybook.mockReturnValue(gen());

    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("execution failed");
  });

  it("returns 500 when runPlaybook throws", async () => {
    async function* gen() {
      throw new Error("unexpected crash");
      yield { type: "done", route: "DIRECT", steps: 0 }; // unreachable
    }
    mockRunPlaybook.mockReturnValue(gen());

    const res = await POST(makeRequest(VALID_BODY));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("unexpected crash");
  });
});
