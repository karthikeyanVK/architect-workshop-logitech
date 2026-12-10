import "server-only";
import fs from "node:fs";
import path from "node:path";
import type OpenAI from "openai";
import { loadConfig } from "../config";
import { errMsg, makeLogger } from "../logger";
import { tracedChat, withSpan } from "../obs/tracing";
import { getOpenAI } from "../openai";
import { executeTool, openAiTools, TOOLS } from "../tools";
import type { AgentEvent, Source, ToolContext } from "../agent/types";

type Msg = OpenAI.Chat.Completions.ChatCompletionMessageParam;

export const MAX_AGENT_STEPS = 4;
const TOOL_MSG_MAX = 24_000;
const PREVIEW_MAX = 700;
export const MAX_INPUT_CHARS = 200;

const PLAYBOOK_DIR = path.join(process.cwd(), "src", "lib", "playbook");

export interface PlaybookAgent {
  id: string;
  objective: string;
  tools: string[];
  dependsOn: string[];
  output: string[];
}

export interface Playbook {
  id: string;
  title: string;
  description: string;
  inputs: string[];
  agents: PlaybookAgent[];
  /** Execution waves: every agent in a wave depends only on earlier waves. */
  waves: string[][];
  final: { format: string; sections: string[] };
}

export interface AgentRun {
  id: string;
  wave: number;
  ok: boolean;
  ms: number;
  toolCalls: number;
  output: Record<string, unknown> | null;
  error?: string;
}

export interface PlaybookResult {
  agents: AgentRun[];
  report: string;
  sources: Source[];
}

export interface RunOptions {
  emit?: (ev: AgentEvent) => void;
  signal?: AbortSignal;
  /** Shared tool context (sources). Defaults to a fresh one; its sources are returned in the result. */
  ctx?: ToolContext;
}

/** Thrown when an agent fails; carries the agent id so callers can report which stage broke. */
export class PlaybookError extends Error {
  constructor(message: string, readonly agent?: string) {
    super(message);
    this.name = "PlaybookError";
  }
}

const list = (v: string | undefined): string[] => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Kahn layering. Throws on unknown / self dependency and on cycles. */
function computeWaves(agents: PlaybookAgent[]): string[][] {
  const ids = new Set(agents.map((a) => a.id));
  for (const a of agents) {
    for (const d of a.dependsOn) {
      if (!ids.has(d)) throw new Error(`Agent "${a.id}" depends on unknown agent "${d}"`);
      if (d === a.id) throw new Error(`Agent "${a.id}" depends on itself (cycle)`);
    }
  }
  const done = new Set<string>();
  const waves: string[][] = [];
  let rest = agents;
  while (rest.length) {
    const ready = rest.filter((a) => a.dependsOn.every((d) => done.has(d)));
    if (!ready.length) throw new Error(`Dependency cycle among agents: ${rest.map((a) => a.id).join(", ")}`);
    waves.push(ready.map((a) => a.id));
    for (const a of ready) done.add(a.id);
    rest = rest.filter((a) => !done.has(a.id));
  }
  return waves;
}

/** `key: value` lines; a line that is not `key:` continues the previous value. */
function parseKeys(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  let key = "";
  for (const line of text.split("\n")) {
    const m = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (m) { key = m[1]; out[key] = m[2].trim(); }
    else if (key && line.trim() && !line.startsWith("#")) out[key] += ` ${line.trim()}`;
  }
  return out;
}

/** Parse a playbook markdown file. Throws on unknown tool, unknown/self depends_on, duplicate agent or cycle. */
export function parsePlaybook(md: string, id = "playbook"): Playbook {
  const [head, ...sections] = md.replace(/\r\n/g, "\n").split(/^## /m);
  const title = /^# (.+)$/m.exec(head)?.[1].trim() ?? id;
  const top = parseKeys(head);

  const toolNames = new Set(TOOLS.map((t) => t.name));
  const agents: PlaybookAgent[] = [];
  let final: Playbook["final"] | undefined;
  const seen = new Set<string>();

  for (const block of sections) {
    const nl = block.indexOf("\n");
    const name = (nl < 0 ? block : block.slice(0, nl)).trim();
    const keys = parseKeys(nl < 0 ? "" : block.slice(nl + 1));
    if (seen.has(name)) throw new Error(`Duplicate section "${name}"`);
    seen.add(name);
    if (name === "final_output") {
      final = { format: keys.format ?? "structured_report", sections: list(keys.sections) };
      continue;
    }
    const tools = list(keys.tools);
    for (const t of tools) if (!toolNames.has(t)) throw new Error(`Agent "${name}" uses unknown tool "${t}"`);
    if (!keys.objective) throw new Error(`Agent "${name}" has no objective`);
    const output = list(keys.output);
    if (!output.length) throw new Error(`Agent "${name}" has no output fields`);
    agents.push({ id: name, objective: keys.objective, tools, dependsOn: list(keys.depends_on), output });
  }
  if (!agents.length) throw new Error("Playbook defines no agents");
  if (!final?.sections.length) throw new Error("Playbook has no final_output sections");

  return { id, title, description: top.description ?? "", inputs: list(top.input), agents, waves: computeWaves(agents), final };
}

/** Load `<id>.md` from src/lib/playbook (resolved from process.cwd(), like FEW_SHOT_PATH). */
export function loadPlaybook(id: string): Playbook {
  if (!/^[a-z0-9_]+$/.test(id)) throw new Error(`Invalid playbook id "${id}"`);
  return parsePlaybook(fs.readFileSync(path.join(PLAYBOOK_DIR, `${id}.md`), "utf8"), id);
}

/** Every `input:` field must be a non-empty string of at most MAX_INPUT_CHARS; extra fields are dropped. */
export function validateInput(pb: Playbook, raw: unknown): Record<string, string> | null {
  const src = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of pb.inputs) {
    const v = src[k];
    if (typeof v !== "string" || !v.trim() || v.trim().length > MAX_INPUT_CHARS) return null;
    out[k] = v.trim();
  }
  return out;
}

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException("Playbook cancelled", "AbortError");
};

/** Tolerates ```json fences and prose around the object. */
function parseObject(raw: string): Record<string, unknown> | null {
  for (const s of [raw, /\{[\s\S]*\}/.exec(raw)?.[0] ?? ""]) {
    try {
      const v = JSON.parse(s);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch { /* try next candidate */ }
  }
  return null;
}

export async function runOne(
  agent: PlaybookAgent,
  input: Record<string, string>,
  upstream: Record<string, unknown>,
  ctx: ToolContext,
  signal?: AbortSignal,
): Promise<{ output: Record<string, unknown>; toolCalls: number }> {
  const cfg = loadConfig();
  const allowed = new Set(agent.tools);
  const tools = openAiTools().filter((t) => allowed.has(t.function.name));
  const msgs: Msg[] = [
    {
      role: "system",
      content: [
        `You are the "${agent.id}" agent in a sales-assessment playbook.`,
        `Objective: ${agent.objective}`,
        tools.length ? `You may only use these tools: ${agent.tools.join(", ")}.` : "You have no tools; reason only from the provided input and upstream results.",
        "Never invent facts. If nothing is found, say so in the field.",
        "Cite evidence with the [S#] ids given in tool results.",
        `Reply with a single JSON object with exactly these keys: ${agent.output.join(", ")}.`,
      ].join("\n"),
    },
    { role: "user", content: JSON.stringify({ input, upstream }) },
  ];

  let toolCalls = 0;
  for (let step = 1; step <= MAX_AGENT_STEPS; step++) {
    throwIfAborted(signal);
    const last = step === MAX_AGENT_STEPS;
    const res = await tracedChat(cfg.openai.chatDeployment, () => getOpenAI().chat.completions.create(
      {
        model: cfg.openai.chatDeployment,
        messages: msgs,
        temperature: 0.2,
        ...(tools.length ? { tools, tool_choice: last ? ("none" as const) : ("auto" as const) } : {}),
        ...(last || !tools.length ? { response_format: { type: "json_object" as const } } : {}),
      },
      { signal },
    ));
    const msg = res.choices[0]?.message;
    const calls = msg?.tool_calls ?? [];
    if (!calls.length) {
      const raw = msg?.content ?? "";
      const body = parseObject(raw) ?? { [agent.output[0]]: raw.trim() };
      return { output: Object.fromEntries(agent.output.map((k) => [k, body[k] ?? null])), toolCalls };
    }
    if (last) break;

    msgs.push({ role: "assistant", content: msg?.content ?? null, tool_calls: calls });
    const results = await Promise.all(
      calls.map(async (c) => {
        const fn = "function" in c ? c.function : undefined;
        const name = fn?.name ?? "";
        // Enforced here, not just by the tool list we advertised: the model can still emit any name.
        if (!allowed.has(name)) return { id: c.id, payload: JSON.stringify({ ok: false, error: `Tool "${name}" is not allowed for agent "${agent.id}"` }) };
        toolCalls++;
        const ids: string[] = [];
        const { result } = await executeTool(name, fn?.arguments ?? "", { ...ctx, addSource: (s) => { const id = ctx.addSource(s); ids.push(id); return id; } });
        const payload = JSON.stringify(
          result.ok ? { ok: true, cite_with: ids.map((i) => `[${i}]`).join(""), truncated: result.truncated ?? false, data: result.data } : { ok: false, error: result.error },
        );
        return { id: c.id, payload: payload.length > TOOL_MSG_MAX ? `${payload.slice(0, TOOL_MSG_MAX)}…[truncated]` : payload };
      }),
    );
    for (const r of results) msgs.push({ role: "tool", tool_call_id: r.id, content: r.payload });
  }
  throw new Error(`Agent exceeded ${MAX_AGENT_STEPS} steps without producing an answer`);
}

async function render(pb: Playbook, input: Record<string, string>, agents: AgentRun[], signal?: AbortSignal): Promise<string> {
  const cfg = loadConfig();
  const res = await tracedChat(cfg.openai.chatDeployment, () => getOpenAI().chat.completions.create(
    {
      model: cfg.openai.chatDeployment,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: [
            `Write the final ${pb.final.format.replace(/_/g, " ")} for "${pb.title}" as markdown.`,
            `Use exactly these sections, in order, each as a "## " heading (title-case the name): ${pb.final.sections.join(", ")}.`,
            "Use only facts present in the agent results. State plainly what is missing. Keep [S#] citations.",
          ].join("\n"),
        },
        { role: "user", content: JSON.stringify({ input, agents: Object.fromEntries(agents.map((a) => [a.id, a.output])) }) },
      ],
    },
    { signal },
  ));
  const text = res.choices[0]?.message?.content?.trim();
  if (!text) throw new PlaybookError("The report step returned no content");
  return text;
}

/**
 * Run each wave with Promise.all. `emit` receives playbook_start / agent_start / agent_end (cancellable via `signal`).
 * A failed agent stops the run after its wave finishes; downstream waves never start.
 */
export const runPlaybook = (pb: Playbook, input: Record<string, string>, opts: RunOptions = {}): Promise<PlaybookResult> =>
  withSpan("playbook.run", { "playbook.id": pb.id, "playbook.agents": pb.agents.length, "agent.route": "PLAYBOOK" }, () => playbook(pb, input, opts));

async function playbook(pb: Playbook, input: Record<string, string>, opts: RunOptions): Promise<PlaybookResult> {
  const { emit = () => {}, signal } = opts;
  const sources: Source[] = [];
  const ctx: ToolContext = opts.ctx ?? {
    log: makeLogger(loadConfig().logLevel).child({ playbook: pb.id }),
    addSource(s) {
      const id = `S${sources.length + 1}`;
      sources.push({ ...s, id } as Source);
      return id;
    },
  };
  const byId = new Map(pb.agents.map((a) => [a.id, a]));
  const outputs: Record<string, Record<string, unknown>> = {};
  const runs: AgentRun[] = [];

  emit({ type: "playbook_start", playbook: pb.id, title: pb.title, input, waves: pb.waves });

  for (const [wave, ids] of pb.waves.entries()) {
    throwIfAborted(signal);
    const results = await Promise.all(
      ids.map(async (id): Promise<AgentRun> => {
        const agent = byId.get(id)!;
        const upstream = Object.fromEntries(agent.dependsOn.map((d) => [d, outputs[d]]));
        const t0 = Date.now();
        emit({ type: "agent_start", agent: id, wave });
        let run: AgentRun;
        try {
          const { output, toolCalls } = await withSpan("playbook.agent", { "playbook.agent": id, "playbook.wave": wave }, async (span) => {
            const r = await runOne(agent, input, upstream, ctx, signal);
            span.setAttribute("playbook.tool_calls", r.toolCalls);
            return r;
          });
          run = { id, wave, ok: true, ms: Date.now() - t0, toolCalls, output };
        } catch (e) {
          run = { id, wave, ok: false, ms: Date.now() - t0, toolCalls: 0, output: null, error: errMsg(e).slice(0, 300) };
        }
        emit({
          type: "agent_end", agent: id, wave, ok: run.ok, ms: run.ms, toolCalls: run.toolCalls,
          preview: run.output ? JSON.stringify(run.output).slice(0, PREVIEW_MAX) : undefined, error: run.error,
        });
        return run;
      }),
    );
    throwIfAborted(signal);
    runs.push(...results);
    const failed = results.find((r) => !r.ok);
    if (failed) throw new PlaybookError(`Agent "${failed.id}" failed: ${failed.error}`, failed.id);
    for (const r of results) outputs[r.id] = r.output!;
  }

  const report = await withSpan("playbook.render", {}, () => render(pb, input, runs, signal));
  return { agents: runs, report, sources };
}
