import { missingConfig } from "@/lib/config";
import { errMsg } from "@/lib/logger";
import { loadPlaybook, runPlaybook, validateInput } from "@/lib/playbook/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PLAYBOOK_ID = "enterprise_sales_assessment";

/** 400 bad input · 503 missing configuration · 500 playbook/definition/agent failure (details stay in server logs). */
export async function POST(req: Request) {
  const missing = missingConfig();
  if (missing.length) return Response.json({ error: "Missing configuration", missing }, { status: 503 });

  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }

  try {
    const pb = loadPlaybook(PLAYBOOK_ID);
    const input = validateInput(pb, body);
    if (!input) return Response.json({ error: `Expected { ${pb.inputs.join(", ")} } as non-empty strings (max 200 chars each)` }, { status: 400 });

    const { agents, report } = await runPlaybook(pb, input, { signal: req.signal });
    return Response.json({ agents, report });
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    console.error(JSON.stringify({ level: "error", msg: "playbook request failed", error: errMsg(e) }));
    return Response.json({ error: "Playbook execution failed. See server logs." }, { status: 500 });
  }
}
