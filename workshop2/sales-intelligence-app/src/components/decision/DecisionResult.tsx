"use client";
import { useState, type ReactNode } from "react";
import type { Confidence, DecisionResult, Impact } from "@/lib/decision/types";
import SourceList from "../SourceList";

const card = "rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";
const impactCls: Record<Impact, string> = {
  High: "bg-red-500/15 text-red-600 dark:text-red-300",
  Medium: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  Low: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
};
const levelCls: Record<Confidence["level"], string> = {
  High: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  Medium: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  Low: "bg-red-500/15 text-red-600 dark:text-red-300",
};
const barCls: Record<Confidence["level"], string> = { High: "bg-emerald-500", Medium: "bg-amber-500", Low: "bg-red-500" };
// Score 1-5 -> heat tint. Always shown with the number, so colour is never the only signal.
const scoreCls = ["", "bg-red-500/20", "bg-orange-500/15", "bg-zinc-500/10", "bg-lime-500/15", "bg-emerald-500/25"];

export function Confidence({ c }: { c: Confidence }) {
  return (
    <div>
      <div className="flex items-center gap-2 text-sm">
        <span className="font-semibold">Confidence</span>
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${levelCls[c.level]}`}>{c.level}</span>
        <span className="tabular-nums text-zinc-500 dark:text-zinc-400">{c.score}/100</span>
      </div>
      <div role="meter" aria-label="Confidence" aria-valuemin={0} aria-valuemax={100} aria-valuenow={c.score} className="mt-1.5 h-2 rounded bg-zinc-100 dark:bg-zinc-800">
        <div className={`h-2 rounded ${barCls[c.level]}`} style={{ width: `${c.score}%` }} />
      </div>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-zinc-500 dark:text-zinc-400">{c.factors.map((f) => <li key={f}>{f}</li>)}</ul>
    </div>
  );
}

export default function DecisionResultView({ r }: { r: DecisionResult }) {
  const [srcOpen, setSrcOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setExpanded((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const jump = (id: string) => { setSrcOpen(true); setExpanded((s) => new Set(s).add(id)); };

  /** Renders [S#] markers as buttons that open the matching source. */
  const withCites = (text: string): ReactNode[] =>
    text.split(/(\[S\d+(?:\s*[,;]\s*S\d+)*\])/g).map((part, i) => {
      const m = /^\[(S\d+(?:\s*[,;]\s*S\d+)*)\]$/.exec(part);
      if (!m) return part;
      return m[1].split(/\s*[,;]\s*/).map((id) => (
        <button key={`${i}-${id}`} type="button" onClick={() => jump(id)} aria-label={`Open source ${id}`}
          className="mx-0.5 rounded bg-indigo-100 px-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-200 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:bg-indigo-500/20 dark:text-indigo-300">{id}</button>
      ));
    });

  const winner = r.options.find((o) => o.id === r.recommendation.optionId)!;
  const ordered = [...r.options].sort((a, b) => a.rank - b.rank);

  return (
    <div className="space-y-3">
      {r.activity.length > 0 && (
        <details className="rounded-xl border border-zinc-200 px-3 py-2 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          <summary className="cursor-pointer font-medium">Agent activity ({r.activity.length} tool call{r.activity.length === 1 ? "" : "s"})</summary>
          <ol className="mt-2 list-decimal space-y-1 break-words pl-5">{r.activity.map((a, i) => <li key={i}>{a}</li>)}</ol>
        </details>
      )}

      {r.summary && <p className="text-sm leading-relaxed">{withCites(r.summary)}</p>}

      <div className={`${card} overflow-x-auto`}>
        <h4 className="mb-2 text-sm font-semibold">Weighted decision matrix</h4>
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Options scored 1 to 5 against weighted criteria; higher is better.</caption>
          <thead>
            <tr>
              <th scope="col" className="border-b border-zinc-300 px-2 py-1.5 text-left font-semibold dark:border-zinc-700">Option</th>
              {r.criteria.map((c) => (
                <th key={c.id} scope="col" title={c.rationale} className="border-b border-zinc-300 px-2 py-1.5 text-center font-semibold dark:border-zinc-700">
                  {c.name}<span className="block text-[11px] font-normal tabular-nums text-zinc-500 dark:text-zinc-400">weight {Math.round(c.weight * 100)}%</span>
                </th>
              ))}
              <th scope="col" className="border-b border-zinc-300 px-2 py-1.5 text-center font-semibold dark:border-zinc-700">Total</th>
            </tr>
          </thead>
          <tbody>
            {ordered.map((o) => {
              const win = o.id === winner.id;
              return (
                <tr key={o.id} className={win ? "bg-indigo-50 dark:bg-indigo-500/10" : ""}>
                  <th scope="row" className="border-b border-zinc-200 px-2 py-1.5 text-left font-medium dark:border-zinc-800">
                    {o.name}
                    {win && <span className="ml-2 rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Recommended</span>}
                    {o.description && <span className="block text-xs font-normal text-zinc-500 dark:text-zinc-400">{o.description}</span>}
                  </th>
                  {r.criteria.map((c) => (
                    <td key={c.id} className={`border-b border-zinc-200 px-2 py-1.5 text-center tabular-nums dark:border-zinc-800 ${scoreCls[o.cells[c.id].score]}`}>{o.cells[c.id].score}</td>
                  ))}
                  <td className="border-b border-zinc-200 px-2 py-1.5 text-center font-semibold tabular-nums dark:border-zinc-800">{o.total.toFixed(2)}<span className="block text-[11px] font-normal text-zinc-500">#{o.rank}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-medium text-zinc-600 dark:text-zinc-400">Why each score</summary>
          <div className="mt-2 space-y-3">
            {ordered.map((o) => (
              <section key={o.id}>
                <h5 className="font-semibold">{o.name}</h5>
                <ul className="mt-1 space-y-1 text-zinc-600 dark:text-zinc-300">
                  {r.criteria.map((c) => <li key={c.id}><span className="font-medium">{c.name} ({o.cells[c.id].score}):</span> {withCites(o.cells[c.id].rationale || "No rationale given.")}</li>)}
                </ul>
                {o.risks.length > 0 && <p className="mt-1 text-zinc-500 dark:text-zinc-400">Risks: {o.risks.join("; ")}</p>}
              </section>
            ))}
          </div>
        </details>
      </div>

      <div className={`${card} border-indigo-300 dark:border-indigo-500/40`}>
        <h4 className="mb-1 text-sm font-semibold">✅ Recommendation: {r.recommendation.title}</h4>
        <p className="text-sm leading-relaxed">{withCites(r.recommendation.rationale)}</p>
        <div className="mt-3"><Confidence c={r.recommendation.confidence} /></div>
        <h5 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Next steps</h5>
        <ol className="space-y-3">
          {r.nextSteps.map((s, i) => (
            <li key={i} className="flex gap-3 text-sm">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">{i + 1}</span>
              <div className="min-w-0">
                <p className="font-medium">{s.action} <span className={`ml-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${impactCls[s.impact]}`}>{s.impact} impact</span></p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Owner: {s.owner} · Due: {s.due}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <SourceList msgId="decision" sources={r.sources} open={srcOpen} onToggleOpen={() => setSrcOpen((o) => !o)} expanded={expanded} onToggleSource={toggle} />
    </div>
  );
}
