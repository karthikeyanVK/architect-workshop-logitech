"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { UiMessage } from "@/lib/client/chatState";
import { useDecisionChat } from "@/lib/client/useDecisionChat";
import ActivityPanel from "./ActivityPanel";
import Composer from "./Composer";
import DecisionMatrixView from "./DecisionMatrixView";

const SUGGESTED_QUESTIONS = [
  "Should we offer a 30% discount to retain Ivybridge Cloudworks?",
  "Prioritize Q4 pipeline deals for SE resource allocation",
  "Build a go/no-go recommendation for APAC market expansion",
  "What deals are at risk of slipping this quarter?",
];

const ICON = "⚖️";

export default function DecisionApp() {
  const { state, busy, ask, cancel, reset } = useDecisionChat();
  const [drawer, setDrawer] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  const isActive = state.status !== "idle";
  const hasActivity = state.steps.length > 0 || state.stages.length > 0;
  const showResult = (state.status === "done" || state.status === "streaming") && state.matrix !== null;
  const showError = state.status === "error";

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.steps.length, state.matrix]);

  // Minimal UiMessage constructed from streaming state so ActivityPanel can render tool calls.
  const activityMsg: UiMessage = {
    id: "decision-activity",
    role: "assistant",
    content: "",
    steps: state.steps,
    stages: state.stages,
    sources: state.sources,
    status: busy ? "streaming" : state.status === "error" ? "error" : "done",
    error: state.error,
    startedAt: state.startedAt,
    durationMs: state.durationMs,
  };

  const SidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-zinc-200 p-3 dark:border-zinc-800">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
          SI
        </div>
        <span className="text-sm font-semibold">Sales Intelligence</span>
      </div>

      <div className="px-3 py-3">
        <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Current Mode</p>
        <div className="flex items-start gap-2.5 rounded-xl bg-indigo-50 px-3 py-2.5 dark:bg-indigo-500/15">
          <span className="mt-0.5 text-lg leading-none">{ICON}</span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-indigo-700 dark:text-indigo-200">Decision Workspace</p>
            <p className="mt-0.5 text-xs leading-tight text-zinc-500 dark:text-zinc-400">
              Weighted trade-off analysis and recommendations
            </p>
          </div>
        </div>
      </div>

      <div className="mt-auto px-3 pb-4">
        <Link
          href="/"
          className="flex w-full items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-xs text-zinc-600 transition-colors hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
        >
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10 3L5 8l5 5" />
          </svg>
          Back to Sales Chat
        </Link>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh">
      {drawer && (
        <div aria-hidden onClick={() => setDrawer(false)} className="fixed inset-0 z-30 bg-black/40 md:hidden" />
      )}

      <aside
        aria-label="Decision Workspace sidebar"
        className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-zinc-200 bg-white transition-transform duration-200 dark:border-zinc-800 dark:bg-zinc-900 md:static md:translate-x-0 ${drawer ? "translate-x-0" : "-translate-x-full"}`}
      >
        <SidebarContent />
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
          <button
            type="button"
            aria-label="Open sidebar"
            onClick={() => setDrawer(true)}
            className="-ml-1 flex h-9 w-9 items-center justify-center rounded-lg hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-indigo-500 md:hidden dark:hover:bg-zinc-800"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M2 4h12M2 8h12M2 12h12" />
            </svg>
          </button>
          <span className="text-lg leading-none">{ICON}</span>
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">
            {isActive ? state.question : "Decision Workspace"}
          </h1>
          <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">
            Decisions
          </span>
        </header>

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-6">
            {!isActive ? (
              <div className="pt-[8vh] text-center">
                <div className="mb-3 text-4xl">{ICON}</div>
                <h2 className="text-xl font-semibold">Decision Workspace</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-zinc-500 dark:text-zinc-400">
                  I help you think through complex decisions — discount approvals, resource allocation,
                  expansion go/no-go — by laying out trade-offs, scoring options, and producing an
                  actionable recommendation backed by your live sales data.
                </p>
                <div className="mx-auto mt-6 grid max-w-2xl gap-2 sm:grid-cols-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={busy}
                      onClick={() => ask(q)}
                      className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left text-sm shadow-sm transition-colors hover:border-indigo-400 hover:bg-indigo-50/50 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-500 dark:hover:bg-indigo-500/10"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {/* User question bubble */}
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm text-white">
                    {state.question}
                  </div>
                </div>

                {/* Assistant response */}
                <div className="flex gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-sm dark:bg-zinc-800">
                    {ICON}
                  </div>
                  <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
                    {hasActivity && <ActivityPanel m={activityMsg} />}

                    {busy && !hasActivity && (
                      <span className="text-sm text-zinc-500">Gathering evidence…</span>
                    )}

                    {showResult && (
                      <DecisionMatrixView
                        matrix={state.matrix!}
                        sources={state.sources}
                        msgId="decision-result"
                      />
                    )}

                    {showError && (
                      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
                        {state.error ?? "Something went wrong."}
                      </p>
                    )}
                  </div>
                </div>

                {!busy && (
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={reset}
                      className="text-xs text-zinc-400 underline-offset-2 hover:text-indigo-500 hover:underline"
                    >
                      ← Ask a different question
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="border-t border-zinc-200 px-4 pb-4 pt-3 dark:border-zinc-800">
          <Composer busy={busy} onSend={ask} onStop={cancel} />
          <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-zinc-400">
            Decisions are scored from live sales data. Verify recommendations before acting.
          </p>
        </div>
      </main>
    </div>
  );
}
