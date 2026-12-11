import { missingConfig } from "@/lib/config";
import type { DecisionEvent } from "@/lib/decision/run";
import { runDecision } from "@/lib/decision/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_QUESTION_LEN = 2000;

function parseBody(body: unknown): { question: string } | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return null;
  const { question } = b;
  if (typeof question !== "string" || !question.trim() || question.length > MAX_QUESTION_LEN) return null;
  return { question: question.trim() };
}

export async function POST(req: Request) {
  const missing = missingConfig();
  if (missing.length) return Response.json({ error: "Missing configuration", missing }, { status: 503 });

  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }

  const params = parseBody(body);
  if (!params) {
    return Response.json(
      { error: `Expected { question: string } (max ${MAX_QUESTION_LEN} chars, non-empty)` },
      { status: 400 },
    );
  }

  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enqueue = (ev: DecisionEvent) => controller.enqueue(enc.encode(`${JSON.stringify(ev)}\n`));
      try {
        for await (const ev of runDecision(params.question, req.signal)) enqueue(ev);
      } catch {
        /* client disconnected */
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
