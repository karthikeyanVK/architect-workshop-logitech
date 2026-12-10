"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { HealthBanner, HealthDot, useHealth } from "@/components/HealthBanner";
import type { Aggregate, Prices, SpanRecord, TraceSummary } from "@/lib/obs/store";

interface Overview { summary: Aggregate; traces: TraceSummary[]; prices: Prices }
type TreeSpan = SpanRecord & { depth: number };

const POLL_MS = 5000;
const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10_000 ? 0 : 1)} s` : `${Math.round(ms)} ms`);
const fmtUsd = (n: number) => `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2)}`;
const fmtInt = (n: number) => n.toLocaleString();
const time = (ms: number) => new Date(ms).toLocaleTimeString();

const STATUS_STYLE: Record<string, string> = {
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  error: "bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300",
  running: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
};
const BAR: Record<string, string> = { ok: "bg-indigo-500", error: "bg-red-500", running: "bg-amber-400" };
const card = "rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={card}>
      <p className="text-xs text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{sub}</p>}
    </div>
  );
}

/** Vertical bars, oldest -> newest. No chart library: flex + percentage heights. */
function Bars({ title, items, value, label, color }: {
  title: string; items: TraceSummary[]; value: (t: TraceSummary) => number; label: (t: TraceSummary) => string; color: (t: TraceSummary) => string;
}) {
  const max = Math.max(1, ...items.map(value));
  return (
    <figure className={card}>
      <figcaption className="text-sm font-medium">{title}</figcaption>
      {items.length === 0 ? (
        <p className="mt-6 text-xs text-zinc-500">No data yet.</p>
      ) : (
        <div className="mt-3 flex h-32 items-end gap-1" role="img" aria-label={`${title}, last ${items.length} requests`}>
          {items.map((t) => (
            <div key={t.traceId} title={`${time(t.start)} · ${label(t)}`} className={`min-w-[3px] flex-1 rounded-t ${color(t)}`} style={{ height: `${Math.max(2, (value(t) / max) * 100)}%` }} />
          ))}
        </div>
      )}
      <p className="mt-1 text-right text-[11px] text-zinc-500">max {items.length ? label(items.reduce((a, b) => (value(b) > value(a) ? b : a))) : "–"}</p>
    </figure>
  );
}

function Waterfall({ spans }: { spans: TreeSpan[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const t0 = Math.min(...spans.map((s) => s.start));
  const total = Math.max(1, ...spans.map((s) => s.start + s.durationMs - t0));
  return (
    <ul className="divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
      {spans.map((s) => (
        <li key={s.spanId}>
          <button
            type="button"
            aria-expanded={open === s.spanId}
            onClick={() => setOpen(open === s.spanId ? null : s.spanId)}
            className="grid w-full grid-cols-[minmax(10rem,16rem)_1fr_4.5rem] items-center gap-2 px-2 py-1.5 text-left hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-zinc-800/60"
          >
            <span className="truncate font-mono" style={{ paddingLeft: `${s.depth * 0.9}rem` }}>
              {s.status === "error" && <span className="mr-1 text-red-600" aria-label="error">●</span>}
              {s.name}
            </span>
            <span className="relative h-3 rounded bg-zinc-100 dark:bg-zinc-800">
              <span
                className={`absolute inset-y-0 rounded ${s.status === "error" ? "bg-red-500" : s.name.startsWith("llm.") ? "bg-indigo-500" : s.name.startsWith("node.") ? "bg-indigo-300 dark:bg-indigo-400/60" : "bg-emerald-500"}`}
                style={{ left: `${((s.start - t0) / total) * 100}%`, width: `${Math.max(0.4, (s.durationMs / total) * 100)}%` }}
              />
            </span>
            <span className="text-right tabular-nums text-zinc-600 dark:text-zinc-400">{fmtMs(s.durationMs)}</span>
          </button>
          {open === s.spanId && (
            <dl className="grid grid-cols-[minmax(8rem,14rem)_1fr] gap-x-3 gap-y-0.5 bg-zinc-50 px-4 py-2 font-mono dark:bg-zinc-800/40">
              {s.error && (<><dt className="text-red-600">error</dt><dd className="break-all text-red-600">{s.error}</dd></>)}
              {Object.entries(s.attrs).map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-zinc-500">{k}</dt><dd className="break-all">{String(v)}</dd></div>
              ))}
              <dt className="text-zinc-500">span_id</dt><dd>{s.spanId}</dd>
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function ObservabilityPage() {
  const { health, failed } = useHealth();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<TreeSpan[] | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/observability", { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setData((await r.json()) as Overview);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  const sel = data?.traces.find((t) => t.traceId === selected);
  const selSpans = sel?.spans; // re-fetch detail when a running trace gains spans

  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    let live = true;
    fetch(`/api/observability?trace=${selected}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ spans: TreeSpan[] }>) : Promise.reject()))
      .then((d) => live && setDetail(d.spans))
      .catch(() => live && setDetail([]));
    return () => { live = false; };
  }, [selected, selSpans]);

  const s = data?.summary;
  const recent = (data?.traces ?? []).slice(0, 30).reverse();

  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <HealthBanner health={health} failed={failed} />
      <header className="flex flex-wrap items-center gap-3 border-b border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <Link href="/" className="rounded-lg px-2 py-1 text-sm text-indigo-600 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300 dark:hover:bg-indigo-500/10">
          ← Chat
        </Link>
        <h1 className="text-base font-semibold">Observability</h1>
        <span className="ml-auto flex items-center gap-3 text-xs text-zinc-500">
          <HealthDot health={health} failed={failed} />
          {error ? <span className="text-red-600">Could not load /api/observability</span> : <span>Refreshes every {POLL_MS / 1000}s</span>}
        </span>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 p-4">
        <section aria-label="Summary" className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="Requests" value={s ? fmtInt(s.count) : "–"} sub={s?.running ? `${s.running} running` : "in memory, this process"} />
          <Stat label="Error rate" value={s ? `${(s.errorRate * 100).toFixed(1)}%` : "–"} sub={s ? `${s.byStatus.error ?? 0} failed` : undefined} />
          <Stat label="Latency p50 / p95" value={s ? fmtMs(s.p50Ms) : "–"} sub={s ? `p95 ${fmtMs(s.p95Ms)}` : undefined} />
          <Stat label="Tokens" value={s ? fmtInt(s.inputTokens + s.outputTokens) : "–"} sub={s ? `${fmtInt(s.inputTokens)} in · ${fmtInt(s.outputTokens)} out` : undefined} />
          <Stat
            label="Est. cost"
            value={s ? fmtUsd(s.cost) : "–"}
            sub={data ? `$${data.prices.inputPer1K}/$${data.prices.outputPer1K} per 1K · rerank $${data.prices.rerankPerCall}` : undefined}
          />
        </section>

        <section aria-label="Charts" className="grid gap-3 md:grid-cols-3">
          <Bars title="Request latency" items={recent} value={(t) => t.durationMs} label={(t) => fmtMs(t.durationMs)} color={(t) => BAR[t.status]} />
          <Bars title="Tokens per request" items={recent} value={(t) => t.inputTokens + t.outputTokens} label={(t) => `${fmtInt(t.inputTokens + t.outputTokens)} tokens`} color={() => "bg-indigo-400"} />
          <div className={card}>
            <p className="text-sm font-medium">Agent status</p>
            <div className="mt-2"><HealthDot health={health} failed={failed} /></div>
            <p className="mt-3 text-xs text-zinc-500">Recent run outcomes (oldest → newest)</p>
            <div className="mt-1 flex flex-wrap gap-1">
              {recent.length === 0 && <span className="text-xs text-zinc-500">No runs yet.</span>}
              {recent.map((t) => (
                <button
                  key={t.traceId}
                  type="button"
                  onClick={() => setSelected(t.traceId)}
                  title={`${time(t.start)} · ${t.status}${t.error ? ` · ${t.error}` : ""}`}
                  aria-label={`Open trace from ${time(t.start)}, ${t.status}`}
                  className={`h-4 w-4 rounded-sm ${BAR[t.status]} focus-visible:outline-2 focus-visible:outline-indigo-500`}
                />
              ))}
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              {Object.entries(s?.byStatus ?? {}).map(([k, v]) => `${v} ${k}`).join(" · ") || "–"}
            </p>
          </div>
        </section>

        <section aria-label="Operation latency" className={card}>
          <h2 className="text-sm font-medium">Latency by operation (nodes, LLM, tools, SQL, retrieval)</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead className="text-left text-zinc-500">
                <tr><th className="py-1 font-medium">Operation</th><th className="text-right font-medium">Count</th><th className="text-right font-medium">Errors</th><th className="text-right font-medium">Avg</th><th className="text-right font-medium">p50</th><th className="text-right font-medium">p95</th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(s?.ops ?? []).map((o) => (
                  <tr key={o.name}>
                    <td className="py-1 font-mono">{o.name}</td><td className="text-right">{o.count}</td>
                    <td className={`text-right ${o.errors ? "text-red-600" : ""}`}>{o.errors}</td>
                    <td className="text-right">{fmtMs(o.avgMs)}</td><td className="text-right">{fmtMs(o.p50Ms)}</td><td className="text-right">{fmtMs(o.p95Ms)}</td>
                  </tr>
                ))}
                {!s?.ops.length && <tr><td colSpan={6} className="py-3 text-zinc-500">No spans yet. Ask the agent something in Chat.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-label="Traces" className={card}>
          <h2 className="text-sm font-medium">Traces</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead className="text-left text-zinc-500">
                <tr>
                  <th className="py-1 font-medium">Time</th><th className="font-medium">Request</th><th className="font-medium">Route</th><th className="font-medium">Status</th>
                  <th className="text-right font-medium">Duration</th><th className="text-right font-medium">LLM</th><th className="text-right font-medium">Tools</th>
                  <th className="text-right font-medium">Tokens</th><th className="text-right font-medium">Cost</th><th className="text-right font-medium">Retries</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(data?.traces ?? []).map((t) => (
                  <tr key={t.traceId} className={t.traceId === selected ? "bg-indigo-50 dark:bg-indigo-500/10" : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"}>
                    <td className="py-1">{time(t.start)}</td>
                    <td>
                      <button type="button" onClick={() => setSelected(t.traceId === selected ? null : t.traceId)} className="font-mono text-indigo-600 hover:underline focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300">
                        {t.name} · {t.traceId.slice(0, 8)}
                      </button>
                    </td>
                    <td>{t.route ?? "–"}</td>
                    <td><span className={`rounded px-1.5 py-0.5 ${STATUS_STYLE[t.status]}`}>{t.status}</span></td>
                    <td className="text-right">{fmtMs(t.durationMs)}</td>
                    <td className="text-right">{t.llmCalls}</td>
                    <td className="text-right">{t.toolCalls}</td>
                    <td className="text-right">{fmtInt(t.inputTokens + t.outputTokens)}</td>
                    <td className="text-right">{fmtUsd(t.cost)}</td>
                    <td className="text-right">{t.replans}</td>
                  </tr>
                ))}
                {!data?.traces.length && <tr><td colSpan={10} className="py-3 text-zinc-500">No traces yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        {selected && (
          <section aria-label="Trace detail" className={card}>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 className="text-sm font-medium">Trace <span className="font-mono">{selected}</span></h2>
              {sel && (
                <span className="text-xs text-zinc-500">
                  {fmtMs(sel.durationMs)} · {sel.spans} spans · SQL {sel.sqlCalls} · RAG {sel.ragCalls} · rerank calls {sel.rerankCalls} · {fmtUsd(sel.cost)}
                  {sel.error && <span className="text-red-600"> · {sel.error}</span>}
                </span>
              )}
              <button type="button" onClick={() => setSelected(null)} className="ml-auto rounded px-2 py-0.5 text-xs text-zinc-500 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-zinc-800">
                Close
              </button>
            </div>
            <div className="mt-2">
              {!detail ? <p className="text-xs text-zinc-500">Loading…</p> : detail.length ? <Waterfall spans={detail} /> : <p className="text-xs text-zinc-500">Trace not found (evicted).</p>}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
