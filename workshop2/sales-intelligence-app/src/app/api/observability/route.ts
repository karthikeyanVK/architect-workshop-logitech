import { aggregate, pricesFromEnv, spanTree } from "@/lib/obs/store";
import { traceBuffer } from "@/lib/obs/tracing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LIST = 100;

/** GET -> { summary, traces, prices }; GET ?trace=<id> -> { traceId, spans } (depth-first, for a waterfall). In-memory, this process only. */
export function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("trace");
  if (id !== null) {
    const spans = /^[0-9a-f]{32}$/.test(id) ? traceBuffer().get(id) : undefined;
    if (!spans) return Response.json({ error: "Trace not found (it may have been evicted)" }, { status: 404 });
    return Response.json({ traceId: id, spans: spanTree(spans) }, { headers: { "Cache-Control": "no-store" } });
  }
  const prices = pricesFromEnv();
  const { summary, traces } = aggregate(traceBuffer().all(), prices);
  return Response.json({ summary, traces: traces.slice(0, MAX_LIST), prices }, { headers: { "Cache-Control": "no-store" } });
}
