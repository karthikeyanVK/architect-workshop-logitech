import "server-only";
import { loadConfig } from "../config";
import type { Span } from "@opentelemetry/api";
import { errMsg, makeLogger } from "../logger";
import { markError, withSpanGen } from "../obs/tracing";
import { AgentState, buildAgentGraph, NODE_STAGE } from "./graph";
import type { AgentEvent, ChatMessage, Route, Source, ToolContext } from "./types";

const CITE_RE = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

function friendly(e: unknown): string {
  const status = (e as { status?: number })?.status;
  if (status === 401 || status === 403) return "Azure OpenAI rejected the credentials. Check API_KEY / API_BASE.";
  if (status === 404) return "Azure OpenAI deployment not found. Check DEPLOYMENT_NAME / API_VERSION.";
  if (status === 429) return "Azure OpenAI is rate limiting requests. Try again in a moment.";
  return "The agent hit an unexpected error. See server logs.";
}

export const routeOf = (used: Set<"sql" | "rag">): Route =>
  used.has("sql") && used.has("rag") ? "SQL+RAG" : used.has("sql") ? "SQL" : used.has("rag") ? "RAG" : "DIRECT";

/** LangGraph plan -> execute -> reason loop (replans up to MAX_REPLANS). Yields NDJSON-ready events; never throws (errors become an `error` event). */
export const runAgent = (history: ChatMessage[], signal?: AbortSignal): AsyncGenerator<AgentEvent> =>
  withSpanGen("agent.run", { "agent.history_messages": history.length }, (span) => agentLoop(history, span, signal));

/** Root span `agent.run`: its traceId is the request id (`req` in logs). */
async function* agentLoop(history: ChatMessage[], span: Span, signal?: AbortSignal): AsyncGenerator<AgentEvent> {
  const cfg = loadConfig();
  const log = makeLogger(cfg.logLevel).child({ req: span.spanContext().traceId });
  const sources: Source[] = [];
  const ctx: ToolContext = {
    log,
    addSource(s) {
      const id = `S${sources.length + 1}`;
      sources.push({ ...s, id } as Source);
      return id;
    },
  };
  const used = new Set<"sql" | "rag">();
  const progress = { steps: 0 };
  let answer = "";

  try {
    const graph = buildAgentGraph({ cfg, log, ctx, signal, used, progress });
    const stream = await graph.stream(
      { history: history.slice(-cfg.agent.historyMessages) },
      { streamMode: ["custom", "updates"], signal },
    );
    let iteration = 0;
    for await (const [mode, payload] of stream) {
      if (mode === "custom") { yield payload as AgentEvent; continue; }
      // "updates": one entry per finished node, so stage "end" events mirror real node completion.
      for (const [node, delta] of Object.entries(payload as Record<string, Partial<typeof AgentState.State>>)) {
        const stage = NODE_STAGE[node];
        if (!stage) continue;
        if (delta.iteration !== undefined) iteration = delta.iteration;
        const replan = stage === "reasoning" && !delta.answer;
        if (replan) span.setAttribute("agent.replans", iteration + 1);
        yield { type: "stage", stage, status: "end", iteration, detail: delta.note, replan };
        if (delta.answer) { answer = delta.answer; yield { type: "text", delta: answer }; }
      }
    }

    const cited = new Set<string>();
    for (const m of answer.matchAll(CITE_RE)) for (const id of m[1].split(/[,;]\s*/)) cited.add(id.trim());
    if (sources.length) yield { type: "citations", items: sources.map((s) => ({ ...s, cited: cited.has(s.id) })) };
    span.setAttributes({ "agent.route": routeOf(used), "agent.steps": progress.steps, "agent.sources": sources.length });
    yield { type: "done", route: routeOf(used), steps: progress.steps };
  } catch (e) {
    if (signal?.aborted) { span.setAttribute("agent.aborted", true); return; }
    log.error("agent failed", { error: errMsg(e) });
    markError(span, errMsg(e));
    yield { type: "error", message: friendly(e) };
  }
}
