/** LLM-as-judge on the app's own chat deployment (temp 0, JSON mode). Scores are normalised to 0..1. */
import { loadConfig } from "../src/lib/config";
import { getOpenAI } from "../src/lib/openai";

/** Tokens spent by judge + RAG-answer calls in this process (agent tokens are not exposed by runAgent). */
export const usage = { prompt: 0, completion: 0 };

const priceIn = Number(process.env.LLM_PRICE_INPUT_PER_1K) || 0.00015;
const priceOut = Number(process.env.LLM_PRICE_OUTPUT_PER_1K) || 0.0006;
export const usageCostUsd = () => (usage.prompt / 1000) * priceIn + (usage.completion / 1000) * priceOut;

async function chat(system: string, user: string, json: boolean): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await getOpenAI().chat.completions.create({
        model: loadConfig().openai.chatDeployment,
        temperature: 0,
        ...(json && { response_format: { type: "json_object" as const } }),
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      });
      usage.prompt += r.usage?.prompt_tokens ?? 0;
      usage.completion += r.usage?.completion_tokens ?? 0;
      return r.choices[0]?.message.content ?? "";
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (attempt >= 4 || (status !== 429 && (status ?? 500) < 500)) throw e;
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}

/** 0-5 judge grade -> 0..1 (non-numeric -> 0). */
export const norm = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 5) / 5 : 0;
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

export interface Judgement {
  correctness: number | null; // null when no expected answer was given
  relevance: number;
  faithfulness: number;
  answerRelevance: number;
  format: number;
  rationale: string;
}

const JUDGE_SYS = `You are a strict evaluator of a sales-intelligence assistant. Grade the ANSWER with integers 0-5:
- correctness: agreement with the EXPECTED answer and coverage of REQUIRED FACTS (numbers may differ only in formatting/rounding). 0 if wrong or missing. Use null if no expected answer is given.
- relevance: does the answer address what was asked (no off-topic padding)?
- faithfulness: share of the answer's factual claims supported by the CONTEXTS (5 = every claim supported; an honest "no information" reply is 5).
- answer_relevance: how directly and completely the answer responds to the question.
- format: concise markdown, tables for 3+ rows, bold key numbers, [S#] citation markers on data lines.
Return JSON {"correctness": int|null, "relevance": int, "faithfulness": int, "answer_relevance": int, "format": int, "rationale": "<= 2 sentences"}.`;

export async function judgeAnswer(i: { question: string; answer: string; contexts: string[]; expectedAnswer?: string; requiredFacts?: string[] }): Promise<Judgement> {
  const user = [
    `QUESTION: ${i.question}`,
    i.expectedAnswer ? `EXPECTED: ${i.expectedAnswer}\nREQUIRED FACTS: ${(i.requiredFacts ?? []).join("; ") || "(none)"}` : "EXPECTED: (none)",
    `CONTEXTS:\n${i.contexts.map((c, k) => `[${k + 1}] ${clip(c, 1500)}`).join("\n").slice(0, 12000) || "(none)"}`,
    `ANSWER:\n${clip(i.answer, 6000) || "(empty)"}`,
  ].join("\n\n");
  const j = JSON.parse(await chat(JUDGE_SYS, user, true)) as Record<string, unknown>;
  return {
    correctness: i.expectedAnswer && j.correctness !== null ? norm(j.correctness) : null,
    relevance: norm(j.relevance),
    faithfulness: norm(j.faithfulness),
    answerRelevance: norm(j.answer_relevance),
    format: norm(j.format),
    rationale: String(j.rationale ?? ""),
  };
}

/** Consistency across repeated runs of the same question: 1 = same facts/conclusion every time. */
export async function judgeConsistency(question: string, answers: string[]): Promise<number> {
  const sys = 'Rate 0-5 how consistent these answers to the same question are in facts, numbers and conclusion (ignore wording/format). Return JSON {"consistency": int}.';
  const user = `QUESTION: ${question}\n\n${answers.map((a, k) => `ANSWER ${k + 1}:\n${clip(a, 3000)}`).join("\n\n")}`;
  return norm((JSON.parse(await chat(sys, user, true)) as { consistency?: unknown }).consistency);
}

/** Plain RAG answer from retrieved passages, so retrieval modes can be compared on faithfulness / answer relevance. */
export async function answerFromContexts(question: string, contexts: string[]): Promise<string> {
  const sys = "Answer the question using ONLY the numbered passages. Cite like [1]. If they do not answer it, say so. Max 120 words.";
  return chat(sys, `QUESTION: ${question}\n\n${contexts.map((c, k) => `[${k + 1}] ${clip(c, 1500)}`).join("\n\n")}`, false);
}
