"use client";
import { useEffect, useRef, useState } from "react";
import type { Route } from "@/lib/agent/types";
import type { AgentStatus, PlaybookState, StageEntry, ToolStep, UiMessage } from "@/lib/client/chatState";

const LABEL: Record<string, string> = {
  list_tables: "List tables",
  describe_schema: "Describe schema",
  run_sql: "Run SQL",
  lookup_customer: "Customer lookup",
  lookup_deal: "Deal lookup",
  revenue_analysis: "Revenue analysis",
  pipeline_report: "Pipeline report",
  search_knowledge_base: "Knowledge base search",
};

const ROUTE_STYLE: Record<Route, string> = {
  SQL: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  RAG: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  "SQL+RAG": "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  DIRECT: "bg-zinc-200 text-zinc-700 dark:bg-zinc-700/50 dark:text-zinc-300",
};

export function RouteBadge({ route }: { route: Route }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ROUTE_STYLE[route]}`}>{route}</span>;
}

const summarize = (args: unknown): string => {
  if (!args || typeof args !== "object") return String(args ?? "");
  const s = Object.entries(args as Record<string, unknown>)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("  ");
  return s.length > 110 ? `${s.slice(0, 109)}…` : s;
};

function StatusIcon({ status }: { status: ToolStep["status"] }) {
  if (status === "running")
    return <span aria-label="running" className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-zinc-300 border-t-indigo-500 dark:border-zinc-600" />;
  return status === "ok" ? (
    <svg aria-label="succeeded" viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 text-emerald-500" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3 3 7-7" /></svg>
  ) : (
    <svg aria-label="failed" viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 text-red-500" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
  );
}

function StepRow({ s }: { s: ToolStep }) {
  const rag = s.name === "search_knowledge_base";
  return (
    <li>
      <details className="rounded-lg border border-zinc-200 bg-white/60 dark:border-zinc-800 dark:bg-zinc-900/40">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 text-xs [&::-webkit-details-marker]:hidden">
          <StatusIcon status={s.status} />
          <span className={`shrink-0 font-semibold ${rag ? "text-violet-600 dark:text-violet-300" : "text-sky-700 dark:text-sky-300"}`}>{LABEL[s.name] ?? s.name}</span>
          <span className="min-w-0 flex-1 truncate text-zinc-500 dark:text-zinc-400">{summarize(s.args)}</span>
          <span className="shrink-0 tabular-nums text-zinc-500 dark:text-zinc-400">
            {s.ms !== undefined ? `${s.ms} ms` : "…"}
            {s.rowCount !== undefined ? ` · ${s.rowCount} ${rag ? "passages" : "rows"}` : ""}
          </span>
        </summary>
        <div className="space-y-2 border-t border-zinc-200 px-2.5 py-2 text-xs dark:border-zinc-800">
          <div>
            <div className="mb-0.5 font-medium text-zinc-500">Arguments</div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded bg-zinc-100 p-2 dark:bg-zinc-900">{JSON.stringify(s.args, null, 2)}</pre>
          </div>
          {s.error && <div className="rounded bg-red-50 p-2 text-red-700 dark:bg-red-500/10 dark:text-red-300">{s.error}</div>}
          {s.preview && !s.error && (
            <div>
              <div className="mb-0.5 font-medium text-zinc-500">Result preview{s.truncated ? " (row cap reached)" : ""}</div>
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-zinc-100 p-2 dark:bg-zinc-900">{s.preview}</pre>
            </div>
          )}
        </div>
      </details>
    </li>
  );
}

// --- Stage progress panel ---

const STAGE_LABEL: Record<StageEntry["stage"], string> = {
  planning: "Planning",
  execution: "Execution",
  reasoning: "Reasoning",
  replanning: "Replanning",
};

const STAGE_COLORS: Record<StageEntry["stage"], { active: string; done: string }> = {
  planning:   { active: "bg-indigo-100 text-indigo-700 border-indigo-300 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/40", done: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30" },
  execution:  { active: "bg-sky-100 text-sky-700 border-sky-300 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/40", done: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30" },
  reasoning:  { active: "bg-violet-100 text-violet-700 border-violet-300 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/40", done: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30" },
  replanning: { active: "bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40", done: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30" },
};

function StageBadge({ entry }: { entry: StageEntry }) {
  const { active, done } = STAGE_COLORS[entry.stage];
  const colorClass = entry.status === "active" ? active : done;
  const label = STAGE_LABEL[entry.stage];

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${colorClass}`}>
      {entry.status === "active" ? (
        <span aria-hidden className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : (
        <svg aria-hidden viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 6.5l2.5 2.5 5.5-5.5" />
        </svg>
      )}
      {entry.stage === "replanning" && entry.iteration > 0 ? `${label} ${entry.iteration}` : label}
      {entry.status === "active" ? <span className="sr-only">In Progress</span> : <span className="sr-only">Completed</span>}
    </span>
  );
}

function StagePanel({ stages }: { stages: StageEntry[] }) {
  if (stages.length === 0) return null;
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
      {stages.map((s, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <span aria-hidden className="text-[10px] text-zinc-400 dark:text-zinc-600">›</span>}
          <StageBadge entry={s} />
        </span>
      ))}
    </div>
  );
}

// --- Playbook panel ---

const AGENT_STATUS_COLORS: Record<AgentStatus, string> = {
  pending: "border-zinc-300 text-zinc-400 dark:border-zinc-600 dark:text-zinc-500",
  running: "border-indigo-400 text-indigo-700 dark:border-indigo-500 dark:text-indigo-300",
  done: "border-emerald-400 text-emerald-700 dark:border-emerald-500 dark:text-emerald-300",
};

function AgentBadge({ name, status, outputs }: { name: string; status: AgentStatus; outputs?: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const hasOutputs = outputs && Object.keys(outputs).length > 0;
  return (
    <span className="inline-block">
      <button
        type="button"
        disabled={!hasOutputs}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${AGENT_STATUS_COLORS[status]} ${hasOutputs ? "cursor-pointer hover:opacity-80" : "cursor-default"}`}
      >
        {status === "running" ? (
          <span aria-hidden className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
        ) : status === "done" ? (
          <svg aria-hidden viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6.5l2.5 2.5 5.5-5.5" /></svg>
        ) : (
          <span aria-hidden className="h-2.5 w-2.5 rounded-full border-2 border-current opacity-40" />
        )}
        {name.replace(/_/g, " ")}
      </button>
      {open && hasOutputs && (
        <div className="mt-1 rounded-lg border border-zinc-200 bg-zinc-50 p-2 text-xs dark:border-zinc-700 dark:bg-zinc-900">
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify(outputs, null, 2)}</pre>
        </div>
      )}
    </span>
  );
}

function PlaybookPanel({ pb, streaming }: { pb: PlaybookState; streaming: boolean }) {
  return (
    <div className="mb-2.5 space-y-2">
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 text-indigo-500" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="12" height="12" rx="2" /><path d="M5 6h6M5 9h4" /></svg>
        {pb.name}
      </div>
      <div className="space-y-1.5">
        {pb.waves.map((wave, waveIdx) => (
          <div key={waveIdx} className="flex flex-wrap items-center gap-1.5">
            <span className="shrink-0 text-[10px] text-zinc-400 dark:text-zinc-500">Wave {waveIdx + 1}</span>
            <span aria-hidden className="text-[10px] text-zinc-300 dark:text-zinc-600">›</span>
            {wave.map((agentName) => (
              <AgentBadge
                key={agentName}
                name={agentName}
                status={pb.agentStatuses[agentName] ?? "pending"}
                outputs={pb.agentOutputs[agentName]}
              />
            ))}
          </div>
        ))}
      </div>
      {streaming && (
        <p className="text-[11px] text-zinc-400 dark:text-zinc-500">Running playbook…</p>
      )}
    </div>
  );
}

/** Expandable agent activity: stage progress, route, every tool call with args, timing, row counts and a result preview. */
export default function ActivityPanel({ m }: { m: UiMessage }) {
  const streaming = m.status === "streaming";
  const [open, setOpen] = useState(streaming);
  const touched = useRef(false);
  useEffect(() => {
    if (!streaming && !touched.current) setOpen(false);
  }, [streaming]);

  const hasStages = (m.stages?.length ?? 0) > 0;
  const hasSteps = (m.steps?.length ?? 0) > 0;
  const hasPlaybook = !!m.playbook;
  if (!streaming && !hasStages && !hasSteps && !hasPlaybook) return null;

  const secs = m.durationMs !== undefined ? `${(m.durationMs / 1000).toFixed(1)}s` : null;

  return (
    <section aria-label="Agent activity" className="mb-3 rounded-xl border border-zinc-200 bg-zinc-100/60 dark:border-zinc-800 dark:bg-zinc-900/50">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => { touched.current = true; setOpen(o => !o); }}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-indigo-500"
      >
        <svg viewBox="0 0 16 16" className={`h-3 w-3 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3l5 5-5 5" /></svg>
        <span className="font-semibold">{hasPlaybook ? "Playbook" : "Agent activity"}</span>
        {m.route && <RouteBadge route={m.route} />}
        <span className="text-zinc-500 dark:text-zinc-400">
          {hasPlaybook
            ? streaming
              ? `${Object.values(m.playbook!.agentStatuses).filter(s => s === "done").length}/${m.playbook!.agents.length} agents done…`
              : `${m.playbook!.agents.length} agents${secs ? ` · ${secs}` : ""}`
            : streaming
              ? (hasSteps ? `${m.steps.length} tool call${m.steps.length > 1 ? "s" : ""} · working…` : "Thinking…")
              : `${m.steps.length} tool call${m.steps.length === 1 ? "" : "s"}${secs ? ` · ${secs}` : ""}`}
        </span>
      </button>
      {open && (
        <div className="border-t border-zinc-200 px-3 pb-3 pt-2.5 dark:border-zinc-800">
          {hasPlaybook && <PlaybookPanel pb={m.playbook!} streaming={streaming} />}
          {hasStages && <StagePanel stages={m.stages} />}
          {hasSteps ? (
            <ol className="space-y-1.5">
              {m.steps.map(s => <StepRow key={s.id} s={s} />)}
            </ol>
          ) : streaming && !hasPlaybook ? (
            <p className="text-xs text-zinc-500">Deciding which tools to use…</p>
          ) : null}
        </div>
      )}
    </section>
  );
}
