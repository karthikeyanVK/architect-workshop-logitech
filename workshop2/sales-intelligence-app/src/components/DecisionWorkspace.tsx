"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import type { DecisionResult } from "@/lib/decision/run";
import type { Impact, Level } from "@/lib/decision/score";
import SourceList from "./SourceList";

const MAX_QUESTION_CHARS = 500;
const EXAMPLES = [
  "Should we approve a deeper discount on our largest open deal, or counter with a multi-year term?",
  "Which at-risk renewals should we prioritise this quarter?",
  "Commit or downgrade the current quarter forecast?",
  "How do we unblock our longest-stalled open deal?",
];

const LEVEL: Record<Level, string> = {
  High: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  Medium: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
  Low: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
};
const IMPACT: Record<Impact, string> = {
  high: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  medium: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
  low: "bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-300",
};

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/60">
    <h3 className="text-sm font-semibold">{title}</h3>
    <div className="mt-2">{children}</div>
  </section>
);

export default function DecisionWorkspace() {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DecisionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const ctrl = useRef<AbortController | null>(null);

  async function analyse(q: string) {
    const text = q.trim();
    if (!text || busy) return;
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/decision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: text }), signal: c.signal });
      const j = (await res.json().catch(() => ({}))) as Partial<DecisionResult> & { error?: string; missing?: string[] };
      if (!res.ok) throw new Error(j.missing?.length ? `Missing configuration: ${j.missing.join(", ")}` : (j.error ?? `Request failed (HTTP ${res.status})`));
      setResult(j as DecisionResult);
    } catch (e) {
      if ((e as { name?: string })?.name !== "AbortError") setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      ctrl.current = null;
      setBusy(false);
    }
  }

  const winner = result?.options[0];
  return (
    <div className="min-h-dvh">
      <header className="flex items-center gap-3 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
        <Link href="/" className="rounded-lg px-2 py-1 text-sm hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-zinc-800">← Chat</Link>
        <h1 className="text-sm font-semibold">Decision Workspace</h1>
      </header>

      <main className="mx-auto w-full max-w-4xl space-y-4 px-4 py-6">
        <form onSubmit={(e) => { e.preventDefault(); void analyse(question); }} className="space-y-2">
          <label htmlFor="decision-q" className="text-xs font-medium uppercase tracking-wide text-indigo-500">Make the call with the evidence in front of you</label>
          <textarea
            id="decision-q"
            value={question}
            maxLength={MAX_QUESTION_CHARS}
            rows={3}
            disabled={busy}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Describe the decision (deal, account or forecast)..."
            className="w-full resize-none rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-800 dark:bg-zinc-900"
          />
          <div className="flex items-center gap-2">
            <button type="submit" disabled={busy || !question.trim()} className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-indigo-500">
              {busy ? "Analysing…" : "Analyse"}
            </button>
            {busy && <button type="button" onClick={() => ctrl.current?.abort()} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm dark:border-zinc-700">Stop</button>}
            <span className="ml-auto text-[11px] text-zinc-400">Read-only. Evidence is cited; verify before acting.</span>
          </div>
        </form>

        {!result && !busy && !error && (
          <div className="grid gap-2 sm:grid-cols-2">
            {EXAMPLES.map((q) => (
              <button key={q} type="button" onClick={() => { setQuestion(q); void analyse(q); }} className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left text-sm shadow-sm hover:border-indigo-400 hover:bg-indigo-50/50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-indigo-500/10">
                {q}
              </button>
            ))}
          </div>
        )}
        {busy && <p role="status" className="text-sm text-zinc-500">Gathering evidence and scoring options. This can take a minute…</p>}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{error}</p>}

        {result && winner && (
          <div className="space-y-4" aria-label="Decision result">
            <div className="rounded-xl border-l-4 border-emerald-400 bg-emerald-50 px-4 py-3 dark:bg-emerald-500/10">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">Recommended: {result.recommended}</span>
                <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${LEVEL[result.confidence.level]}`}>{result.confidence.level} confidence</span>
              </div>
              {result.decision && <p className="mt-1 text-xs text-zinc-700 dark:text-zinc-300">{result.decision}</p>}
              {winner.summary && <p className="mt-1 text-xs text-zinc-700 dark:text-zinc-300">{winner.summary}</p>}
              <ul className="mt-2 list-disc pl-4 text-[11px] text-zinc-600 dark:text-zinc-400">{result.confidence.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>

            <Card title="Weighted decision matrix">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr>
                      <th className="border-b border-zinc-300 px-2 py-1.5 text-left font-semibold dark:border-zinc-700">Option</th>
                      {result.criteria.map((c) => (
                        <th key={c.name} title={c.why} className="border-b border-zinc-300 px-2 py-1.5 text-left font-semibold dark:border-zinc-700">
                          {c.name} <span className="font-normal text-zinc-500">{Math.round(c.weight * 100)}%</span>
                        </th>
                      ))}
                      <th className="border-b border-zinc-300 px-2 py-1.5 text-right font-semibold dark:border-zinc-700">Total /5</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.options.map((o) => (
                      <tr key={o.name} className={o.rank === 1 ? "bg-emerald-50 dark:bg-emerald-500/10" : ""}>
                        <td className="border-b border-zinc-200 px-2 py-1.5 align-top dark:border-zinc-800">
                          <div className="font-medium">{o.rank}. {o.name}</div>
                          {o.summary && <div className="text-[11px] text-zinc-500">{o.summary}</div>}
                        </td>
                        {o.cells.map((c, i) => (
                          <td key={i} title={c.rationale} className="border-b border-zinc-200 px-2 py-1.5 align-top dark:border-zinc-800">
                            {c.score ?? <span className="text-zinc-400" aria-label="not scored">n/a</span>}
                          </td>
                        ))}
                        <td className="border-b border-zinc-200 px-2 py-1.5 text-right align-top font-semibold dark:border-zinc-800">{o.total.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">Scores 1 (poor) to 5 (excellent); hover a score for its rationale. Unscored cells count as 1.</p>
            </Card>

            {result.nextSteps.length > 0 && (
              <Card title="Next steps">
                <ol className="space-y-2">
                  {result.nextSteps.map((s, i) => (
                    <li key={s.title} className="flex gap-3 rounded-lg border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">{i + 1}</span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{s.title}</span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${IMPACT[s.impact]}`}>{s.impact} impact</span>
                        </div>
                        {s.detail && <p className="text-xs text-zinc-600 dark:text-zinc-400">{s.detail}</p>}
                        {(s.owner || s.due) && <p className="mt-0.5 text-[11px] text-zinc-500">{[s.owner && `Owner: ${s.owner}`, s.due && `Due: ${s.due}`].filter(Boolean).join(" · ")}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              </Card>
            )}

            {result.evidence.length > 0 && (
              <Card title="Evidence">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead><tr>{["Signal", "Value", "Source"].map((h) => <th key={h} className="border-b border-zinc-300 px-2 py-1.5 text-left font-semibold dark:border-zinc-700">{h}</th>)}</tr></thead>
                    <tbody>{result.evidence.map((e, i) => (
                      <tr key={i}>{[e.signal, e.value, e.source].map((c, j) => <td key={j} className="border-b border-zinc-200 px-2 py-1.5 align-top dark:border-zinc-800">{c}</td>)}</tr>
                    ))}</tbody>
                  </table>
                </div>
              </Card>
            )}

            {(result.risks.length > 0 || result.missing.length > 0) && (
              <div className="grid gap-3 sm:grid-cols-2">
                {result.risks.length > 0 && <Card title="Risks"><ul className="list-disc space-y-1 pl-4 text-xs">{result.risks.map((r) => <li key={r}>{r}</li>)}</ul></Card>}
                {result.missing.length > 0 && <Card title="Missing data"><ul className="list-disc space-y-1 pl-4 text-xs">{result.missing.map((r) => <li key={r}>{r}</li>)}</ul></Card>}
              </div>
            )}

            <SourceList
              msgId="decision"
              sources={result.sources}
              open={sourcesOpen}
              onToggleOpen={() => setSourcesOpen((o) => !o)}
              expanded={expanded}
              onToggleSource={(id) => setExpanded((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
            />
          </div>
        )}
      </main>
    </div>
  );
}
