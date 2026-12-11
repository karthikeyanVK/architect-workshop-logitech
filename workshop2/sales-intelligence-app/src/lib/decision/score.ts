import { DecisionError, type Confidence, type ConfidenceLevel, type Criterion, type Draft, type OptionRow, SCORE_MAX, SCORE_MIN } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Positive raw weights -> fractions that sum to 1. */
export function normalizeWeights(raw: number[]): number[] {
  if (!raw.length || raw.some((w) => !Number.isFinite(w) || w <= 0)) throw new DecisionError("invalid_draft", "Criteria weights must be positive numbers");
  const sum = raw.reduce((a, b) => a + b, 0);
  return raw.map((w) => w / sum);
}

export const weightedTotal = (weights: number[], scores: number[]): number => weights.reduce((acc, w, i) => acc + w * scores[i], 0);

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const slug = (s: string, i: number) => `${s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "item"}-${i + 1}`;
const CITE_RE = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

/** Source ids ([S1], [S2, S3]) that appear in text and are in `valid`. */
export function citesIn(text: string, valid: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(CITE_RE)) for (const id of m[1].split(/[,;]\s*/)) if (valid.has(id.trim())) out.add(id.trim());
  return [...out];
}

/** Drops [S#] markers that do not refer to a real source, so the UI never shows a dangling citation. */
export function stripUnknownCites(text: string, valid: ReadonlySet<string>): string {
  return text.replace(CITE_RE, (full, ids: string) => {
    const kept = ids.split(/[,;]\s*/).map((s) => s.trim()).filter((id) => valid.has(id));
    return kept.length ? `[${kept.join(", ")}]` : "";
  }).replace(/\s{2,}/g, " ").trim();
}

export interface Matrix { criteria: Criterion[]; options: OptionRow[]; winnerId: string; confidence: Confidence }

/** Turns a validated draft into the weighted matrix. Totals, ranks, the winner and confidence are all computed here. */
export function buildMatrix(draft: Draft, valid: ReadonlySet<string>): Matrix {
  const weights = normalizeWeights(draft.criteria.map((c) => c.weight));
  const criteria: Criterion[] = draft.criteria.map((c, i) => ({ id: slug(c.name, i), name: c.name, weight: weights[i], rationale: stripUnknownCites(c.rationale, valid) }));

  const rows = draft.options.map((o, oi) => {
    const cells: OptionRow["cells"] = {};
    criteria.forEach((c, ci) => {
      const s = o.scores.find((x) => norm(x.criterion) === norm(draft.criteria[ci].name));
      if (!s) throw new DecisionError("invalid_draft", `Option "${o.name}" has no score for criterion "${c.name}"`);
      if (!Number.isFinite(s.score)) throw new DecisionError("invalid_draft", `Score for "${o.name}" / "${c.name}" is not a number`);
      const score = Math.min(SCORE_MAX, Math.max(SCORE_MIN, Math.round(s.score)));
      cells[c.id] = { score, rationale: stripUnknownCites(s.rationale, valid), cites: citesIn(s.rationale, valid) };
    });
    const exact = weightedTotal(weights, criteria.map((c) => cells[c.id].score));
    const lows = criteria.filter((c) => cells[c.id].score <= 2).length;
    return { id: slug(o.name, oi), name: o.name, description: o.description, risks: o.risks, cells, exact, lows, oi };
  });

  // Higher total first; ties go to the option with fewer weak scores, then to the one listed first.
  const order = [...rows].sort((a, b) => b.exact - a.exact || a.lows - b.lows || a.oi - b.oi);
  const options: OptionRow[] = rows.map((r) => ({
    id: r.id, name: r.name, description: r.description, risks: r.risks, cells: r.cells, total: round2(r.exact),
    // Competition ranking: options with the same rounded total share a rank.
    rank: 1 + order.filter((o) => round2(o.exact) > round2(r.exact)).length,
  }));
  const winnerId = order[0].id;
  const margin = order[0].exact - order[1].exact;
  const cellList = options.flatMap((o) => criteria.map((c) => o.cells[c.id]));
  const citedCells = cellList.filter((c) => c.cites.length).length;
  const sourceCount = new Set(cellList.flatMap((c) => c.cites)).size;
  return { criteria, options, winnerId, confidence: computeConfidence({ margin, citedCells, totalCells: cellList.length, sourceCount }) };
}

export interface ConfidenceInput { margin: number; citedCells: number; totalCells: number; sourceCount: number }

/**
 * 0-100 from three observable things: how far ahead the winner is (40%), how much of the matrix is backed by cited
 * evidence (40%) and how many distinct sources were used (20%). No sources at all caps the score at 30.
 */
export function computeConfidence({ margin, citedCells, totalCells, sourceCount }: ConfidenceInput): Confidence {
  const marginPart = clamp01(margin / 1); // a full point of lead on the 1-5 scale counts as a decisive win
  const evidencePart = totalCells ? citedCells / totalCells : 0;
  const sourcePart = clamp01(sourceCount / 4);
  let score = Math.round(100 * (0.4 * marginPart + 0.4 * evidencePart + 0.2 * sourcePart));
  const factors = [
    `Lead over the runner-up: ${round2(margin)} points on the 1-5 scale`,
    `${citedCells} of ${totalCells} scores cite evidence`,
    `${sourceCount} distinct source${sourceCount === 1 ? "" : "s"} used`,
  ];
  if (sourceCount === 0) {
    score = Math.min(score, 30);
    factors.push("No evidence was retrieved, so the scores are the model's judgement only");
  }
  if (margin < 0.05) factors.push("The top options are effectively tied");
  const level: ConfidenceLevel = score >= 70 ? "High" : score >= 45 ? "Medium" : "Low";
  return { score, level, factors };
}
