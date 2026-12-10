import { missingConfig } from "@/lib/config";
import { MAX_QUESTION_CHARS, runDecision } from "@/lib/decision/run";
import { errMsg } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 400 bad input · 503 missing configuration · 422 analysis unusable · 500 failure (details stay in server logs). */
export async function POST(req: Request) {
  const missing = missingConfig();
  if (missing.length) return Response.json({ error: "Missing configuration", missing }, { status: 503 });

  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const q = (body as { question?: unknown })?.question;
  const question = typeof q === "string" ? q.trim() : "";
  if (!question || question.length > MAX_QUESTION_CHARS) {
    return Response.json({ error: `Expected { question } as a non-empty string (max ${MAX_QUESTION_CHARS} chars)` }, { status: 400 });
  }

  try {
    return Response.json(await runDecision(question, req.signal));
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    const msg = errMsg(e);
    console.error(JSON.stringify({ level: "error", msg: "decision request failed", error: msg }));
    // parseAnalysis errors are the model's fault, not a server fault: tell the user to rephrase.
    if (/fewer than 2/.test(msg)) return Response.json({ error: "Could not build a comparison from the available data. Name the account or deal and the options you are weighing." }, { status: 422 });
    return Response.json({ error: "Decision analysis failed. See server logs." }, { status: 500 });
  }
}
