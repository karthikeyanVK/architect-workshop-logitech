"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import type { EvalRow, RunSummary } from "@/lib/evals/reports";

type Run = RunSummary & { flat: Record<string, number> };
interface Props { runs: Run[]; selectedId: string | null; rows: EvalRow[] }

const CMD = "npm run test:rerank -- --limit 5 --repeats 1";
const f3 = (v: unknown) => (typeof v === "number" ? v.toFixed(3) : "–");
const pct = (v: unknown) => (typeof v === "number" ? `${(v * 100).toFixed(1)}%` : "–");
const when = (ts: string) => (Number.isNaN(Date.parse(ts)) ? ts : new Date(ts).toLocaleString());
const card = "rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";
const input = "rounded-lg border border-zinc-300 bg-white px-2 py-1 text-sm focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-zinc-700 dark:bg-zinc-900";

const RAG_BARS: [string, string][] = [
  ["precision5", "P@5"], ["mrr", "MRR"], ["ndcg5", "NDCG@5"], ["contextPrecision", "Ctx precision"],
  ["contextRecall", "Ctx recall"], ["faithfulness", "Faithfulness"], ["answerRelevance", "Answer relevance"],
];
const LLM_BARS: [string, string][] = [
  ["correctness", "Correctness"], ["relevance", "Relevance"], ["faithfulness", "Faithfulness"],
  ["answerRelevance", "Answer relevance"], ["consistency", "Consistency"], ["format", "Format"], ["passRate", "Pass rate"],
];
const MODE_COLOR: Record<string, string> = { vector: "bg-zinc-400", hybrid: "bg-sky-500", "hybrid+rerank": "bg-indigo-600" };

function Bar({ label, value, color = "bg-indigo-600" }: { label: string; value: unknown; color?: string }) {
  const v = typeof value === "number" ? Math.max(0, Math.min(1, value)) : 0;
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-28 shrink-0 truncate text-zinc-500 dark:text-zinc-400">{label}</span>
      <div className="h-2.5 flex-1 rounded-full bg-zinc-100 dark:bg-zinc-800" role="img" aria-label={`${label} ${f3(value)}`}>
        <div className={`h-full rounded-full ${color}`} style={{ width: `${v * 100}%` }} />
      </div>
      <span className="w-12 text-right tabular-nums">{f3(value)}</span>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={card}>
      <div className="text-xs text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{sub}</div>}
    </div>
  );
}

type SortKey = "id" | "mode" | "type" | "score" | "latencyMs";

export default function EvalsDashboard({ runs, selectedId, rows }: Props) {
  const router = useRouter();
  const run = runs.find((r) => r.id === selectedId);
  const [cmpA, setCmpA] = useState(runs[1]?.id ?? runs[0]?.id ?? "");
  const [cmpB, setCmpB] = useState(runs[0]?.id ?? "");
  const [mode, setMode] = useState("all");
  const [type, setType] = useState("all");
  const [minScore, setMinScore] = useState(0);
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "score", dir: 1 });
  const [open, setOpen] = useState<string | null>(null);

  const modes = useMemo(() => [...new Set(rows.map((r) => r.mode))], [rows]);
  const types = useMemo(() => [...new Set(rows.filter((r) => mode === "all" || r.mode === mode).map((r) => r.type))].sort(), [rows, mode]);
  const shown = useMemo(() => {
    const out = rows.filter(
      (r) => (mode === "all" || r.mode === mode) && (type === "all" || r.type === type) && r.score >= minScore &&
        (status === "all" || (status === "pass") === r.pass),
    );
    const { key, dir } = sort;
    return out.sort((a, b) => (typeof a[key] === "number" ? (a[key] as number) - (b[key] as number) : String(a[key]).localeCompare(String(b[key]))) * dir);
  }, [rows, mode, type, minScore, status, sort]);

  const header = (
    <header className="flex flex-wrap items-center gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
      <Link href="/" className="rounded-lg px-2 py-1 text-sm text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300 dark:hover:bg-indigo-500/15">
        ← Chat
      </Link>
      <h1 className="text-lg font-semibold">Evaluation reports</h1>
      {run && (
        <label className="ml-auto flex items-center gap-2 text-sm">
          <span className="text-zinc-500">Run</span>
          <select className={input} value={run.id} onChange={(e) => router.push(`/evals?run=${encodeURIComponent(e.target.value)}`)}>
            {runs.map((r) => <option key={r.id} value={r.id}>{when(r.timestamp)}</option>)}
          </select>
        </label>
      )}
    </header>
  );

  if (!run)
    return (
      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        {header}
        <div className={`${card} mt-6 text-sm`}>
          <p className="font-medium">No evaluation reports yet.</p>
          <p className="mt-2 text-zinc-500 dark:text-zinc-400">Generate one from the app folder; it appears here on reload:</p>
          <pre className="mt-2 overflow-x-auto rounded-lg bg-zinc-100 p-3 text-xs dark:bg-zinc-800">{CMD}</pre>
        </div>
      </main>
    );

  const llm = run.llm as Record<string, unknown> | null;
  const ragModes = Object.entries(run.rag.modes);
  const best = ragModes.reduce<[string, number] | null>((b, [m, s]) => (typeof s.ndcg5 === "number" && (!b || s.ndcg5 > b[1]) ? [m, s.ndcg5] : b), null);
  const cfg = (run.meta.config ?? {}) as Record<string, unknown>;
  const a = runs.find((r) => r.id === cmpA);
  const b = runs.find((r) => r.id === cmpB);
  const cmpKeys = a && b ? [...new Set([...Object.keys(a.flat), ...Object.keys(b.flat)])].filter((k) => !/(\/n|Count|Calls|Ms\w*|costUsd)$/.test(k)).sort() : [];
  const th = (key: SortKey, label: string) => (
    <th scope="col" className="px-2 py-2 text-left font-medium" aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
      <button type="button" className="hover:text-indigo-600" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (-s.dir as 1 | -1) : 1 }))}>
        {label}{sort.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
      </button>
    </th>
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      {header}
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        Generated {when(run.timestamp)} · {String(run.meta.queryCount ?? "?")} retrieval queries · {String(run.meta.qaCount ?? 0)} QA items ·
        repeats {String(cfg.repeats ?? "-")}{cfg.skipLlm ? " · LLM skipped" : ""} · judge {String(cfg.judgeModel ?? "-")} · judge cost ${f3(run.meta.judgeCostUsd)}
      </p>
      {typeof run.meta.warning === "string" && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{run.meta.warning}</p>}

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="LLM pass rate" value={pct(llm?.passRate)} sub={llm ? `${String(llm.n)} items, ${String(llm.errorCount)} errors` : "skipped"} />
        <Stat label="Correctness" value={f3(llm?.correctness)} sub={`faithfulness ${f3(llm?.faithfulness)}`} />
        <Stat label="Best NDCG@5" value={f3(best?.[1])} sub={best?.[0]} />
        <Stat label="Agent latency p50" value={typeof llm?.latencyMsP50 === "number" ? `${(llm.latencyMsP50 / 1000).toFixed(1)} s` : "–"} sub={`citations valid ${pct(llm?.citationsValidRate)}`} />
      </section>

      <section aria-label="Charts" className="grid gap-3 md:grid-cols-2">
        <div className={card}>
          <h2 className="mb-3 text-sm font-semibold">Retrieval by mode</h2>
          <div className="mb-3 flex flex-wrap gap-3 text-xs">
            {ragModes.map(([m]) => <span key={m} className="flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${MODE_COLOR[m] ?? "bg-indigo-600"}`} />{m}</span>)}
          </div>
          <div className="space-y-3">
            {RAG_BARS.filter(([k]) => ragModes.some(([, s]) => typeof s[k] === "number")).map(([k, label]) => (
              <div key={k} className="space-y-1">
                <div className="text-xs font-medium">{label}</div>
                {ragModes.map(([m, s]) => <Bar key={m} label={m} value={s[k]} color={MODE_COLOR[m]} />)}
              </div>
            ))}
          </div>
        </div>
        <div className={card}>
          <h2 className="mb-3 text-sm font-semibold">Agent answer quality</h2>
          {llm ? (
            <div className="space-y-1.5">
              {LLM_BARS.map(([k, label]) => <Bar key={k} label={label} value={llm[k]} />)}
              <h3 className="pt-3 text-xs font-medium">Score by category</h3>
              {Object.entries((llm.byCategory ?? {}) as Record<string, { n: number; score: number }>).map(([c, v]) => <Bar key={c} label={`${c} (${v.n})`} value={v.score} color="bg-sky-500" />)}
            </div>
          ) : (
            <p className="text-sm text-zinc-500">LLM eval skipped for this run (--skip-llm).</p>
          )}
        </div>
      </section>

      <section aria-label="Run comparison" className={card}>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <h2 className="font-semibold">Compare runs</h2>
          <select aria-label="Baseline run" className={input} value={cmpA} onChange={(e) => setCmpA(e.target.value)}>
            {runs.map((r) => <option key={r.id} value={r.id}>{when(r.timestamp)}</option>)}
          </select>
          <span className="text-zinc-500">→</span>
          <select aria-label="Candidate run" className={input} value={cmpB} onChange={(e) => setCmpB(e.target.value)}>
            {runs.map((r) => <option key={r.id} value={r.id}>{when(r.timestamp)}</option>)}
          </select>
        </div>
        {runs.length < 2 ? (
          <p className="text-sm text-zinc-500">Only one run so far; run the eval again to compare.</p>
        ) : (
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-xs text-zinc-500 dark:bg-zinc-900">
                <tr><th className="px-2 py-1 text-left">Metric</th><th className="px-2 py-1 text-right">Baseline</th><th className="px-2 py-1 text-right">Candidate</th><th className="px-2 py-1 text-right">Δ</th></tr>
              </thead>
              <tbody>
                {cmpKeys.map((k) => {
                  const d = a!.flat[k] !== undefined && b!.flat[k] !== undefined ? b!.flat[k] - a!.flat[k] : undefined;
                  return (
                    <tr key={k} className="border-t border-zinc-100 dark:border-zinc-800">
                      <td className="px-2 py-1 font-mono text-xs">{k}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{f3(a!.flat[k])}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{f3(b!.flat[k])}</td>
                      <td className={`px-2 py-1 text-right tabular-nums ${d === undefined || Math.abs(d) < 1e-9 ? "" : d > 0 ? "text-emerald-600" : "text-red-600"}`}>
                        {d === undefined ? "–" : `${d > 0 ? "+" : ""}${d.toFixed(3)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="Results" className={card}>
        <div className="mb-3 flex flex-wrap items-end gap-3 text-sm">
          <h2 className="mr-auto font-semibold">Results <span className="font-normal text-zinc-500">({shown.length}/{rows.length})</span></h2>
          <label className="flex flex-col gap-1 text-xs">Mode
            <select className={input} value={mode} onChange={(e) => { setMode(e.target.value); setType("all"); }}>
              <option value="all">All</option>{modes.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">Type / category
            <select className={input} value={type} onChange={(e) => setType(e.target.value)}>
              <option value="all">All</option>{types.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs">Min score {minScore.toFixed(2)}
            <input type="range" min={0} max={1} step={0.05} value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className="accent-indigo-600" />
          </label>
          <label className="flex flex-col gap-1 text-xs">Status
            <select className={input} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">All</option><option value="pass">Pass</option><option value="fail">Fail</option>
            </select>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>{th("id", "ID")}{th("mode", "Mode")}{th("type", "Type")}<th scope="col" className="px-2 py-2 text-left font-medium">Question</th>{th("score", "Score")}<th scope="col" className="px-2 py-2 text-left font-medium">Status</th>{th("latencyMs", "Latency")}</tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <Fragment key={r.key}>
                  <tr className="cursor-pointer border-t border-zinc-100 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/50" onClick={() => setOpen(open === r.key ? null : r.key)}>
                    <td className="px-2 py-1.5 font-mono text-xs">
                      <button type="button" aria-expanded={open === r.key} className="focus-visible:outline-2 focus-visible:outline-indigo-500">{open === r.key ? "▾" : "▸"} {r.id}</button>
                    </td>
                    <td className="px-2 py-1.5 text-xs">{r.mode}</td>
                    <td className="px-2 py-1.5 text-xs">{r.type}</td>
                    <td className="max-w-md truncate px-2 py-1.5" title={r.question}>{r.question}</td>
                    <td className="px-2 py-1.5 tabular-nums">{f3(r.score)}</td>
                    <td className="px-2 py-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.pass ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300"}`}>{r.pass ? "pass" : "fail"}</span>
                    </td>
                    <td className="px-2 py-1.5 text-xs tabular-nums">{(r.latencyMs / 1000).toFixed(1)} s</td>
                  </tr>
                  {open === r.key && (
                    <tr className="bg-zinc-50 dark:bg-zinc-800/40">
                      <td colSpan={7} className="space-y-2 px-3 py-3 text-xs">
                        <p><span className="font-semibold">Question:</span> {r.question}</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {Object.entries(r.metrics).map(([k, v]) => <span key={k}>{k}: <span className="tabular-nums">{f3(v)}</span></span>)}
                          {r.route && <span>route: {r.route}</span>}
                        </div>
                        {r.error && <p className="text-red-600">Error: {r.error}</p>}
                        {r.answer && <div><p className="font-semibold">Answer</p><pre className="mt-1 whitespace-pre-wrap font-sans">{r.answer}</pre></div>}
                        {r.expected && <p><span className="font-semibold">Expected:</span> {r.expected}</p>}
                        {r.rationale && <p><span className="font-semibold">Judge rationale:</span> {r.rationale}</p>}
                        {r.retrieved.length > 0 && <p><span className="font-semibold">Retrieved:</span> <span className="font-mono">{r.retrieved.join(", ")}</span></p>}
                        {r.relevant.length > 0 && <p><span className="font-semibold">Relevant (ground truth):</span> <span className="font-mono">{r.relevant.join(", ")}</span></p>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="py-6 text-center text-sm text-zinc-500">No results match these filters.</p>}
        </div>
      </section>
    </main>
  );
}
