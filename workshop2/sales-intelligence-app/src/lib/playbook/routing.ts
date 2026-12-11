import "server-only";
import type { AgentEvent, ChatMessage } from "../agent/types";
import { loadConfig } from "../config";
import { getOpenAI } from "../openai";
import { loadPlaybook, runPlaybook } from "./run";

export type PlaybookParams = Record<string, string> & {
  company_name: string;
  website: string;
  industry: string;
};

// Matches: "run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing"
const PLAYBOOK_RE =
  /run\s+(?:an?\s+)?enterprise\s+sales\s+assessment\s+for\s+([\w\s.'-]+?)\s*\(([^)]+)\).*?industry\s*:\s*([\w\s-]+)/i;

// Secondary hint — only triggers LLM fallback extraction when present
const PLAYBOOK_HINT_RE = /enterprise\s+sales\s+assessment/i;

export function extractParamsRegex(message: string): PlaybookParams | null {
  const m = message.match(PLAYBOOK_RE);
  if (!m) return null;
  return {
    company_name: m[1].trim(),
    website: m[2].trim(),
    industry: m[3].trim(),
  };
}

export async function extractParamsLLM(message: string, signal?: AbortSignal): Promise<PlaybookParams | null> {
  const cfg = loadConfig();
  try {
    const response = await getOpenAI().chat.completions.create(
      {
        model: cfg.openai.chatDeployment,
        messages: [
          {
            role: "system",
            content:
              'Extract enterprise sales assessment parameters from the user message. Reply with JSON only: {"company_name":"...","website":"...","industry":"..."} or {"none":true} if this is not an assessment request.',
          },
          { role: "user", content: message },
        ],
        temperature: 0,
        max_tokens: 120,
        stream: false,
      },
      { signal },
    );
    const content = response.choices[0]?.message?.content?.trim() ?? "{}";
    const parsed = JSON.parse(content.replace(/^```(?:json)?\n?|```\s*$/gm, "").trim()) as Record<string, unknown>;
    if (parsed.none) return null;
    if (typeof parsed.company_name === "string" && typeof parsed.website === "string" && typeof parsed.industry === "string") {
      return { company_name: parsed.company_name, website: parsed.website, industry: parsed.industry };
    }
    return null;
  } catch {
    return null;
  }
}

/** Async generator: yields playbook events if the last message triggers a playbook, otherwise yields nothing. */
export async function* detectAndRunPlaybook(
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<AgentEvent> {
  const lastMsg = messages[messages.length - 1];
  if (!lastMsg || lastMsg.role !== "user") return;

  const content = lastMsg.content;

  let params = extractParamsRegex(content);

  if (!params && PLAYBOOK_HINT_RE.test(content)) {
    params = await extractParamsLLM(content, signal);
  }

  if (!params) return;

  const pb = loadPlaybook();
  yield* runPlaybook(pb, params, signal);
}
