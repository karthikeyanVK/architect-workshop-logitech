import type { AgentEvent, AgentStage, Route, Source } from "../agent/types";

export interface ToolStep {
  id: string;
  name: string;
  args: unknown;
  step: number;
  status: "running" | "ok" | "error";
  ms?: number;
  rowCount?: number;
  truncated?: boolean;
  error?: string;
  preview?: string;
}

export type StageStatus = "active" | "done";

export interface StageEntry {
  stage: AgentStage;
  status: StageStatus;
  iteration: number;
}

export type AgentStatus = "pending" | "running" | "done";

export interface PlaybookState {
  name: string;
  agents: string[];
  waves: string[][];
  agentStatuses: Record<string, AgentStatus>;
  agentOutputs: Record<string, Record<string, unknown>>;
}

export interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  steps: ToolStep[];
  stages: StageEntry[];
  sources: Source[];
  route?: Route;
  status: "streaming" | "done" | "error" | "stopped";
  error?: string;
  stepCount?: number;
  startedAt: number;
  durationMs?: number;
  playbook?: PlaybookState;
}

export interface Conversation {
  id: string;
  title: string;
  messages: UiMessage[];
  updatedAt: number;
}

/** Pure reducer: fold one streamed AgentEvent into the assistant message. */
export function applyEvent(m: UiMessage, ev: AgentEvent, now = Date.now()): UiMessage {
  switch (ev.type) {
    case "step":
      return { ...m, stepCount: ev.step };
    case "stage_start": {
      const iteration = ev.iteration ?? 0;
      // Mark any previously active stage of the same kind as done before starting a new one
      const updated = m.stages.map(s => s.status === "active" ? { ...s, status: "done" as StageStatus } : s);
      return { ...m, stages: [...updated, { stage: ev.stage, status: "active", iteration }] };
    }
    case "stage_end":
      return {
        ...m,
        stages: m.stages.map(s => s.stage === ev.stage && s.status === "active" ? { ...s, status: "done" } : s),
      };
    case "tool_start":
      return { ...m, steps: [...m.steps, { id: ev.id, name: ev.name, args: ev.args, step: m.stepCount ?? 1, status: "running" }] };
    case "tool_end":
      return {
        ...m,
        steps: m.steps.map(s =>
          s.id === ev.id ? { ...s, status: ev.ok ? "ok" : "error", ms: ev.ms, rowCount: ev.rowCount, truncated: ev.truncated, error: ev.error, preview: ev.preview } : s,
        ),
      };
    case "text":
      return { ...m, content: m.content + ev.delta };
    case "citations":
      return { ...m, sources: ev.items };
    case "done":
      return {
        ...m,
        status: "done",
        route: ev.route,
        stepCount: ev.steps,
        durationMs: now - m.startedAt,
        stages: m.stages.map(s => s.status === "active" ? { ...s, status: "done" } : s),
      };
    case "error":
      return { ...m, status: "error", error: ev.message, durationMs: now - m.startedAt };
    case "playbook_start":
      return {
        ...m,
        playbook: {
          name: ev.playbook,
          agents: ev.agents,
          waves: ev.waves,
          agentStatuses: Object.fromEntries(ev.agents.map((a) => [a, "pending" as AgentStatus])),
          agentOutputs: {},
        },
      };
    case "agent_start":
      if (!m.playbook) return m;
      return {
        ...m,
        playbook: {
          ...m.playbook,
          agentStatuses: { ...m.playbook.agentStatuses, [ev.agent]: "running" },
        },
      };
    case "agent_end":
      if (!m.playbook) return m;
      return {
        ...m,
        playbook: {
          ...m.playbook,
          agentStatuses: { ...m.playbook.agentStatuses, [ev.agent]: "done" },
          agentOutputs: { ...m.playbook.agentOutputs, [ev.agent]: ev.outputs },
        },
      };
    default:
      return m;
  }
}

export const titleFrom = (text: string): string => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 48 ? `${t.slice(0, 47)}…` : t || "New chat";
};

export const uid = (): string => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);
