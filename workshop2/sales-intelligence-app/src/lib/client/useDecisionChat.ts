"use client";
import { useCallback, useRef, useState } from "react";
import type { AgentEvent, Source } from "../agent/types";
import type { StageEntry, ToolStep } from "./chatState";
import type { ScoredDecisionMatrix } from "../decision/types";

type DecisionEvent = AgentEvent | { type: "decision"; matrix: ScoredDecisionMatrix };

export interface DecisionState {
  status: "idle" | "streaming" | "done" | "error";
  question: string;
  steps: ToolStep[];
  stages: StageEntry[];
  matrix: ScoredDecisionMatrix | null;
  sources: Source[];
  error?: string;
  startedAt: number;
  durationMs?: number;
}

const IDLE: DecisionState = {
  status: "idle",
  question: "",
  steps: [],
  stages: [],
  matrix: null,
  sources: [],
  startedAt: 0,
};

function applyDecisionEvent(s: DecisionState, ev: DecisionEvent): DecisionState {
  switch (ev.type) {
    case "tool_start":
      return {
        ...s,
        steps: [...s.steps, { id: ev.id, name: ev.name, args: ev.args, step: s.steps.length + 1, status: "running" }],
      };
    case "tool_end":
      return {
        ...s,
        steps: s.steps.map((t) =>
          t.id === ev.id
            ? { ...t, status: ev.ok ? ("ok" as const) : ("error" as const), ms: ev.ms, rowCount: ev.rowCount, truncated: ev.truncated, error: ev.error, preview: ev.preview }
            : t,
        ),
      };
    case "stage_start": {
      const updated = s.stages.map((st) => (st.status === "active" ? { ...st, status: "done" as const } : st));
      return { ...s, stages: [...updated, { stage: ev.stage, status: "active" as const, iteration: ev.iteration ?? 0 }] };
    }
    case "stage_end":
      return {
        ...s,
        stages: s.stages.map((st) => (st.stage === ev.stage && st.status === "active" ? { ...st, status: "done" as const } : st)),
      };
    case "citations":
      return { ...s, sources: ev.items };
    case "decision":
      return { ...s, matrix: (ev as { type: "decision"; matrix: ScoredDecisionMatrix }).matrix };
    case "done":
      return { ...s, status: "done", durationMs: Date.now() - s.startedAt };
    case "error":
      return { ...s, status: "error", error: ev.message };
    default:
      return s;
  }
}

export function useDecisionChat() {
  const [state, setState] = useState<DecisionState>(IDLE);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const ask = useCallback(
    async (question: string) => {
      const q = question.trim();
      if (!q || busy) return;
      const now = Date.now();
      setState({ ...IDLE, status: "streaming", question: q, startedAt: now });
      setBusy(true);

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      try {
        const res = await fetch("/api/decision", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question: q }),
          signal: ctrl.signal,
        });

        if (!res.ok || !res.body) {
          const j = (await res.json().catch(() => ({}))) as { error?: string; missing?: string[] };
          throw new Error(
            j.missing?.length ? `Missing configuration: ${j.missing.join(", ")}` : (j.error ?? `Request failed (HTTP ${res.status})`),
          );
        }

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (!line) continue;
            let ev: DecisionEvent;
            try { ev = JSON.parse(line) as DecisionEvent; } catch { continue; }
            setState((s) => applyDecisionEvent(s, ev));
          }
        }

        setState((s) =>
          s.status === "streaming" ? { ...s, status: "done", durationMs: Date.now() - s.startedAt } : s,
        );
      } catch (e) {
        const aborted = (e as { name?: string })?.name === "AbortError";
        setState((s) => ({
          ...s,
          status: aborted ? "idle" : "error",
          error: aborted ? undefined : e instanceof Error ? e.message : "Request failed",
          durationMs: Date.now() - s.startedAt,
        }));
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [busy],
  );

  const cancel = useCallback(() => { abortRef.current?.abort(); }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setState(IDLE);
    setBusy(false);
  }, []);

  return { state, busy, ask, cancel, reset };
}
