import "server-only";
import { Annotation, END, START, StateGraph, type LangGraphRunnableConfig } from "@langchain/langgraph";
import type OpenAI from "openai";
import type { Config } from "../config";
import type { Logger } from "../logger";
import { llmAttrs, setUsage, tracedChat, withSpan } from "../obs/tracing";
import { getOpenAI } from "../openai";
import { executeTool, openAiTools, toolKind } from "../tools";
import { buildSystemPrompt } from "./prompt";
import type { AgentEvent, ChatMessage, Stage, ToolContext } from "./types";

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export const MAX_REPLANS = 2;
const MAX_TASKS = 6;
const TOOL_MSG_MAX = 24_000;
const PREVIEW_MAX = 700;

const last = <T>(init: T) => Annotation<T>({ reducer: (_, b) => b, default: () => init });

/** Shared state flowing plan -> execute -> reason (-> plan again when reasoning finds gaps). */
export const AgentState = Annotation.Root({
  history: last<ChatMessage[]>([]),
  tasks: last<string[]>([]),
  transcript: Annotation<Msg[]>({ reducer: (a, b) => a.concat(b), default: () => [] }), // assistant tool calls + tool results, across passes
  iteration: last(0),
  gaps: last(""), // set by reasoning when evidence is insufficient; consumed by the next planning pass
  answer: last(""), // set only by the final reasoning pass; ends the graph
  note: last(""), // one-line summary of the node that just ran, shown in the UI
});
type State = typeof AgentState.State;

export interface GraphDeps {
  cfg: Config;
  log: Logger;
  ctx: ToolContext;
  signal?: AbortSignal;
  used: Set<"sql" | "rag">;
  progress: { steps: number };
}

const STAGE_NOTE: Record<Stage, string> = {
  planning: `## Current stage: PLANNING
Break the user's latest question into the minimal ordered list of analytical tasks needed to answer it. Each task is one short sentence naming the data to fetch and the source (SQL tool or knowledge base). Use [] when no data is needed (chit-chat, questions about your abilities). At most ${MAX_TASKS} tasks.
Reply with JSON only: {"tasks": ["..."]}`,
  execution: `## Current stage: EXECUTION
Carry out the plan with tools. Call the tools needed for every task (parallel when independent). Do not write any text; the next stage writes the answer.`,
  reasoning: `## Current stage: REASONING
Evaluate the evidence gathered by the tool calls above. Reply with JSON only: {"sufficient": boolean, "gaps": string, "answer": string}
- sufficient=false only when essential data is missing or a query failed and another query or tool could fix it. Then gaps = what is missing and what to fetch, and answer = "".
- Otherwise sufficient=true, gaps = "", and answer = the final markdown answer. Follow every Citations, Tool Rules and Style rule above (the no-information rule overrides the structure below). When the question calls for judgement, state the key findings, the risks, the opportunities in priority order and concrete recommended actions, all grounded in the evidence.`,
};

const FINAL_PASS = "\nThis is the last pass: sufficient MUST be true. Answer with what was retrieved and state what is missing.";

const parseJson = (s: string | null | undefined): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(s ?? "");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const safeParse = (s: string): unknown => {
  try { return JSON.parse(s || "{}"); } catch { return s; }
};

export function buildAgentGraph({ cfg, log, ctx, signal, used, progress }: GraphDeps) {
  const system = (stage: Stage, extra = ""): Msg => ({ role: "system", content: `${buildSystemPrompt(cfg)}\n\n${STAGE_NOTE[stage]}${extra}` });
  const emit = (c: LangGraphRunnableConfig, ev: AgentEvent) => c.writer?.(ev);

  async function json(messages: Msg[]): Promise<{ raw: string; parsed: Record<string, unknown> | null }> {
    const res = await tracedChat(cfg.openai.chatDeployment, () =>
      getOpenAI().chat.completions.create(
        { model: cfg.openai.chatDeployment, messages, tools: openAiTools(), tool_choice: "none", response_format: { type: "json_object" }, temperature: 0.2 },
        { signal },
      ),
    );
    const raw = res.choices[0]?.message?.content ?? "";
    return { raw, parsed: parseJson(raw) };
  }

  async function plan(s: State, c: LangGraphRunnableConfig): Promise<Partial<State>> {
    const iteration = s.gaps ? s.iteration + 1 : 0;
    emit(c, { type: "stage", stage: "planning", status: "start", iteration });
    const replan = s.gaps ? `\n\nThe previous plan was:\n${s.tasks.map((t) => `- ${t}`).join("\n")}\nReasoning found these gaps; plan only the tasks that close them:\n${s.gaps}` : "";
    const { parsed } = await json([system("planning", replan), ...s.history]);
    const raw = Array.isArray(parsed?.tasks) ? (parsed.tasks as unknown[]) : null;
    // Unparseable plan: fall back to one task for the question itself rather than failing the turn.
    const tasks = raw ? raw.filter((t): t is string => typeof t === "string" && !!t.trim()).slice(0, MAX_TASKS) : ["Answer the user's latest question using the available tools."];
    return { tasks, iteration, note: tasks.length ? `${tasks.length} task${tasks.length === 1 ? "" : "s"}` : "no data needed" };
  }

  async function execute(s: State, c: LangGraphRunnableConfig): Promise<Partial<State>> {
    emit(c, { type: "stage", stage: "execution", status: "start", iteration: s.iteration });
    const planText = `\n\nPlan:\n${s.tasks.map((t, i) => `${i + 1}. ${t}`).join("\n")}`;
    const msgs: Msg[] = [system("execution", planText), ...s.history, ...s.transcript];
    const fresh: Msg[] = [];
    let calls = 0;

    for (let i = 0; i < cfg.agent.maxSteps; i++) {
      progress.steps++;
      emit(c, { type: "step", step: progress.steps });
      const batch = await withSpan("llm.chat", llmAttrs(cfg.openai.chatDeployment, true), async (span) => {
        const stream = await getOpenAI().chat.completions.create(
          // include_usage: the final chunk carries token usage (choices: []), read null-safe below.
          { model: cfg.openai.chatDeployment, messages: msgs, tools: openAiTools(), tool_choice: "auto", stream: true, stream_options: { include_usage: true }, temperature: 0.2 },
          { signal },
        );
        const batch: { id: string; name: string; args: string }[] = [];
        for await (const chunk of stream) {
          setUsage(span, chunk.usage);
          for (const tc of chunk.choices[0]?.delta?.tool_calls ?? []) {
            const b = (batch[tc.index] ??= { id: "", name: "", args: "" });
            if (tc.id) b.id = tc.id;
            if (tc.function?.name) b.name += tc.function.name;
            if (tc.function?.arguments) b.args += tc.function.arguments;
          }
        }
        span.setAttribute("llm.tool_calls", batch.filter(Boolean).length);
        return batch;
      });
      const toolCalls = batch.filter(Boolean);
      if (!toolCalls.length) break;

      const assistant: Msg = {
        role: "assistant",
        content: null,
        tool_calls: toolCalls.map((t) => ({ id: t.id, type: "function" as const, function: { name: t.name, arguments: t.args } })),
      };
      msgs.push(assistant);
      fresh.push(assistant);
      for (const t of toolCalls) emit(c, { type: "tool_start", id: t.id, name: t.name, args: safeParse(t.args) });

      // Per-call ctx records which source ids each call produced, so every tool result can say exactly how to cite it.
      const citeIds: string[][] = toolCalls.map(() => []);
      const results = await Promise.all(
        toolCalls.map((t, k) => executeTool(t.name, t.args, { ...ctx, addSource: (src) => { const id = ctx.addSource(src); citeIds[k].push(id); return id; } })),
      );
      toolCalls.forEach((t, k) => {
        const { result, ms, args } = results[k];
        calls++;
        const kind = toolKind(t.name);
        if (kind && result.ok) used.add(kind);
        log.info("tool", { tool: t.name, ms, ok: result.ok, rowCount: result.rowCount, truncated: result.truncated, args });
        const cite_with = citeIds[k].map((id) => `[${id}]`).join("");
        const payload = JSON.stringify(
          result.ok ? { ok: true, cite_with, truncated: result.truncated ?? false, data: result.data } : { ok: false, error: result.error },
        );
        const tool: Msg = { role: "tool", tool_call_id: t.id, content: payload.length > TOOL_MSG_MAX ? `${payload.slice(0, TOOL_MSG_MAX)}…[truncated]` : payload };
        msgs.push(tool);
        fresh.push(tool);
        emit(c, {
          type: "tool_end", id: t.id, name: t.name, ok: result.ok, ms, rowCount: result.rowCount, truncated: result.truncated, error: result.error,
          preview: (result.ok ? JSON.stringify(result.data) : result.error ?? "").slice(0, PREVIEW_MAX),
        });
      });
    }
    return { transcript: fresh, note: `${calls} tool call${calls === 1 ? "" : "s"}` };
  }

  async function reason(s: State, c: LangGraphRunnableConfig): Promise<Partial<State>> {
    emit(c, { type: "stage", stage: "reasoning", status: "start", iteration: s.iteration });
    const lastPass = s.iteration >= MAX_REPLANS;
    const { raw, parsed } = await json([system("reasoning", lastPass ? FINAL_PASS : ""), ...s.history, ...s.transcript]);
    const gaps = typeof parsed?.gaps === "string" ? parsed.gaps.trim() : "";
    if (parsed?.sufficient === false && gaps && !lastPass) return { gaps, note: gaps };
    const answer = (typeof parsed?.answer === "string" && parsed.answer.trim()) || (parsed ? "" : raw.trim()) || "I could not produce an answer from the retrieved data.";
    return { gaps: "", answer, note: "answer ready" };
  }

  /** `node.<name>` span per graph node: iteration, replan (= retry of planning), outcome note. */
  const traced = (name: string, fn: (s: State, c: LangGraphRunnableConfig) => Promise<Partial<State>>) => (s: State, c: LangGraphRunnableConfig) =>
    withSpan(`node.${name}`, { "agent.node": name, "agent.iteration": s.iteration, "agent.replan": name === "plan" && !!s.gaps }, async (span) => {
      const out = await fn(s, c);
      span.setAttributes({ "agent.iteration": out.iteration ?? s.iteration, "agent.note": (out.note ?? "").slice(0, 200) });
      if (name === "reason") span.setAttribute("agent.sufficient", !!out.answer);
      return out;
    });

  return new StateGraph(AgentState)
    .addNode("plan", traced("plan", plan))
    .addNode("execute", traced("execute", execute))
    .addNode("reason", traced("reason", reason))
    .addEdge(START, "plan")
    .addConditionalEdges("plan", (s) => (s.tasks.length ? "execute" : "reason"), ["execute", "reason"])
    .addEdge("execute", "reason")
    .addConditionalEdges("reason", (s) => (s.answer ? END : "plan"), ["plan", END])
    .compile();
}

export const NODE_STAGE: Record<string, Stage> = { plan: "planning", execute: "execution", reason: "reasoning" };
