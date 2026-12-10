import "server-only";
import { runAgent } from "../agent/run";
import type { AgentEvent, ChatMessage } from "../agent/types";
import { errMsg } from "../logger";
import { routeMessage } from "./router";
import { loadPlaybook, PlaybookError, runPlaybook, type PlaybookResult } from "./run";

export interface ChatDeps {
  route: typeof routeMessage;
  load: typeof loadPlaybook;
  run: typeof runPlaybook;
  agent: typeof runAgent;
}
const defaults: ChatDeps = { route: routeMessage, load: loadPlaybook, run: runPlaybook, agent: runAgent };

const CITE_RE = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

function friendly(e: unknown): string {
  if (e instanceof PlaybookError) return e.message;
  const status = (e as { status?: number })?.status;
  if (status === 401 || status === 403) return "Azure OpenAI rejected the credentials. Check API_KEY / API_BASE.";
  if (status === 404) return "Azure OpenAI deployment not found. Check DEPLOYMENT_NAME / API_VERSION.";
  if (status === 429) return "Azure OpenAI is rate limiting requests. Try again in a moment.";
  return "The playbook hit an unexpected error. See server logs.";
}

/**
 * Thin wrapper in front of the agent: a message that matches a playbook trigger runs the playbook and
 * streams its agent_start/agent_end events; anything else goes to the normal agent untouched.
 */
export async function* chatEvents(messages: ChatMessage[], signal?: AbortSignal, deps: ChatDeps = defaults): AsyncGenerator<AgentEvent> {
  const text = messages[messages.length - 1]?.content ?? "";
  let route;
  try {
    route = await deps.route(text);
  } catch (e) {
    // A broken playbook or routing bug must not take the whole chat down: log and answer normally.
    console.warn(JSON.stringify({ level: "warn", msg: "playbook routing failed; using agent", error: errMsg(e) }));
    route = { kind: "none" as const };
  }

  if (route.kind === "none") return yield* deps.agent(messages, signal);

  if (route.kind === "incomplete") {
    yield { type: "text", delta: `I can run the **${route.id}** playbook, but I still need: ${route.missing.join(", ")}. For example: "Run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing."` };
    yield { type: "done", route: "DIRECT", steps: 0 };
    return;
  }

  // Bridge runPlaybook's emit() callback into this generator.
  const queue: AgentEvent[] = [];
  let wake: (() => void) | undefined;
  let settled: { ok: true; r: PlaybookResult } | { ok: false; e: unknown } | undefined;
  const { id, input } = route;
  Promise.resolve().then(() => deps.run(deps.load(id), input, { emit: (ev) => { queue.push(ev); wake?.(); }, signal })).then(
    (r) => { settled = { ok: true, r }; wake?.(); },
    (e) => { settled = { ok: false, e }; wake?.(); },
  );
  for (;;) {
    while (queue.length) yield queue.shift()!;
    if (settled) break;
    await new Promise<void>((res) => { wake = res; });
  }

  if (!settled.ok) {
    if (signal?.aborted) return;
    console.error(JSON.stringify({ level: "error", msg: "playbook failed", error: errMsg(settled.e) }));
    yield { type: "error", message: friendly(settled.e) };
    return;
  }
  const { r } = settled;
  yield { type: "text", delta: r.report };
  const cited = new Set<string>();
  for (const m of r.report.matchAll(CITE_RE)) for (const id of m[1].split(/[,;]\s*/)) cited.add(id.trim());
  if (r.sources.length) yield { type: "citations", items: r.sources.map((s) => ({ ...s, cited: cited.has(s.id) })) };
  yield { type: "done", route: "PLAYBOOK", steps: r.agents.length };
}
