import { beforeEach, describe, expect, it, vi } from "vitest";

const { runOne } = vi.hoisted(() => ({ runOne: vi.fn() }));
vi.mock("../config", () => ({ loadConfig: () => ({ logLevel: "error" }) }));
vi.mock("../playbook/run", () => ({ runOne }));

import { runDecision } from "./run";

const sc = (criterion: string, score: number) => ({ criterion, score, rationale: "" });
const output = {
  decision: "d",
  criteria: [{ name: "Margin", weight: 1 }, { name: "Speed", weight: 1 }],
  options: [
    { name: "A", scores: [sc("Margin", 5), sc("Speed", 4)] },
    { name: "B", scores: [sc("Margin", 2), sc("Speed", 2)] },
  ],
  evidence: [{ signal: "util", value: "81% [S1]", source: "" }],
  risks: [],
  next_steps: [{ title: "Send counter", impact: "high" }],
  missing: [],
};

beforeEach(() => {
  runOne.mockReset().mockImplementation(async (_agent, _input, _up, ctx) => {
    ctx.addSource({ kind: "sql", label: "one", query: "q", rowCount: 1 });
    ctx.addSource({ kind: "sql", label: "two", query: "q", rowCount: 2 });
    return { output, toolCalls: 2 };
  });
});

describe("runDecision", () => {
  it("passes the question to the agent and returns a scored result with cited sources", async () => {
    const r = await runDecision("Approve discount?");
    expect(runOne.mock.calls[0][1]).toEqual({ question: "Approve discount?" });
    expect(r.recommended).toBe("A");
    expect(r.options[0].total).toBe(4.5);
    expect(r.sources.map((s) => [s.id, s.cited])).toEqual([["S1", true], ["S2", false]]);
  });

  it("gives the agent read tools only (SQL + knowledge base)", async () => {
    await runDecision("q");
    expect(runOne.mock.calls[0][0].tools).toEqual(expect.arrayContaining(["run_sql", "search_knowledge_base"]));
  });

  it("rejects an unusable analysis", async () => {
    runOne.mockResolvedValueOnce({ output: { ...output, options: [] }, toolCalls: 0 });
    await expect(runDecision("q")).rejects.toThrow(/fewer than 2 options/);
  });
});
