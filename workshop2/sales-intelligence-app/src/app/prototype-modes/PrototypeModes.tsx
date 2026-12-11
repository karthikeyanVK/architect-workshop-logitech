// PROTOTYPE — throwaway, do not promote to main
"use client";
import { useState } from "react";
import { dataAnalystMode } from "./modes/DataAnalystMode";
import { playbookAgentMode } from "./modes/PlaybookAgentMode";
import { decisionWorkspaceMode } from "./modes/DecisionWorkspaceMode";
import type { ModeConfig } from "./modeTypes";

const MODES: ModeConfig[] = [dataAnalystMode, playbookAgentMode, decisionWorkspaceMode];

type ChatEntry = { questionId: string; questionText: string };

export default function PrototypeModes() {
  const [activeMode, setActiveMode] = useState<string>(MODES[0].id);
  const [chat, setChat] = useState<ChatEntry | null>(null);
  const [drawer, setDrawer] = useState(false);

  const mode = MODES.find((m) => m.id === activeMode)!;

  function selectMode(id: string) {
    setActiveMode(id);
    setChat(null);
    setDrawer(false);
  }

  function askQuestion(q: { id: string; text: string }) {
    setChat({ questionId: q.id, questionText: q.text });
  }

  const SidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 p-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">SI</div>
        <span className="text-sm font-semibold">Sales Intelligence</span>
      </div>

      <div className="px-3 py-3">
        <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Modes</p>
        <nav className="space-y-1">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => selectMode(m.id)}
              className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                m.id === activeMode
                  ? "bg-indigo-50 dark:bg-indigo-500/15"
                  : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
              }`}
            >
              <span className="mt-0.5 text-lg leading-none">{m.icon}</span>
              <div className="min-w-0">
                <p className={`text-sm font-medium ${m.id === activeMode ? "text-indigo-700 dark:text-indigo-200" : ""}`}>
                  {m.name}
                </p>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 leading-tight">{m.tagline}</p>
              </div>
            </button>
          ))}
        </nav>
      </div>

      <div className="mt-auto px-3 pb-4">
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-3 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="font-medium text-zinc-600 dark:text-zinc-300">Prototype</span> — UI exploration only.<br />
          No backend calls; all responses are mocked.
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh">
      {/* Mobile overlay */}
      {drawer && (
        <div aria-hidden onClick={() => setDrawer(false)} className="fixed inset-0 z-30 bg-black/40 md:hidden" />
      )}

      {/* Sidebar */}
      <aside
        aria-label="Mode selector"
        className={`fixed inset-y-0 left-0 z-40 w-72 border-r border-zinc-200 bg-white transition-transform duration-200 dark:border-zinc-800 dark:bg-zinc-900 md:static md:translate-x-0 ${
          drawer ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <SidebarContent />
      </aside>

      {/* Main content */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Header */}
        <header className="flex items-center gap-3 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
          <button
            type="button"
            aria-label="Open mode selector"
            onClick={() => setDrawer(true)}
            className="-ml-1 flex h-9 w-9 items-center justify-center rounded-lg hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-indigo-500 md:hidden dark:hover:bg-zinc-800"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M2 4h12M2 8h12M2 12h12" />
            </svg>
          </button>
          <span className="text-lg leading-none">{mode.icon}</span>
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{mode.name}</h1>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${mode.badgeColor}`}>
            {mode.badge}
          </span>
        </header>

        {/* Scroll area */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-6">
            {!chat ? (
              /* Empty state: description + question chips */
              <div className="pt-[8vh] text-center">
                <div className="mb-3 text-4xl">{mode.icon}</div>
                <h2 className="text-xl font-semibold">{mode.name}</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-zinc-500 dark:text-zinc-400">
                  {mode.description}
                </p>
                <div className="mx-auto mt-6 grid max-w-2xl gap-2 sm:grid-cols-2">
                  {mode.questions.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => askQuestion(q)}
                      className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left text-sm shadow-sm transition-colors hover:border-indigo-400 hover:bg-indigo-50/50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-500 dark:hover:bg-indigo-500/10"
                    >
                      {q.text}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              /* Conversation view */
              <div className="space-y-5">
                {/* User message */}
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm text-white">
                    {chat.questionText}
                  </div>
                </div>

                {/* Assistant response */}
                <div className="flex gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-sm dark:bg-zinc-800">
                    {mode.icon}
                  </div>
                  <div className="min-w-0 flex-1 rounded-2xl rounded-tl-sm border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
                    <mode.MockResponse questionId={chat.questionId} />
                  </div>
                </div>

                {/* Back to questions */}
                <div className="pt-4 text-center">
                  <button
                    type="button"
                    onClick={() => setChat(null)}
                    className="text-xs text-zinc-400 underline-offset-2 hover:text-indigo-500 hover:underline"
                  >
                    ← Back to suggested questions
                  </button>
                </div>

                {/* Other questions */}
                <div>
                  <p className="mb-2 text-xs font-medium text-zinc-400">Try another question</p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {mode.questions
                      .filter((q) => q.id !== chat.questionId)
                      .map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => askQuestion(q)}
                          className="rounded-lg border border-zinc-200 px-3 py-2 text-left text-xs text-zinc-600 transition-colors hover:border-indigo-400 hover:text-indigo-600 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
                        >
                          {q.text}
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer — fake composer, grayed out to signal no input */}
        <div className="border-t border-zinc-200 px-4 pb-4 pt-3 dark:border-zinc-800">
          <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
            <span className="flex-1 text-sm text-zinc-400">Ask a follow-up question…</span>
            <span className="text-xs text-zinc-300 dark:text-zinc-700">Prototype — input disabled</span>
          </div>
          <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-zinc-400">
            Prototype mode — responses are hardcoded for UI exploration only.
          </p>
        </div>
      </main>
    </div>
  );
}
