import "server-only";
import fs from "node:fs";
import path from "node:path";
import type OpenAI from "openai";
import { AsyncChannel } from "../agent/graph";
import type { AgentEvent, ToolContext } from "../agent/types";
import { loadConfig } from "../config";
import { errMsg, makeLogger } from "../logger";
import { getOpenAI } from "../openai";
import { TOOLS, executeTool } from "../tools/index";

export const PLAYBOOK_PATH = path.join(process.cwd(), "src/lib/playbook/enterprise_sales_assessment.md");

const MAX_AGENT_STEPS = 4;
const PREVIEW_MAX = 700;

// --- Types ---

export interface PlaybookAgent {
  name: string;
  objective: string;
  tools: string[];
  dependsOn: string[];
  output: string[];
}

export interface FinalOutput {
  format: string;
  sections: string[];
}

export interface Playbook {
  name: string;
  description: string;
  version: string;
  input: string[];
  agents: PlaybookAgent[];
  finalOutput: FinalOutput;
}

// --- Parsing ---

export function parsePlaybook(md: string): Playbook {
  const knownToolNames = new Set(TOOLS.map((t) => t.name));

  // Split on ## headings, keeping track of which part is preamble
  const sections = md.split(/\n(?=## )/);

  let name = "";
  let description = "";
  let version = "";
  let inputFields: string[] = [];
  const agents: PlaybookAgent[] = [];
  let finalOutput: FinalOutput = { format: "", sections: [] };

  for (const section of sections) {
    const lines = section.trim().split("\n");

    if (lines[0].startsWith("# ")) {
      name = lines[0].slice(2).trim();
      for (const line of lines.slice(1)) {
        const m = line.match(/^(\w+):\s*(.+)/);
        if (!m) continue;
        const [, key, value] = m;
        if (key === "version") version = value.trim();
        else if (key === "description") description = value.trim();
        else if (key === "input") inputFields = value.split(",").map((s) => s.trim()).filter(Boolean);
      }
      continue;
    }

    if (!lines[0].startsWith("## ")) continue;
    const sectionName = lines[0].slice(3).trim();

    const kv: Record<string, string> = {};
    for (const line of lines.slice(1)) {
      const m = line.match(/^(\w+):\s*(.+)/);
      if (!m) continue;
      kv[m[1].trim()] = m[2].trim();
    }

    if (sectionName === "final_output") {
      finalOutput = {
        format: kv.format ?? "",
        sections: (kv.sections ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      };
      continue;
    }

    const toolNames = kv.tools ? kv.tools.split(",").map((s) => s.trim()).filter(Boolean) : [];
    for (const t of toolNames) {
      if (!knownToolNames.has(t)) throw new Error(`Unknown tool "${t}" in agent "${sectionName}"`);
    }

    const dependsOn = kv.depends_on ? kv.depends_on.split(",").map((s) => s.trim()).filter(Boolean) : [];
    const output = kv.output ? kv.output.split(",").map((s) => s.trim()).filter(Boolean) : [];

    agents.push({ name: sectionName, objective: kv.objective ?? "", tools: toolNames, dependsOn, output });
  }

  // Validate: no duplicate agent names
  const seen = new Set<string>();
  for (const a of agents) {
    if (seen.has(a.name)) throw new Error(`Duplicate agent "${a.name}"`);
    seen.add(a.name);
  }

  // Validate: all depends_on references exist
  for (const a of agents) {
    for (const dep of a.dependsOn) {
      if (!seen.has(dep)) throw new Error(`Agent "${a.name}" depends_on unknown agent "${dep}"`);
    }
  }

  // Cycle detection (throws if cycle)
  computeWaves(agents);

  return { name, description, version, input: inputFields, agents, finalOutput };
}

export function computeWaves(agents: PlaybookAgent[]): string[][] {
  const waves: string[][] = [];
  const done = new Set<string>();
  const remaining = new Set(agents.map((a) => a.name));
  const agentMap = new Map(agents.map((a) => [a.name, a]));

  while (remaining.size > 0) {
    const wave = [...remaining].filter((name) => {
      const a = agentMap.get(name)!;
      return a.dependsOn.every((d) => done.has(d));
    });
    if (wave.length === 0) {
      throw new Error(`Cycle detected among agents: ${[...remaining].join(", ")}`);
    }
    for (const name of wave) {
      done.add(name);
      remaining.delete(name);
    }
    waves.push(wave);
  }

  return waves;
}

export function loadPlaybook(filePath = PLAYBOOK_PATH): Playbook {
  const md = fs.readFileSync(filePath, "utf-8");
  return parsePlaybook(md);
}

// --- Single-agent execution ---

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;

async function runSingleAgent(
  agent: PlaybookAgent,
  waveIndex: number,
  input: Record<string, string>,
  upstreamOutputs: Record<string, Record<string, unknown>>,
  emit: (ev: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const cfg = loadConfig();
  const log = makeLogger(cfg.logLevel).child({ agent: agent.name });

  emit({ type: "agent_start", agent: agent.name, wave: waveIndex });

  const allowedSet = new Set(agent.tools);
  const agentTools = TOOLS.filter((t) => allowedSet.has(t.name)).map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));

  const upstreamText =
    Object.keys(upstreamOutputs).length > 0
      ? `\n\nUpstream agent outputs:\n${JSON.stringify(upstreamOutputs, null, 2)}`
      : "";

  const systemContent = `You are a specialized agent in an enterprise sales assessment pipeline.
Your name: ${agent.name}
Objective: ${agent.objective}
Input: ${JSON.stringify(input)}${upstreamText}

Produce a JSON object with exactly these fields: ${agent.output.join(", ")}.
${agentTools.length > 0 ? "Use your tools to gather information as needed. " : ""}When you have sufficient information, respond with a JSON object only — no markdown fences, no preamble.`;

  const messages: Msg[] = [
    { role: "system", content: systemContent },
    { role: "user", content: "Proceed." },
  ];

  const ctx: ToolContext = { log, addSource() { return ""; } };

  for (let step = 1; step <= MAX_AGENT_STEPS; step++) {
    if (signal?.aborted) break;

    const isLastStep = step === MAX_AGENT_STEPS;
    const reqMessages: Msg[] = isLastStep
      ? [...messages, { role: "user", content: `Step limit reached. Output JSON with fields: ${agent.output.join(", ")}. JSON only, no markdown.` }]
      : messages;

    const response = await getOpenAI().chat.completions.create(
      agentTools.length > 0 && !isLastStep
        ? { model: cfg.openai.chatDeployment, messages: reqMessages, temperature: 0.1, stream: false as const, tools: agentTools, tool_choice: "auto" as const }
        : { model: cfg.openai.chatDeployment, messages: reqMessages, temperature: 0.1, stream: false as const },
      { signal },
    );
    const msg = response.choices[0]?.message;
    if (!msg) break;

    const toolCalls = msg.tool_calls ?? [];

    if (toolCalls.length === 0 || isLastStep) {
      const content = msg.content ?? "{}";
      let result: Record<string, unknown> = {};
      try {
        const cleaned = content.replace(/^```(?:json)?\n?|```\s*$/gm, "").trim();
        const parsed = JSON.parse(cleaned);
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
          result = parsed as Record<string, unknown>;
        }
      } catch {
        result = Object.fromEntries(agent.output.map((k) => [k, content]));
      }
      emit({ type: "agent_end", agent: agent.name, wave: waveIndex, outputs: result });
      return result;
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
      const toolName = tc.function.name;

      if (!allowedSet.has(toolName)) {
        log.warn("tool blocked by allowlist", { tool: toolName, agent: agent.name });
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify({ ok: false, error: `Tool "${toolName}" is not in this agent's allowlist` }),
        });
        continue;
      }

      let parsedArgs: unknown = {};
      try { parsedArgs = JSON.parse(tc.function.arguments || "{}"); } catch { parsedArgs = {}; }

      emit({ type: "tool_start", id: tc.id, name: toolName, args: parsedArgs });
      const { result: toolResult, ms } = await executeTool(toolName, tc.function.arguments, ctx);
      emit({
        type: "tool_end",
        id: tc.id,
        name: toolName,
        ok: toolResult.ok,
        ms,
        rowCount: toolResult.rowCount,
        truncated: toolResult.truncated,
        error: toolResult.error,
        preview: (toolResult.ok ? JSON.stringify(toolResult.data) : toolResult.error ?? "").slice(0, PREVIEW_MAX),
      });

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(
          toolResult.ok ? { ok: true, data: toolResult.data } : { ok: false, error: toolResult.error },
        ),
      });
    }
  }

  // Fallback when loop exits without producing output
  const fallback = Object.fromEntries(agent.output.map((k) => [k, ""]));
  emit({ type: "agent_end", agent: agent.name, wave: waveIndex, outputs: fallback });
  return fallback;
}

// --- Final report synthesis ---

async function synthesizeReport(
  pb: Playbook,
  input: Record<string, string>,
  allOutputs: Record<string, Record<string, unknown>>,
  emit: (ev: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<string> {
  const cfg = loadConfig();

  const sectionsText = pb.finalOutput.sections.map((s) => `- ${s.replace(/_/g, " ")}`).join("\n");
  const outputsText = Object.entries(allOutputs)
    .map(([agentName, outputs]) => `### ${agentName}\n${JSON.stringify(outputs, null, 2)}`)
    .join("\n\n");

  const stream = await getOpenAI().chat.completions.create(
    {
      model: cfg.openai.chatDeployment,
      messages: [
        { role: "system", content: "You are a sales intelligence report writer. Synthesize agent outputs into a structured professional markdown report." },
        {
          role: "user",
          content: `Create a structured markdown report for "${pb.name}" covering these sections:\n${sectionsText}\n\nAgent outputs:\n${outputsText}\n\nInput: ${JSON.stringify(input)}\n\nWrite a professional, concise markdown report with a heading per section.`,
        },
      ],
      temperature: 0.2,
      stream: true,
    },
    { signal },
  );

  let report = "";
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content;
    if (delta) {
      report += delta;
      emit({ type: "text", delta });
    }
  }
  return report;
}

// --- Public entry point ---

export async function* runPlaybook(
  pb: Playbook,
  input: Record<string, string>,
  signal?: AbortSignal,
): AsyncGenerator<AgentEvent> {
  const waves = computeWaves(pb.agents);
  const agentMap = new Map(pb.agents.map((a) => [a.name, a]));
  const allOutputs: Record<string, Record<string, unknown>> = {};

  const channel = new AsyncChannel<AgentEvent>();

  async function runAll() {
    try {
      channel.emit({ type: "playbook_start", playbook: pb.name, agents: pb.agents.map((a) => a.name), waves });

      for (let waveIdx = 0; waveIdx < waves.length; waveIdx++) {
        if (signal?.aborted) return;
        const wave = waves[waveIdx];

        const results = await Promise.all(
          wave.map((name) => {
            const agent = agentMap.get(name)!;
            const upstream = Object.fromEntries(
              agent.dependsOn.filter((d) => allOutputs[d]).map((d) => [d, allOutputs[d]]),
            );
            return runSingleAgent(agent, waveIdx, input, upstream, channel.emit.bind(channel), signal);
          }),
        );

        for (let i = 0; i < wave.length; i++) {
          allOutputs[wave[i]] = results[i];
        }
      }

      if (!signal?.aborted) {
        await synthesizeReport(pb, input, allOutputs, channel.emit.bind(channel), signal);
        channel.emit({ type: "done", route: "DIRECT", steps: 0 });
      }
    } catch (e) {
      if (!signal?.aborted) {
        channel.emit({ type: "error", message: errMsg(e) });
      }
    } finally {
      channel.close();
    }
  }

  runAll();

  for await (const ev of channel) {
    yield ev;
  }
}
