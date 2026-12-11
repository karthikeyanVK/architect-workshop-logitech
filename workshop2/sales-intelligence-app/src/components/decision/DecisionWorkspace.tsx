"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import type { DecisionResult } from "@/lib/decision/types";
import DecisionResultView from "./DecisionResult";

const STARTERS = [
  "Should we offer Ivybridge Cloudworks a discount to prevent churn?",
  "Where should we put our senior reps next quarter?",
  "How should we prioritise the at-risk renewals due next quarter?",
];

type State = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "done"; result: DecisionResult };

export default function DecisionWorkspace() {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  const busy = state.status === "loading";

  async function run(q: string, opts: string) {
    const text = q.trim();
    if (!text || busy) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setState({ status: "loading" });
    try {
      const res = await fetch("/api/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: text, options: opts.split("\n").map((o) => o.trim()).filter(Boolean) }),
        signal: ctrl.signal,
      });
      const j = (await res.json().catch(() => ({}))) as Partial<DecisionResult> & { error?: string; missing?: string[] };
      if (!res.ok) throw new Error(j.missing?.length ? `Missing configuration: ${j.missing.join(", ")}` : (j.error ?? `Request failed (HTTP ${res.status})`));
      setState({ status: "done", result: j as DecisionResult });
    } catch (e) {
      if (ctrl.signal.aborted) setState({ status: "idle" });
      else setState({ status: "error", message: e instanceof Error ? e.message : "Request failed" });
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-4 py-6">
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">From data and playbook to a decision you can act on</p>
          <h1 className="text-xl font-semibold">Decision Workspace</h1>
        </div>
        <Link href="/" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm hover:border-indigo-400 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-700">Back to chat</Link>
      </header>
      <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
        Describe a decision. The agent pulls live pipeline data and the knowledge base, scores each option against weighted criteria, and ends with a recommendation, a confidence rating and next steps.
      </p>

      <form onSubmit={(e) => { e.preventDefault(); void run(question, options); }} className="mt-5 space-y-3">
        <div>
          <label htmlFor="decision-q" className="text-sm font-medium">Decision</label>
          <textarea id="decision-q" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={1000} rows={2} disabled={busy}
            placeholder="e.g. how to handle an at-risk account" className="mt-1 w-full rounded-xl border border-zinc-300 bg-white p-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900" />
        </div>
        <div>
          <label htmlFor="decision-o" className="text-sm font-medium">Options to compare <span className="font-normal text-zinc-500">(optional, one per line; leave empty to let the agent propose them)</span></label>
          <textarea id="decision-o" value={options} onChange={(e) => setOptions(e.target.value)} rows={3} disabled={busy}
            className="mt-1 w-full rounded-xl border border-zinc-300 bg-white p-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900" />
        </div>
        <div className="flex gap-2">
          <button type="submit" disabled={!question.trim() || busy} className="h-10 rounded-xl bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40">Analyse decision</button>
          {busy && <button type="button" onClick={() => abort.current?.abort()} className="h-10 rounded-xl border border-zinc-300 px-4 text-sm hover:border-red-400 dark:border-zinc-700">Cancel</button>}
        </div>
      </form>

      {state.status === "idle" && (
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          {STARTERS.map((s) => (
            <button key={s} type="button" onClick={() => { setQuestion(s); void run(s, options); }}
              className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left text-sm shadow-sm hover:border-indigo-400 hover:bg-indigo-50/50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-500 dark:hover:bg-indigo-500/10">{s}</button>
          ))}
        </div>
      )}

      <div className="mt-6" role="status" aria-live="polite">
        {state.status === "loading" && <p className="animate-pulse text-sm text-zinc-500">Gathering evidence and scoring options… this can take up to a minute.</p>}
        {state.status === "error" && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">{state.message}</p>}
      </div>
      {state.status === "done" && <DecisionResultView r={state.result} />}
      <p className="mt-6 text-center text-[11px] text-zinc-400">Read-only access. Scores are model judgements backed by the cited sources; verify before acting.</p>
    </main>
  );
}
