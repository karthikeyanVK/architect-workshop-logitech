import type { Metadata } from "next";
import EvalsDashboard from "@/components/EvalsDashboard";
import { flattenMetrics, listRuns, loadRows } from "@/lib/evals/reports";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Evaluation · Sales Intelligence" };

export default async function EvalsPage({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const { run } = await searchParams;
  const runs = listRuns();
  const selected = runs.find((r) => r.id === run) ?? runs[0];
  return (
    <EvalsDashboard
      runs={runs.map((r) => ({ ...r, flat: flattenMetrics(r) }))}
      selectedId={selected?.id ?? null}
      rows={selected ? loadRows(selected.id) : []}
    />
  );
}
