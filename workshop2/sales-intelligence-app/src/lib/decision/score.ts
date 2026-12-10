/** Pure decision logic: validate the model's analysis, then compute totals, ranking and confidence in code. */

export type Level = "High" | "Medium" | "Low";
export type Impact = "high" | "medium" | "low";

export interface Criterion { name: string; weight: number; why: string }
export interface Cell { score: number | null; rationale: string }
export interface Option { name: string; summary: string; cells: Cell[] }
export interface Evidence { signal: string; value: string; source: string }
export interface NextStep { title: string; detail: string; impact: Impact; owner: string; due: string }

/** Validated model output. `weight` is the raw model weight; `cells` align with `criteria`. */
export interface Analysis {
  decision: string;
  criteria: Criterion[];
  options: Option[];
  evidence: Evidence[];
  risks: string[];
  nextSteps: NextStep[];
  missing: string[];
}

export interface ScoredOption extends Option { total: number; rank: number }
export interface Scored {
  decision: string;
  /** Weights normalised to sum to 1. */
  criteria: Criterion[];
  /** Ranked best first; totals on the 1-5 scale. */
  options: ScoredOption[];
  recommended: string;
  confidence: { level: Level; reasons: string[] };
  evidence: Evidence[];
  risks: string[];
  nextSteps: NextStep[];
  missing: string[];
}

export const MAX_OPTIONS = 6;
export const MAX_CRITERIA = 8;
const CITE = /\[S\d+\]/;

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)) : [];
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const impact = (v: unknown): Impact => (["high", "medium", "low"].includes(str(v).toLowerCase()) ? (str(v).toLowerCase() as Impact) : "medium");

/** Throws when the model's JSON cannot support a matrix (fewer than 2 options or criteria). Bad scores become null (a gap), not a guess. */
export function parseAnalysis(raw: Record<string, unknown>): Analysis {
  const seen = new Set<string>();
  const criteria: Criterion[] = [];
  for (const c of arr(raw.criteria)) {
    const name = str(c.name);
    const weight = Number(c.weight);
    if (!name || seen.has(name.toLowerCase()) || !Number.isFinite(weight) || weight <= 0) continue;
    seen.add(name.toLowerCase());
    criteria.push({ name, weight, why: str(c.why) });
  }
  const cut = criteria.slice(0, MAX_CRITERIA);

  const options: Option[] = [];
  for (const o of arr(raw.options)) {
    const name = str(o.name);
    if (!name || options.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    const scores = arr(o.scores);
    const cells = cut.map((c): Cell => {
      const s = scores.find((x) => str(x.criterion).toLowerCase() === c.name.toLowerCase());
      const n = Number(s?.score);
      return { score: s && Number.isInteger(n) && n >= 1 && n <= 5 ? n : null, rationale: str(s?.rationale) };
    });
    options.push({ name, summary: str(o.summary), cells });
  }
  const opts = options.slice(0, MAX_OPTIONS);

  if (cut.length < 2) throw new Error("The analysis defined fewer than 2 usable criteria");
  if (opts.length < 2) throw new Error("The analysis defined fewer than 2 options");

  return {
    decision: str(raw.decision),
    criteria: cut,
    options: opts,
    evidence: arr(raw.evidence).map((e) => ({ signal: str(e.signal), value: str(e.value), source: str(e.source) })).filter((e) => e.signal || e.value),
    risks: strs(raw.risks),
    nextSteps: arr(raw.next_steps)
      .map((s) => ({ title: str(s.title), detail: str(s.detail), impact: impact(s.impact), owner: str(s.owner), due: str(s.due) }))
      .filter((s) => s.title),
    missing: strs(raw.missing),
  };
}

/** Weighted totals (a missing score counts as 1, the worst), ranking, and a confidence level with reasons. */
export function score(a: Analysis): Scored {
  const sum = a.criteria.reduce((s, c) => s + c.weight, 0);
  const criteria = a.criteria.map((c) => ({ ...c, weight: c.weight / sum }));
  const ranked = a.options
    .map((o) => ({ ...o, total: o.cells.reduce((s, c, i) => s + criteria[i].weight * (c.score ?? 1), 0) }))
    .sort((x, y) => y.total - x.total)
    .map((o, i): ScoredOption => ({ ...o, rank: i + 1 }));

  const margin = ranked[0].total - ranked[1].total;
  const cited = a.evidence.filter((e) => CITE.test(`${e.value} ${e.source}`)).length;
  const gaps = ranked.reduce((s, o) => s + o.cells.filter((c) => c.score === null).length, 0);

  const reasons = [
    `Lead over runner-up: ${margin.toFixed(2)} of 5`,
    `${cited} of ${a.evidence.length} evidence items cite a source`,
    ...(gaps ? [`${gaps} unscored cell${gaps > 1 ? "s" : ""}`] : []),
    ...a.missing.map((m) => `Missing: ${m}`),
  ];
  const clean = gaps === 0 && a.missing.length === 0;
  const level: Level = margin >= 0.5 && cited >= 3 && clean ? "High" : margin >= 0.25 && cited >= 1 && gaps <= 1 ? "Medium" : "Low";

  return { decision: a.decision, criteria, options: ranked, recommended: ranked[0].name, confidence: { level, reasons }, evidence: a.evidence, risks: a.risks, nextSteps: a.nextSteps, missing: a.missing };
}
