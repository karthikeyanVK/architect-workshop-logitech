import "server-only";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type OpenAI from "openai";
import { loadConfig } from "../config";
import type { Config } from "../config";
import { getOpenAI } from "../openai";
import { executeTool, openAiTools, toolKind } from "../tools";
import { buildSystemPrompt, loadFewShotExamples } from "./prompt";
import type { AgentEvent, ChatMessage, Source, SourceInput, ToolContext } from "./types";

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;
type Emit = (ev: AgentEvent) => void;

const TOOL_MSG_MAX = 24_000;
const PREVIEW_MAX = 700;
const CITE_RE = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

const safeParse = (s: string): unknown => {
  try { return JSON.parse(s || "{}"); } catch { return s; }
};

export const routeOf = (used: Set<"sql" | "rag">) =>
  used.has("sql") && used.has("rag") ? "SQL+RAG" : used.has("sql") ? "SQL" : used.has("rag") ? "RAG" : "DIRECT" as const;

// --- Async channel: bridges push-based emit with pull-based iteration ---

export class AsyncChannel<T> {
  private items: T[] = [];
  private waiters: ((r: IteratorResult<T>) => void)[] = [];
  private closed = false;

  emit(item: T) {
    if (this.waiters.length > 0) {
      this.waiters.shift()!({ value: item, done: false });
    } else {
      this.items.push(item);
    }
  }

  close() {
    this.closed = true;
    while (this.waiters.length) this.waiters.shift()!({ value: undefined as T, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    const self = this;
    return {
      next(): Promise<IteratorResult<T>> {
        if (self.items.length > 0) return Promise.resolve({ value: self.items.shift()!, done: false });
        if (self.closed) return Promise.resolve({ value: undefined as T, done: true });
        return new Promise(resolve => self.waiters.push(resolve));
      },
    };
  }
}

// --- LangGraph state ---

const GraphState = Annotation.Root({
  messages: Annotation<Msg[]>({ default: () => [], reducer: (_prev, next) => next }),
  plan: Annotation<string>({ default: () => "", reducer: (_prev, next) => next }),
  answer: Annotation<string>({ default: () => "", reducer: (prev, next) => prev + next }),
  sufficientData: Annotation<boolean>({ default: () => true, reducer: (_prev, next) => next }),
  iterationCount: Annotation<number>({ default: () => 0, reducer: (prev, next) => prev + next }),
  replanReason: Annotation<string>({ default: () => "", reducer: (_prev, next) => next }),
  stepCount: Annotation<number>({ default: () => 0, reducer: (prev, next) => Math.max(prev, next) }),
});

type GraphStateType = typeof GraphState.State;

// --- Graph factory ---

function buildGraph(
  cfg: Config,
  history: ChatMessage[],
  signal: AbortSignal | undefined,
  emit: Emit,
  ctx: ToolContext,
  usedRef: Set<"sql" | "rag">,
) {
  const systemPrompt = buildSystemPrompt(cfg, undefined, loadFewShotExamples());
  const baseMessages: Msg[] = [
    { role: "system", content: systemPrompt },
    ...history.slice(-cfg.agent.historyMessages),
  ];

  // Planning node: generate an analytical plan before executing tools
  async function planningNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
    emit({ type: "stage_start", stage: "planning", iteration: 0 });

    const planMessages: Msg[] = [
      ...baseMessages,
      {
        role: "user",
        content:
          "Before answering, create a brief analytical plan. List 2-4 specific data points or queries you need to gather to answer the question. Output only the numbered list, nothing else.",
      },
    ];

    const response = await getOpenAI().chat.completions.create(
      { model: cfg.openai.chatDeployment, messages: planMessages, temperature: 0.1, max_tokens: 300, stream: false },
      { signal },
    );
    const plan = response.choices[0]?.message?.content?.trim() ?? "1. Gather relevant data for the query.";

    emit({ type: "stage_end", stage: "planning" });

    return {
      messages: [
        ...baseMessages,
        { role: "assistant", content: `Analytical plan:\n${plan}` },
        { role: "user", content: "Execute this plan by calling the necessary tools to gather data. Do not write the final answer yet — only collect data through tool calls." },
      ],
      plan,
    };
  }

  // Execution node: runs the tool-calling loop
  async function executionNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
    emit({ type: "stage_start", stage: "execution" });

    const messages = [...state.messages];
    let stepCount = state.stepCount;

    for (let step = 1; step <= cfg.agent.maxSteps; step++) {
      stepCount = Math.max(stepCount, step);
      emit({ type: "step", step });

      const stream = await getOpenAI().chat.completions.create(
        { model: cfg.openai.chatDeployment, messages, tools: openAiTools(), tool_choice: "auto", stream: true, temperature: 0.2 },
        { signal },
      );

      let content = "";
      const calls: { id: string; name: string; args: string }[] = [];
      for await (const chunk of stream) {
        const d = chunk.choices[0]?.delta;
        if (!d) continue;
        if (d.content) content += d.content;
        for (const tc of d.tool_calls ?? []) {
          const c = (calls[tc.index] ??= { id: "", name: "", args: "" });
          if (tc.id) c.id = tc.id;
          if (tc.function?.name) c.name += tc.function.name;
          if (tc.function?.arguments) c.args += tc.function.arguments;
        }
      }

      const batch = calls.filter(Boolean);
      if (!batch.length) break;

      messages.push({
        role: "assistant",
        content: content || null,
        tool_calls: batch.map(c => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: c.args } })),
      });
      for (const c of batch) emit({ type: "tool_start", id: c.id, name: c.name, args: safeParse(c.args) });

      const citeIds: string[][] = batch.map(() => []);
      const results = await Promise.all(
        batch.map((c, i) =>
          executeTool(c.name, c.args, {
            ...ctx,
            addSource: (s: SourceInput) => {
              const id = ctx.addSource(s);
              citeIds[i].push(id);
              return id;
            },
          }),
        ),
      );

      for (let i = 0; i < batch.length; i++) {
        const c = batch[i];
        const { result, ms } = results[i];
        const kind = toolKind(c.name);
        if (kind && result.ok) usedRef.add(kind);
        ctx.log.info("tool", { tool: c.name, ms, ok: result.ok, rowCount: result.rowCount, truncated: result.truncated });
        const cite_with = citeIds[i].map(id => `[${id}]`).join("");
        const payload = JSON.stringify(
          result.ok ? { ok: true, cite_with, truncated: result.truncated ?? false, data: result.data } : { ok: false, error: result.error },
        );
        messages.push({ role: "tool", tool_call_id: c.id, content: payload.length > TOOL_MSG_MAX ? `${payload.slice(0, TOOL_MSG_MAX)}…[truncated]` : payload });
        emit({
          type: "tool_end", id: c.id, name: c.name, ok: result.ok, ms, rowCount: result.rowCount, truncated: result.truncated, error: result.error,
          preview: (result.ok ? JSON.stringify(result.data) : result.error ?? "").slice(0, PREVIEW_MAX),
        });
      }
    }

    emit({ type: "stage_end", stage: "execution" });
    return { messages, stepCount };
  }

  // Reasoning node: checks sufficiency, then streams the final answer
  async function reasoningNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
    emit({ type: "stage_start", stage: "reasoning" });

    // If we still have replanning budget, do a quick sufficiency check before streaming
    if (state.iterationCount < 2) {
      const checkResponse = await getOpenAI().chat.completions.create(
        {
          model: cfg.openai.chatDeployment,
          messages: [
            ...state.messages,
            { role: "user", content: 'Do you have sufficient data to fully answer the original question? Reply with exactly "SUFFICIENT" or "INSUFFICIENT: <brief reason>".' },
          ],
          temperature: 0,
          max_tokens: 80,
          stream: false,
        },
        { signal },
      );
      const checkText = checkResponse.choices[0]?.message?.content?.trim() ?? "SUFFICIENT";
      if (checkText.startsWith("INSUFFICIENT")) {
        const reason = checkText.replace(/^INSUFFICIENT:\s*/i, "").split("\n")[0].trim() || "insufficient data";
        emit({ type: "stage_end", stage: "reasoning" });
        return { sufficientData: false, replanReason: reason };
      }
    }

    // Stream the final answer
    const stream = await getOpenAI().chat.completions.create(
      {
        model: cfg.openai.chatDeployment,
        messages: [
          ...state.messages,
          { role: "user", content: "Provide the complete final answer based on all gathered data." },
        ],
        stream: true,
        temperature: 0.2,
      },
      { signal },
    );

    let answer = "";
    for await (const chunk of stream) {
      const d = chunk.choices[0]?.delta;
      if (d?.content) {
        answer += d.content;
        emit({ type: "text", delta: d.content });
      }
    }

    emit({ type: "stage_end", stage: "reasoning" });
    return { sufficientData: true, answer };
  }

  // Replanning node: adds revision context, increments iteration counter
  async function replanningNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
    emit({ type: "stage_start", stage: "replanning", iteration: state.iterationCount + 1 });

    // Optionally generate a revised plan for context
    const replanResponse = await getOpenAI().chat.completions.create(
      {
        model: cfg.openai.chatDeployment,
        messages: [
          ...state.messages,
          {
            role: "user",
            content: `The analysis is incomplete. Missing: ${state.replanReason}. List 1-3 specific additional queries or tools needed. Output only the numbered list.`,
          },
        ],
        temperature: 0.1,
        max_tokens: 200,
        stream: false,
      },
      { signal },
    );
    const revisedPlan = replanResponse.choices[0]?.message?.content?.trim() ?? "1. Gather missing data.";

    emit({ type: "stage_end", stage: "replanning" });

    return {
      messages: [
        ...state.messages,
        { role: "assistant", content: `Revised plan:\n${revisedPlan}` },
        {
          role: "user",
          content: `Execute the revised plan. The previous data was insufficient: ${state.replanReason}. Call additional tools to gather the missing information. Do not write a final answer yet.`,
        },
      ],
      plan: revisedPlan,
      iterationCount: 1,
      sufficientData: true,
      replanReason: "",
    };
  }

  // Routing: after reasoning, decide whether to replan or finish
  function routeAfterReasoning(state: GraphStateType): "replanning" | typeof END {
    return !state.sufficientData ? "replanning" : END;
  }

  return new StateGraph(GraphState)
    .addNode("planning", planningNode)
    .addNode("execution", executionNode)
    .addNode("reasoning", reasoningNode)
    .addNode("replanning", replanningNode)
    .addEdge(START, "planning")
    .addEdge("planning", "execution")
    .addEdge("execution", "reasoning")
    .addConditionalEdges("reasoning", routeAfterReasoning, { replanning: "replanning", [END]: END })
    .addEdge("replanning", "execution")
    .compile();
}

// --- Public planning-only entry point (used by MCP server) ---

/** Runs only the planning stage for a question. Returns the ordered analytical task list. */
export async function runPlanningOnly(question: string, signal?: AbortSignal): Promise<string> {
  const cfg = loadConfig();
  const systemPrompt = buildSystemPrompt(cfg, undefined, loadFewShotExamples());
  const planMessages: Msg[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: question },
    {
      role: "user",
      content:
        "Before answering, create a brief analytical plan. List 2-4 specific data points or queries you need to gather to answer the question. Output only the numbered list, nothing else.",
    },
  ];
  const response = await getOpenAI().chat.completions.create(
    { model: cfg.openai.chatDeployment, messages: planMessages, temperature: 0.1, max_tokens: 300, stream: false },
    { signal },
  );
  return response.choices[0]?.message?.content?.trim() ?? "1. Gather relevant data for the query.";
}

// --- Public entry point ---

export async function runGraph(
  cfg: Config,
  history: ChatMessage[],
  signal: AbortSignal | undefined,
  emit: Emit,
  ctx: ToolContext,
): Promise<{ answer: string; used: Set<"sql" | "rag">; stepCount: number; sources: Source[] }> {
  const usedRef = new Set<"sql" | "rag">();
  const sources: Source[] = [];

  // Replace ctx.addSource so we accumulate sources here
  const wrappedCtx: ToolContext = {
    log: ctx.log,
    addSource(s: SourceInput) {
      const id = `S${sources.length + 1}`;
      sources.push({ ...s, id } as Source);
      return id;
    },
  };

  const graph = buildGraph(cfg, history, signal, emit, wrappedCtx, usedRef);
  const result = await graph.invoke({});

  // Build citation set from answer
  const cited = new Set<string>();
  for (const m of (result.answer as string).matchAll(CITE_RE)) {
    for (const id of m[1].split(/[,;]\s*/)) cited.add(id.trim());
  }
  for (const s of sources) {
    (s as Source & { cited?: boolean }).cited = cited.has(s.id);
  }

  return { answer: result.answer as string, used: usedRef, stepCount: result.stepCount as number, sources };
}

