import type { AgentEvent, Route, Source, Stage } from "../agent/types";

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

export type StageStatus = "pending" | "running" | "done" | "skipped";
export interface StageInfo { status: StageStatus; detail?: string }
export type Stages = Record<Stage, StageInfo>;
export const STAGES: Stage[] = ["planning", "execution", "reasoning"];
const freshStages = (): Stages => ({ planning: { status: "pending" }, execution: { status: "pending" }, reasoning: { status: "pending" } });

export interface PlaybookAgentState {
  status: "pending" | "running" | "done" | "error";
  ms?: number;
  toolCalls?: number;
  preview?: string;
  error?: string;
}
/** Execution trace of a playbook run: waves of agents, each with live status and its intermediate result. */
export interface PlaybookTrace {
  id: string;
  title: string;
  input: Record<string, string>;
  waves: string[][];
  agents: Record<string, PlaybookAgentState>;
}

export interface UiMessage {
  playbook?: PlaybookTrace;
  id: string;
  role: "user" | "assistant";
  content: string;
  steps: ToolStep[];
  stages?: Stages; // absent on messages saved before stage tracking
  replans?: number;
  sources: Source[];
  route?: Route;
  status: "streaming" | "done" | "error" | "stopped";
  error?: string;
  stepCount?: number;
  startedAt: number;
  durationMs?: number;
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
    case "playbook_start":
      return {
        ...m,
        playbook: {
          id: ev.playbook, title: ev.title, input: ev.input, waves: ev.waves,
          agents: Object.fromEntries(ev.waves.flat().map((a) => [a, { status: "pending" as const }])),
        },
      };
    case "agent_start":
      return m.playbook ? { ...m, playbook: { ...m.playbook, agents: { ...m.playbook.agents, [ev.agent]: { status: "running" } } } } : m;
    case "agent_end":
      return m.playbook
        ? {
            ...m,
            playbook: {
              ...m.playbook,
              agents: { ...m.playbook.agents, [ev.agent]: { status: ev.ok ? "done" : "error", ms: ev.ms, toolCalls: ev.toolCalls, preview: ev.preview, error: ev.error } },
            },
          }
        : m;
    case "stage": {
      const st = m.stages ?? freshStages();
      if (ev.status === "end") {
        return { ...m, stages: { ...st, [ev.stage]: { status: "done", detail: ev.detail } }, replans: ev.replan ? ev.iteration + 1 : m.replans };
      }
      // A planning start after iteration 0 is a replan: execution and reasoning run again.
      const base = ev.stage === "planning" && ev.iteration > 0 ? { ...st, execution: { status: "pending" as const }, reasoning: { status: "pending" as const } } : st;
      // Reasoning starting while execution never ran means the plan routed straight to it.
      const exec = ev.stage === "reasoning" && base.execution.status === "pending" ? { status: "skipped" as const, detail: "no data needed" } : base.execution;
      return { ...m, stages: { ...base, execution: exec, [ev.stage]: { status: "running" } } };
    }
    case "step":
      return { ...m, stepCount: ev.step };
    case "tool_start":
      return { ...m, steps: [...m.steps, { id: ev.id, name: ev.name, args: ev.args, step: m.stepCount ?? 1, status: "running" }] };
    case "tool_end":
      return {
        ...m,
        steps: m.steps.map((s) =>
          s.id === ev.id ? { ...s, status: ev.ok ? "ok" : "error", ms: ev.ms, rowCount: ev.rowCount, truncated: ev.truncated, error: ev.error, preview: ev.preview } : s,
        ),
      };
    case "text":
      return { ...m, content: m.content + ev.delta };
    case "citations":
      return { ...m, sources: ev.items };
    case "done":
      return { ...m, status: "done", route: ev.route, stepCount: ev.steps, durationMs: now - m.startedAt };
    case "error":
      return { ...m, status: "error", error: ev.message, durationMs: now - m.startedAt };
  }
}

export const titleFrom = (text: string): string => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 48 ? `${t.slice(0, 47)}…` : t || "New chat";
};

export const uid = (): string => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);
