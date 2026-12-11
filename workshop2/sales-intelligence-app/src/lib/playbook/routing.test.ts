import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent } from "../agent/types";
import { detectAndRunPlaybook, extractParamsLLM, extractParamsRegex } from "./routing";

vi.mock("../openai", () => ({ getOpenAI: vi.fn() }));
vi.mock("../config", () => ({ loadConfig: vi.fn(() => ({ openai: { chatDeployment: "gpt-4" } })) }));
vi.mock("./run", () => ({
  loadPlaybook: vi.fn(() => ({ name: "Test", agents: [], finalOutput: { sections: [] } })),
  runPlaybook: vi.fn(),
}));

import { getOpenAI } from "../openai";
import { runPlaybook } from "./run";

const mockGetOpenAI = vi.mocked(getOpenAI);
const mockRunPlaybook = vi.mocked(runPlaybook);

beforeEach(() => {
  vi.clearAllMocks();
});

// --- extractParamsRegex ---

describe("extractParamsRegex", () => {
  it("matches the canonical trigger example", () => {
    const result = extractParamsRegex(
      "Run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing",
    );
    expect(result).toEqual({
      company_name: "Contoso",
      website: "contoso.com",
      industry: "manufacturing",
    });
  });

  it("returns null for a normal question", () => {
    expect(extractParamsRegex("Show the top 5 open deals")).toBeNull();
  });

  it("returns null for a partial match", () => {
    expect(extractParamsRegex("assess the company")).toBeNull();
  });

  it("matches a multi-word company name", () => {
    const result = extractParamsRegex(
      "Run an enterprise sales assessment for Acme Corp (acme.com), industry: technology",
    );
    expect(result).not.toBeNull();
    expect(result?.company_name).toBe("Acme Corp");
    expect(result?.website).toBe("acme.com");
    expect(result?.industry).toBe("technology");
  });

  it("is case-insensitive", () => {
    const result = extractParamsRegex(
      "RUN AN ENTERPRISE SALES ASSESSMENT FOR BigCo (bigco.io), INDUSTRY: retail",
    );
    expect(result).not.toBeNull();
    expect(result?.company_name).toBe("BigCo");
  });
});

// --- extractParamsLLM ---

describe("extractParamsLLM", () => {
  it("returns params when LLM responds with valid JSON", async () => {
    mockGetOpenAI.mockReturnValue({
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [{ message: { content: '{"company_name":"Acme","website":"acme.io","industry":"retail"}' } }],
          }),
        },
      },
    } as never);

    const result = await extractParamsLLM("some message about Acme");
    expect(result).toEqual({ company_name: "Acme", website: "acme.io", industry: "retail" });
  });

  it("returns null when LLM says none:true", async () => {
    mockGetOpenAI.mockReturnValue({
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [{ message: { content: '{"none":true}' } }],
          }),
        },
      },
    } as never);

    const result = await extractParamsLLM("what is the weather today");
    expect(result).toBeNull();
  });

  it("returns null on JSON parse error without throwing", async () => {
    mockGetOpenAI.mockReturnValue({
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [{ message: { content: "not json at all" } }],
          }),
        },
      },
    } as never);

    const result = await extractParamsLLM("some message");
    expect(result).toBeNull();
  });

  it("returns null when LLM throws", async () => {
    mockGetOpenAI.mockReturnValue({
      chat: {
        completions: {
          create: vi.fn().mockRejectedValue(new Error("network error")),
        },
      },
    } as never);

    const result = await extractParamsLLM("some message");
    expect(result).toBeNull();
  });
});

// --- detectAndRunPlaybook ---

describe("detectAndRunPlaybook", () => {
  it("invokes runPlaybook for the canonical trigger and passes extracted params", async () => {
    mockRunPlaybook.mockReturnValue(
      (async function* (): AsyncGenerator<AgentEvent> {
        yield { type: "playbook_start", playbook: "Test", agents: [], waves: [] };
      })(),
    );

    const events: AgentEvent[] = [];
    for await (const ev of detectAndRunPlaybook([
      { role: "user", content: "Run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing" },
    ])) {
      events.push(ev);
    }

    expect(mockRunPlaybook).toHaveBeenCalledOnce();
    const [, calledParams] = mockRunPlaybook.mock.calls[0];
    expect(calledParams).toMatchObject({
      company_name: "Contoso",
      website: "contoso.com",
      industry: "manufacturing",
    });
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("playbook_start");
  });

  it("yields nothing and does not call runPlaybook for a normal question", async () => {
    const events: AgentEvent[] = [];
    for await (const ev of detectAndRunPlaybook([
      { role: "user", content: "Show the top 5 open deals" },
    ])) {
      events.push(ev);
    }

    expect(mockRunPlaybook).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });

  it("yields nothing when the last message is from the assistant", async () => {
    const events: AgentEvent[] = [];
    for await (const ev of detectAndRunPlaybook([
      { role: "user", content: "Run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing" },
      { role: "assistant", content: "Sure!" },
    ])) {
      events.push(ev);
    }

    expect(mockRunPlaybook).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });

  it("yields nothing for an empty messages array", async () => {
    const events: AgentEvent[] = [];
    for await (const ev of detectAndRunPlaybook([])) {
      events.push(ev);
    }
    expect(events).toHaveLength(0);
  });

  it("triggers LLM fallback when hint matches but regex does not", async () => {
    // The message contains the hint "enterprise sales assessment" but no parens/industry
    // so regex returns null, LLM fallback is attempted.
    mockGetOpenAI.mockReturnValue({
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [
              {
                message: {
                  content: '{"company_name":"Globex","website":"globex.com","industry":"energy"}',
                },
              },
            ],
          }),
        },
      },
    } as never);

    mockRunPlaybook.mockReturnValue((async function* (): AsyncGenerator<AgentEvent> {})());

    const events: AgentEvent[] = [];
    for await (const ev of detectAndRunPlaybook([
      { role: "user", content: "Please run an enterprise sales assessment for Globex" },
    ])) {
      events.push(ev);
    }

    expect(mockRunPlaybook).toHaveBeenCalledOnce();
    const [, calledParams] = mockRunPlaybook.mock.calls[0];
    expect(calledParams).toMatchObject({
      company_name: "Globex",
      website: "globex.com",
      industry: "energy",
    });
  });
});
