import "server-only";
import { loadConfig } from "../config";
import { errMsg } from "../logger";
import { getOpenAI } from "../openai";
import { loadPlaybook, MAX_INPUT_CHARS } from "./run";

export type PlaybookRoute =
  | { kind: "none" }
  | { kind: "playbook"; id: string; input: Record<string, string> }
  /** Playbook matched but required inputs could not be found, even with the LLM fallback. */
  | { kind: "incomplete"; id: string; missing: string[] };

/** Regex triggers per playbook id. Only the last user message is matched. */
export const TRIGGERS: Record<string, RegExp> = {
  enterprise_sales_assessment: /\b(?:enterprise\s+)?sales\s+(?:opportunity\s+)?assessment\b/i,
};

export type Extractor = (text: string, fields: string[]) => Promise<Record<string, unknown>>;

const DOMAIN = /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,})\b/i;
const clean = (s: string | undefined) => s?.replace(/\s+/g, " ").replace(/^["'\s]+|["'.,;:\s]+$/g, "") || undefined;

/** Cheap, deterministic extraction. Any field it cannot find is left undefined for the LLM fallback. */
export function extractWithRegex(text: string): Record<string, string | undefined> {
  const website = DOMAIN.exec(text)?.[1].toLowerCase();
  const industry =
    clean(/\bindustry\s*(?:is|:|=)\s*([^,.;()\n]+)/i.exec(text)?.[1]) ??
    clean(/\b(?:in|for)\s+the\s+([a-z][a-z &/-]*?)\s+(?:industry|sector)\b/i.exec(text)?.[1]);
  let company = clean(/\bfor\s+(?!the\b)([^,(;\n]+?)\s*(?:\(|,|;|\bat\b|\bwebsite\b|\bindustry\b|\bin\s+the\b|$)/i.exec(text)?.[1]);
  if (company && (DOMAIN.test(company) || /\bassessment\b/i.test(company))) company = undefined;
  return { company_name: company, website, industry };
}

const ok = (v: unknown): v is string => typeof v === "string" && !!v.trim() && v.trim().length <= MAX_INPUT_CHARS;

async function llmExtract(text: string, fields: string[]): Promise<Record<string, unknown>> {
  const res = await getOpenAI().chat.completions.create({
    model: loadConfig().openai.chatDeployment,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: `Extract these fields from the user's message: ${fields.join(", ")}. Reply with a JSON object using exactly those keys. Use null for any field the message does not state; never guess.` },
      { role: "user", content: text },
    ],
  });
  return JSON.parse(res.choices[0]?.message?.content ?? "{}") as Record<string, unknown>;
}

/**
 * Regex first: a playbook trigger must match. Inputs come from regexes; the LLM is called only when
 * some input is still missing, and only for those fields. Unfillable inputs yield "incomplete".
 */
export async function routeMessage(text: string, extractor: Extractor = llmExtract): Promise<PlaybookRoute> {
  const id = Object.keys(TRIGGERS).find((k) => TRIGGERS[k].test(text));
  if (!id) return { kind: "none" };

  const pb = loadPlaybook(id);
  const found = extractWithRegex(text);
  const input: Record<string, string> = {};
  for (const k of pb.inputs) if (ok(found[k])) input[k] = found[k]!.trim();

  const missing = pb.inputs.filter((k) => !input[k]);
  if (missing.length) {
    try {
      const got = await extractor(text, missing);
      for (const k of missing) if (ok(got[k])) input[k] = (got[k] as string).trim();
    } catch (e) {
      console.warn(JSON.stringify({ level: "warn", msg: "playbook input extraction failed", error: errMsg(e) }));
    }
  }
  const still = pb.inputs.filter((k) => !input[k]);
  return still.length ? { kind: "incomplete", id, missing: still } : { kind: "playbook", id, input };
}
