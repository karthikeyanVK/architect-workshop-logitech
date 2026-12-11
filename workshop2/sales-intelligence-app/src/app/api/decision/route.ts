import { loadConfig, missingConfig } from "@/lib/config";
import { errMsg, makeLogger } from "@/lib/logger";
import { cleanInput, runDecision } from "@/lib/decision/run";
import { DecisionError } from "@/lib/decision/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 400 bad input, 503 missing config or upstream unavailable (auth/quota/deployment), 502 the agent could not produce a usable matrix, 500 anything else. Details go to the log, not the client. */
export async function POST(req: Request) {
  const missing = missingConfig();
  if (missing.length) return Response.json({ error: "Missing configuration", missing }, { status: 503 });

  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const raw = (body ?? {}) as { question?: unknown; options?: unknown };
  let input;
  try {
    input = cleanInput({ question: raw.question as string, options: raw.options as string[] | undefined });
  } catch (e) {
    return Response.json({ error: e instanceof DecisionError ? e.message : "Invalid input" }, { status: 400 });
  }

  const log = makeLogger(loadConfig().logLevel).child({ route: "decision" });
  try {
    return Response.json(await runDecision(input, { signal: req.signal, log }));
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    log.error("decision failed", { error: errMsg(e) });
    if (e instanceof DecisionError && e.code === "invalid_input") return Response.json({ error: e.message }, { status: 400 });
    if (e instanceof DecisionError) return Response.json({ error: "The agent could not produce a reliable decision matrix. Try rephrasing the decision or naming the options." }, { status: 502 });
    const status = (e as { status?: number })?.status;
    if (status === 401 || status === 403 || status === 404 || status === 429) return Response.json({ error: "The language model service is unavailable. Try again shortly." }, { status: 503 });
    return Response.json({ error: "The decision run failed. See server logs." }, { status: 500 });
  }
}
