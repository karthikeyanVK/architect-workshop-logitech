import { describe, expect, it } from "vitest";
import type { AgentEvent } from "../agent/types";
import { applyEvent, type UiMessage } from "./chatState";

const base: UiMessage = { id: "m", role: "assistant", content: "", steps: [], sources: [], status: "streaming", startedAt: 0 };
const fold = (evs: AgentEvent[]) => evs.reduce((m, e) => applyEvent(m, e, 1000), base);

const start: AgentEvent = { type: "playbook_start", playbook: "p", title: "P", input: { a: "1" }, waves: [["x", "y"], ["z"]] };

describe("applyEvent: playbook events", () => {
  it("playbook_start seeds every agent as pending", () => {
    const m = fold([start]);
    expect(m.playbook?.agents).toEqual({ x: { status: "pending" }, y: { status: "pending" }, z: { status: "pending" } });
    expect(m.playbook?.waves).toEqual([["x", "y"], ["z"]]);
  });

  it("tracks running -> done / error with timing and the intermediate result", () => {
    const m = fold([
      start,
      { type: "agent_start", agent: "x", wave: 0 },
      { type: "agent_start", agent: "y", wave: 0 },
      { type: "agent_end", agent: "x", wave: 0, ok: true, ms: 12, toolCalls: 2, preview: '{"k":1}' },
      { type: "agent_end", agent: "y", wave: 0, ok: false, ms: 5, toolCalls: 0, error: "boom" },
    ]);
    expect(m.playbook?.agents.x).toEqual({ status: "done", ms: 12, toolCalls: 2, preview: '{"k":1}', error: undefined });
    expect(m.playbook?.agents.y).toMatchObject({ status: "error", error: "boom" });
    expect(m.playbook?.agents.z.status).toBe("pending");
  });

  it("ignores agent events with no playbook, and the report arrives as normal text + done", () => {
    expect(applyEvent(base, { type: "agent_start", agent: "x", wave: 0 })).toBe(base);
    const m = fold([start, { type: "text", delta: "## Report" }, { type: "done", route: "PLAYBOOK", steps: 5 }]);
    expect(m).toMatchObject({ content: "## Report", status: "done", route: "PLAYBOOK", stepCount: 5 });
  });
});
