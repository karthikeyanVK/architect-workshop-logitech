/** Pure IR metrics. Keys are `${docId}#${chunkIndex}`; labels are graded 0..3. */
export type Labels = Record<string, number>;

const rel = (labels: Labels, key: string) => labels[key] ?? 0;

export function precisionAtK(rankedKeys: string[], labels: Labels, k = 5): number {
  if (k <= 0) return 0;
  const hits = rankedKeys.slice(0, k).filter((key) => rel(labels, key) >= 1).length;
  return hits / k;
}

export function reciprocalRank(rankedKeys: string[], labels: Labels): number {
  const i = rankedKeys.findIndex((key) => rel(labels, key) >= 1);
  return i < 0 ? 0 : 1 / (i + 1);
}

const dcg = (grades: number[]) =>
  grades.reduce((s, g, i) => s + (2 ** g - 1) / Math.log2(i + 2), 0);

export function ndcgAtK(rankedKeys: string[], labels: Labels, k = 5): number {
  const ideal = dcg(
    Object.values(labels)
      .filter((g) => g > 0)
      .sort((a, b) => b - a)
      .slice(0, k),
  );
  if (ideal === 0) return 0;
  return dcg(rankedKeys.slice(0, k).map((key) => rel(labels, key))) / ideal;
}

export function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

/** Nearest-rank percentile, p in 0..100. */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
}

/** USD; default $1 per 1,000 rerank calls. */
export function cost(calls: number, pricePerCall = 0.001): number {
  return calls * pricePerCall;
}

/** RAGAS-style context precision@k: mean of P@i over the ranks i (<= k) holding a relevant chunk (grade >= 1). */
export function contextPrecision(rankedKeys: string[], labels: Labels, k = 5): number {
  let hits = 0;
  let sum = 0;
  rankedKeys.slice(0, k).forEach((key, i) => {
    if (rel(labels, key) >= 1) sum += ++hits / (i + 1);
  });
  return hits ? sum / hits : 0;
}

/** Context recall: share of strongly relevant labels (grade >= minGrade) found in the top k. 0 when there are none. */
export function contextRecall(rankedKeys: string[], labels: Labels, k = 10, minGrade = 2): number {
  const want = Object.keys(labels).filter((key) => labels[key] >= minGrade);
  if (!want.length) return 0;
  const got = new Set(rankedKeys.slice(0, k));
  return want.filter((key) => got.has(key)).length / want.length;
}

export type Route = "SQL" | "RAG" | "SQL+RAG" | "DIRECT" | "PLAYBOOK";
export type AnswerFormat = "table" | "markdown";

/** The agent's mandated reply when the KB has nothing on the question (exempt from citation rules). */
export const NO_INFO = "The search did not return any specific information";
const CITE_RE = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

export interface FormatCheck {
  /** every [S#] marker exists in the sources, and at least one is present when sources exist */
  citationsValid: boolean;
  /** the agent used at least the sources the expected route needs (extra sources allowed) */
  routeOk: boolean;
  /** non-empty; contains a markdown table when one is expected */
  markdownOk: boolean;
  score: number;
}

export function citedIds(answer: string): string[] {
  return [...answer.matchAll(CITE_RE)].flatMap((m) => m[1].split(/\s*[,;]\s*/).map((s) => s.trim()));
}

const needs = (r: Route) => ({ sql: r === "SQL" || r === "SQL+RAG", rag: r === "RAG" || r === "SQL+RAG" });

export function checkFormat(answer: string, sourceIds: string[], route: Route | undefined, expectedRoute: Route, expectedFormat: AnswerFormat): FormatCheck {
  const text = answer.trim();
  const noInfo = text.replace(/\.$/, "") === NO_INFO;
  const cited = citedIds(text);
  const citationsValid = noInfo || (cited.every((id) => sourceIds.includes(id)) && (sourceIds.length === 0 || cited.length > 0));
  const want = needs(expectedRoute);
  const got = route ? needs(route) : { sql: false, rag: false };
  const routeOk = !!route && (!want.sql || got.sql) && (!want.rag || got.rag) && (want.sql || want.rag || route === expectedRoute);
  const markdownOk = text.length > 0 && (expectedFormat !== "table" || noInfo || /^\s*\|.*\|\s*$/m.test(text) && /\|\s*:?-{3,}/.test(text));
  return { citationsValid, routeOk, markdownOk, score: mean([citationsValid, routeOk, markdownOk].map(Number)) };
}
