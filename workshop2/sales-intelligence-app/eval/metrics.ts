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
