import "server-only";
import { loadConfig } from "../config";
import { errMsg, makeLogger } from "../logger";
import type { AgentEvent, ChatMessage, ToolContext } from "./types";
import { AsyncChannel, routeOf, runGraph } from "./graph";

export { routeOf };

function friendly(e: unknown): string {
  const status = (e as { status?: number })?.status;
  if (status === 401 || status === 403) return "Azure OpenAI rejected the credentials. Check API_KEY / API_BASE.";
  if (status === 404) return "Azure OpenAI deployment not found. Check DEPLOYMENT_NAME / API_VERSION.";
  if (status === 429) return "Azure OpenAI is rate limiting requests. Try again in a moment.";
  return "The agent hit an unexpected error. See server logs.";
}

/** LangGraph-based agent. Yields NDJSON-ready events; never throws. */
export async function* runAgent(history: ChatMessage[], signal?: AbortSignal): AsyncGenerator<AgentEvent> {
  const cfg = loadConfig();
  const log = makeLogger(cfg.logLevel).child({ req: crypto.randomUUID().slice(0, 8) });

  const channel = new AsyncChannel<AgentEvent>();

  const ctx: ToolContext = {
    log,
    addSource() { return ""; }, // overridden inside runGraph
  };

  runGraph(cfg, history, signal, channel.emit.bind(channel), ctx).then(
    ({ used, stepCount, sources }) => {
      if (sources.length) channel.emit({ type: "citations", items: sources });
      channel.emit({ type: "done", route: routeOf(used), steps: stepCount });
      channel.close();
    },
    (e) => {
      const aborted = signal?.aborted || (e as Error)?.name === "AbortError";
      if (!aborted) {
        log.error("agent failed", { error: errMsg(e) });
        channel.emit({ type: "error", message: friendly(e) });
      }
      channel.close();
    },
  );

  for await (const ev of channel) {
    yield ev;
  }
}
