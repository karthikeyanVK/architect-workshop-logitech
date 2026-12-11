import type { AgentEvent } from "@/lib/agent/types";
import { missingConfig } from "@/lib/config";
import { loadPlaybook, runPlaybook } from "@/lib/playbook/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FIELD_LEN = 500;

function parseBody(body: unknown): { company_name: string; website: string; industry: string } | null {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return null;
  const { company_name, website, industry } = b;
  if (
    typeof company_name !== "string" || !company_name.trim() ||
    typeof website !== "string" || !website.trim() ||
    typeof industry !== "string" || !industry.trim()
  ) return null;
  if ([company_name, website, industry].some((v) => v.length > MAX_FIELD_LEN)) return null;
  return { company_name: company_name.trim(), website: website.trim(), industry: industry.trim() };
}

export async function POST(req: Request) {
  const missing = missingConfig();
  if (missing.length) return Response.json({ error: "Missing configuration", missing }, { status: 503 });

  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }

  const params = parseBody(body);
  if (!params) {
    return Response.json(
      { error: "Expected { company_name, website, industry } — all required, non-empty strings" },
      { status: 400 },
    );
  }

  let pb;
  try {
    pb = loadPlaybook();
  } catch (e) {
    return Response.json({ error: `Failed to load playbook: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }

  const agentEvents: { agent: string; outputs: Record<string, unknown> }[] = [];
  let report = "";

  try {
    for await (const ev of runPlaybook(pb, params, req.signal)) {
      const e = ev as AgentEvent;
      if (e.type === "agent_end") {
        agentEvents.push({ agent: e.agent, outputs: e.outputs });
      } else if (e.type === "text") {
        report += e.delta;
      } else if (e.type === "error") {
        return Response.json({ error: e.message }, { status: 500 });
      }
    }
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Playbook execution failed" }, { status: 500 });
  }

  return Response.json({ agents: agentEvents, report });
}
