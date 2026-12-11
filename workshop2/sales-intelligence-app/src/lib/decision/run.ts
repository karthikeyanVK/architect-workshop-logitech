import "server-only";
import type OpenAI from "openai";
import { AsyncChannel } from "../agent/graph";
import type { AgentEvent, Source, SourceInput, ToolContext } from "../agent/types";
import { loadConfig } from "../config";
import { errMsg, makeLogger } from "../logger";
import { getOpenAI } from "../openai";
import { TOOLS, executeTool, toolKind } from "../tools/index";
import { scoreMatrix } from "./score";
import type { DecisionProposal, ScoredDecisionMatrix } from "./types";

export type DecisionEvent = AgentEvent | { type: "decision"; matrix: ScoredDecisionMatrix };

const MAX_STEPS = 6;
const PREVIEW_MAX = 700;
const TOOL_MSG_MAX = 24_000;

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;

const DECISION_TOOL_DEFS = TOOLS.map((t) => ({
  type: "function" as const,
  function: { name: t.name, description: t.description, parameters: t.parameters },
}));

const safeParse = (s: string): unknown => {
  try { return JSON.parse(s || "{}"); } catch { return s; }
};

export function validateProposal(raw: unknown): DecisionProposal | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.question !== "string") return null;
  if (!Array.isArray(p.options) || p.options.length < 2) return null;
  if (!p.options.every((o: unknown) => typeof o === "string")) return null;
  if (!Array.isArray(p.criteria) || p.criteria.length === 0) return null;
  if (typeof p.recommendation !== "string") return null;
  if (!(p.options as string[]).includes(p.recommendation)) return null;
  if (typeof p.reasoning !== "string") return null;
  if (!Array.isArray(p.nextSteps)) return null;
  return p as unknown as DecisionProposal;
}

function parseProposal(text: string): DecisionProposal | null {
  try {
    const cleaned = text.replace(/^```(?:json)?\n?|```\s*$/gm, "").trim();
    return validateProposal(JSON.parse(cleaned));
  } catch {
    return null;
  }
}

export async function* runDecision(question: string, signal?: AbortSignal): AsyncGenerator<DecisionEvent> {
  const cfg = loadConfig();
  const log = makeLogger(cfg.logLevel).child({ req: crypto.randomUUID().slice(0, 8) });
  const channel = new AsyncChannel<DecisionEvent>();

  async function run() {
    const sources: Source[] = [];
    const usedKinds = new Set<"sql" | "rag">();

    const ctx: ToolContext = {
      log,
      addSource(s: SourceInput): string {
        const id = `S${sources.length + 1}`;
        sources.push({ ...s, id } as Source);
        return id;
      },
    };

    const today = new Date().toISOString().slice(0, 10);
    const systemContent = `You are a decision analysis agent for a B2B SaaS sales team. Today is ${today}.

Your job: given a decision question, gather evidence from the available tools, then produce a structured JSON decision matrix.

## Tools available
- SQL tools (lookup_customer, lookup_deal, revenue_analysis, pipeline_report, run_sql): structured facts about customers, deals, revenue, pipeline health
- search_knowledge_base: policies (discount approval thresholds, escalation procedures), playbooks, competitor intelligence

## Instructions
1. Gather all relevant evidence. Use SQL for numbers and facts. Use search_knowledge_base for policies and playbook guidance.
2. Cite your sources using the [S#] markers from the cite_with field in tool results.
3. After gathering evidence, produce ONLY a JSON object — no markdown fences, no preamble, no explanation:

{
  "question": "...",
  "options": ["Option A", "Option B"],
  "criteria": [
    {
      "label": "...",
      "weight": 0.25,
      "scores": { "Option A": 4, "Option B": 2 },
      "evidence": "[S1][S2]"
    }
  ],
  "recommendation": "Option A",
  "reasoning": "...",
  "riskIfNotTaken": "...",
  "nextSteps": [
    { "owner": "AE", "action": "...", "due": "this week", "impact": "..." }
  ]
}

Rules:
- 2-4 options. 3-6 criteria. Weights must sum to 1.0. Scores: integers 1-5 (1=very poor, 5=excellent).
- recommendation must exactly match one of the options.
- evidence uses [S#] markers from cite_with in tool results.
- JSON only, nothing else.`;

    const messages: Msg[] = [
      { role: "system", content: systemContent },
      { role: "user", content: question },
    ];

    let stepCount = 0;

    for (let step = 1; step <= MAX_STEPS; step++) {
      stepCount = step;
      channel.emit({ type: "step", step });
      if (signal?.aborted) return;

      const isLastStep = step === MAX_STEPS;
      const request = isLastStep
        ? { model: cfg.openai.chatDeployment, messages, temperature: 0.1, stream: false as const }
        : { model: cfg.openai.chatDeployment, messages, tools: DECISION_TOOL_DEFS, tool_choice: "auto" as const, temperature: 0.1, stream: false as const };

      const response = await getOpenAI().chat.completions.create(request, { signal });
      const msg = response.choices[0]?.message;
      if (!msg) break;

      const toolCalls = msg.tool_calls ?? [];

      if (toolCalls.length === 0 || isLastStep) {
        const content = msg.content ?? "{}";
        const proposal = parseProposal(content);
        if (!proposal) {
          channel.emit({ type: "error", message: "Decision agent returned an invalid response format. Please try rephrasing the question." });
          return;
        }
        const matrix = scoreMatrix(proposal);
        channel.emit({ type: "decision", matrix });
        if (sources.length > 0) channel.emit({ type: "citations", items: sources });
        const route = usedKinds.has("sql") && usedKinds.has("rag") ? "SQL+RAG"
          : usedKinds.has("sql") ? "SQL"
          : usedKinds.has("rag") ? "RAG"
          : "DIRECT";
        channel.emit({ type: "done", route, steps: stepCount });
        return;
      }

      messages.push({
        role: "assistant",
        content: msg.content ?? null,
        tool_calls: toolCalls.map((tc) => ({
          id: tc.id,
          type: "function" as const,
          function: { name: tc.function.name, arguments: tc.function.arguments },
        })),
      });

      for (const tc of toolCalls) {
        channel.emit({ type: "tool_start", id: tc.id, name: tc.function.name, args: safeParse(tc.function.arguments) });
      }

      const citeIds: string[][] = toolCalls.map(() => []);
      const results = await Promise.all(
        toolCalls.map((tc, i) =>
          executeTool(tc.function.name, tc.function.arguments, {
            ...ctx,
            addSource(s: SourceInput): string {
              const id = ctx.addSource(s);
              citeIds[i].push(id);
              return id;
            },
          }),
        ),
      );

      for (let i = 0; i < toolCalls.length; i++) {
        const tc = toolCalls[i];
        const { result, ms } = results[i];
        const kind = toolKind(tc.function.name);
        if (kind && result.ok) usedKinds.add(kind);
        channel.emit({
          type: "tool_end",
          id: tc.id,
          name: tc.function.name,
          ok: result.ok,
          ms,
          rowCount: result.rowCount,
          truncated: result.truncated,
          error: result.error,
          preview: (result.ok ? JSON.stringify(result.data) : result.error ?? "").slice(0, PREVIEW_MAX),
        });
        const cite_with = citeIds[i].map((id) => `[${id}]`).join("");
        const payload = JSON.stringify(
          result.ok
            ? { ok: true, cite_with, truncated: result.truncated ?? false, data: result.data }
            : { ok: false, error: result.error },
        );
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: payload.length > TOOL_MSG_MAX ? `${payload.slice(0, TOOL_MSG_MAX)}…[truncated]` : payload,
        });
      }
    }
  }

  run().then(
    () => channel.close(),
    (e) => {
      if (!signal?.aborted) channel.emit({ type: "error", message: errMsg(e) });
      channel.close();
    },
  );

  for await (const ev of channel) {
    yield ev;
  }
}
