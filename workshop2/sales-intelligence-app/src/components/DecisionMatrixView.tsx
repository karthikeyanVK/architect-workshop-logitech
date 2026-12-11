"use client";
import { useCallback, useState } from "react";
import type { Source } from "@/lib/agent/types";
import type { ScoredDecisionMatrix } from "@/lib/decision/types";
import SourceList from "./SourceList";

const CONFIDENCE_STYLE: Record<"High" | "Medium" | "Low", string> = {
  High: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  Medium: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
  Low: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
};

interface Props {
  matrix: ScoredDecisionMatrix;
  sources: Source[];
  msgId: string;
}

export default function DecisionMatrixView({ matrix, sources, msgId }: Props) {
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleSource = useCallback((id: string) => {
    setExpanded((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }, []);

  const onCite = useCallback(
    (id: string) => {
      setSourcesOpen(true);
      setExpanded((p) => new Set(p).add(id));
      setTimeout(() => {
        const el = document.getElementById(`src-${msgId}-${id}`);
        if (!el) return;
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
        el.classList.remove("flash");
        void el.offsetWidth;
        el.classList.add("flash");
      }, 60);
    },
    [msgId],
  );

  const { options, criteria, winner, recommendation, reasoning, riskIfNotTaken, nextSteps, confidence, confidenceReason } = matrix;

  return (
    <div className="space-y-5">
      {/* Criteria Matrix */}
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Decision Matrix</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-700">
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Criterion</th>
                <th className="w-14 px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Wt.</th>
                {options.map((o) => (
                  <th
                    key={o.label}
                    className={`px-3 py-2 text-left font-semibold ${o.label === winner ? "text-violet-700 dark:text-violet-300" : "text-zinc-600 dark:text-zinc-400"}`}
                  >
                    {o.label === winner && <span className="mr-1" aria-hidden>★</span>}
                    {o.label}
                  </th>
                ))}
                <th className="w-20 px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {criteria.map((c, i) => (
                <tr key={i} className="border-b border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{c.label}</td>
                  <td className="px-3 py-2 text-xs text-zinc-500 dark:text-zinc-400">{(c.weight * 100).toFixed(0)}%</td>
                  {options.map((o) => (
                    <td key={o.label} className="px-3 py-2">
                      <span className="flex gap-0.5" aria-label={`${c.scores[o.label] ?? 3}/5`}>
                        {Array.from({ length: 5 }).map((_, j) => (
                          <span
                            key={j}
                            className={`inline-block h-2 w-2 rounded-full ${
                              j < (c.scores[o.label] ?? 3)
                                ? o.label === winner
                                  ? "bg-violet-500"
                                  : "bg-zinc-400 dark:bg-zinc-500"
                                : "bg-zinc-200 dark:bg-zinc-700"
                            }`}
                          />
                        ))}
                      </span>
                    </td>
                  ))}
                  <td className="px-3 py-2 text-xs">
                    {c.evidence && (
                      <button
                        type="button"
                        className="font-mono text-indigo-500 hover:underline"
                        onClick={() => {
                          const m = c.evidence.match(/S\d+/);
                          if (m) onCite(m[0]);
                        }}
                      >
                        {c.evidence}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {/* Totals row */}
              <tr className="bg-zinc-50 dark:bg-zinc-800/50">
                <td colSpan={2} className="px-3 py-2 font-semibold text-zinc-700 dark:text-zinc-300">Total weighted score</td>
                {options.map((o) => (
                  <td key={o.label} className="px-3 py-2">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        o.label === winner
                          ? "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300"
                          : "bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300"
                      }`}
                    >
                      {o.weightedTotal.toFixed(2)} / 5.00{o.label === winner && " ★"}
                    </span>
                  </td>
                ))}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Recommendation */}
      <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm dark:border-violet-800/50 dark:bg-violet-900/20">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <p className="font-semibold text-violet-800 dark:text-violet-200">Recommendation</p>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${CONFIDENCE_STYLE[confidence]}`}>
            {confidence} confidence
          </span>
        </div>
        <p className="text-zinc-700 dark:text-zinc-300">
          <strong>{recommendation}</strong> — {reasoning}
        </p>
        {confidenceReason && (
          <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">{confidenceReason}</p>
        )}
      </div>

      {/* Risk */}
      {riskIfNotTaken && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-zinc-700 dark:border-red-900/40 dark:bg-red-900/10 dark:text-zinc-300">
          <span className="font-semibold text-red-700 dark:text-red-400">Risk if not followed: </span>
          {riskIfNotTaken}
        </div>
      )}

      {/* Next Steps */}
      {nextSteps.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Next Steps</p>
          <ol className="space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
            {nextSteps.map((step, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 font-semibold text-zinc-400">{i + 1}.</span>
                <span>
                  <span className="font-semibold text-zinc-600 dark:text-zinc-300">[{step.owner}]</span>{" "}
                  {step.action}
                  {step.due && <span className="text-zinc-500 dark:text-zinc-400"> · {step.due}</span>}
                  {step.impact && <span className="text-zinc-500 dark:text-zinc-400"> · <em>{step.impact}</em></span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Sources */}
      <SourceList
        msgId={msgId}
        sources={sources}
        open={sourcesOpen}
        onToggleOpen={() => setSourcesOpen((o) => !o)}
        expanded={expanded}
        onToggleSource={toggleSource}
      />
    </div>
  );
}
