import { DecisionError, type Draft, type Impact, MAX_CRITERIA, MAX_OPTIONS, MIN_CRITERIA, MIN_OPTIONS, type NextStep } from "./types";

/** Lenient JSON object parse: accepts a fenced block or surrounding prose. */
export function parseJsonObject(text: string): Record<string, unknown> | undefined {
  const tryParse = (s: string) => {
    try {
      const v = JSON.parse(s);
      return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
    } catch {
      return undefined;
    }
  };
  const t = text.trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  return tryParse(t) ?? (fence ? tryParse(fence[1]) : undefined) ?? (t.includes("{") ? tryParse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) : undefined);
}

const bad = (msg: string): never => {
  throw new DecisionError("invalid_draft", msg);
};
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);

/** Validates the shape the model returned. Throws DecisionError("invalid_draft") with a message the model can act on. */
export function parseDraft(text: string): Draft {
  const o = parseJsonObject(text) ?? bad("Reply was not a JSON object");
  const criteria = arr(o.criteria).map((c) => {
    const r = obj(c);
    return { name: str(r.name, 80), weight: num(r.weight), rationale: str(r.rationale, 400) };
  });
  if (criteria.length < MIN_CRITERIA || criteria.length > MAX_CRITERIA) bad(`Provide ${MIN_CRITERIA}-${MAX_CRITERIA} criteria`);
  if (criteria.some((c) => !c.name)) bad("Every criterion needs a name");
  if (new Set(criteria.map((c) => c.name.toLowerCase())).size !== criteria.length) bad("Criterion names must be unique");
  if (criteria.some((c) => !Number.isFinite(c.weight) || c.weight <= 0)) bad("Every criterion needs a positive numeric weight");

  const options = arr(o.options).map((x) => {
    const r = obj(x);
    return {
      name: str(r.name, 120),
      description: str(r.description, 400),
      risks: arr(r.risks).map((k) => str(k, 240)).filter(Boolean).slice(0, 4),
      scores: arr(r.scores).map((s) => {
        const q = obj(s);
        return { criterion: str(q.criterion, 80), score: num(q.score), rationale: str(q.rationale, 500) };
      }),
    };
  });
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) bad(`Provide ${MIN_OPTIONS}-${MAX_OPTIONS} options`);
  if (options.some((p) => !p.name)) bad("Every option needs a name");
  if (new Set(options.map((p) => p.name.toLowerCase())).size !== options.length) bad("Option names must be unique");
  return { summary: str(o.summary, 800), criteria, options };
}

const IMPACTS: Impact[] = ["High", "Medium", "Low"];

/** `recommend` step output: rationale plus 1-5 next steps. */
export function parseRecommendation(text: string): { rationale: string; nextSteps: NextStep[] } {
  const o = parseJsonObject(text) ?? bad("Reply was not a JSON object");
  const rationale = str(o.rationale, 1200);
  if (!rationale) bad("Missing rationale");
  const nextSteps = arr(o.next_steps).map((s) => {
    const r = obj(s);
    const impact = IMPACTS.find((i) => i.toLowerCase() === str(r.impact, 10).toLowerCase()) ?? "Medium";
    return { action: str(r.action, 240), owner: str(r.owner, 80) || "Unassigned", due: str(r.due, 40) || "Unscheduled", impact };
  }).filter((s) => s.action).slice(0, 5);
  if (!nextSteps.length) bad("Provide at least one next step");
  return { rationale, nextSteps };
}
