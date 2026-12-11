import { describe, expect, it } from "vitest";
import { buildMatrix, citesIn, computeConfidence, normalizeWeights, stripUnknownCites, weightedTotal } from "./score";
import { DecisionError, type Draft } from "./types";

const valid = new Set(["S1", "S2", "S3"]);
const sc = (criterion: string, score: number, rationale = "") => ({ criterion, score, rationale });
const draft = (over: Partial<Draft> = {}): Draft => ({
  summary: "s",
  criteria: [{ name: "Revenue", weight: 3, rationale: "" }, { name: "Risk", weight: 1, rationale: "" }],
  options: [
    { name: "A", description: "", risks: [], scores: [sc("Revenue", 5, "big [S1]"), sc("Risk", 1, "risky [S2]")] },
    { name: "B", description: "", risks: [], scores: [sc("Revenue", 3, "ok [S3]"), sc("Risk", 5, "safe [S9]")] },
  ],
  ...over,
});

describe("weights and totals", () => {
  it("normalises weights to sum 1", () => {
    expect(normalizeWeights([3, 1])).toEqual([0.75, 0.25]);
    expect(normalizeWeights([40, 40, 20]).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
  it("rejects zero, negative and non-finite weights", () => {
    for (const w of [[1, 0], [1, -2], [1, NaN], []]) expect(() => normalizeWeights(w)).toThrow(DecisionError);
  });
  it("computes the weighted total", () => {
    expect(weightedTotal([0.75, 0.25], [5, 1])).toBe(4);
  });
});

describe("citations", () => {
  it("finds only known ids, including grouped markers", () => {
    expect(citesIn("a [S1] b [S2, S3] c [S9]", valid).sort()).toEqual(["S1", "S2", "S3"]);
  });
  it("strips unknown markers but keeps known ones", () => {
    expect(stripUnknownCites("x [S1] y [S9] z [S2, S9]", valid)).toBe("x [S1] y z [S2]");
  });
});

describe("buildMatrix", () => {
  it("computes totals, ranks and the winner in code", () => {
    const m = buildMatrix(draft(), valid);
    const [a, b] = m.options;
    expect(a.total).toBe(4); // 0.75*5 + 0.25*1
    expect(b.total).toBe(3.5); // 0.75*3 + 0.25*5
    expect([a.rank, b.rank]).toEqual([1, 2]);
    expect(m.winnerId).toBe(a.id);
    expect(m.criteria.map((c) => c.weight)).toEqual([0.75, 0.25]);
  });
  it("clamps and rounds scores into 1-5", () => {
    const d = draft();
    d.options[0].scores = [sc("Revenue", 9), sc("Risk", 0.2)];
    const m = buildMatrix(d, valid);
    expect(Object.values(m.options[0].cells).map((c) => c.score)).toEqual([5, 1]);
  });
  it("matches criteria case-insensitively and drops dangling citations", () => {
    const d = draft();
    d.options[1].scores[1].criterion = "  risk ";
    const m = buildMatrix(d, valid);
    const cell = Object.values(m.options[1].cells)[1];
    expect(cell.score).toBe(5);
    expect(cell.cites).toEqual([]);
    expect(cell.rationale).toBe("safe");
  });
  it("throws when a score is missing or not a number", () => {
    const missing = draft();
    missing.options[0].scores.pop();
    expect(() => buildMatrix(missing, valid)).toThrow(/no score for criterion/);
    const nan = draft();
    nan.options[0].scores[0].score = NaN;
    expect(() => buildMatrix(nan, valid)).toThrow(/not a number/);
  });
  it("ties share a rank and prefer the option with fewer weak scores", () => {
    const d = draft({ criteria: [{ name: "X", weight: 1, rationale: "" }, { name: "Y", weight: 1, rationale: "" }] });
    d.options[0].scores = [sc("X", 5), sc("Y", 1)]; // 3.0 with a weak score
    d.options[1].scores = [sc("X", 3), sc("Y", 3)]; // 3.0, no weak score
    const m = buildMatrix(d, valid);
    expect(m.options.map((o) => o.rank)).toEqual([1, 1]);
    expect(m.winnerId).toBe(m.options[1].id);
    expect(m.confidence.factors.join(" ")).toMatch(/tied/);
  });
});

describe("computeConfidence", () => {
  it("is High with a clear lead and full evidence", () => {
    const c = computeConfidence({ margin: 1.2, citedCells: 8, totalCells: 8, sourceCount: 5 });
    expect(c).toMatchObject({ score: 100, level: "High" });
  });
  it("is Low and capped at 30 with no evidence, whatever the margin", () => {
    const c = computeConfidence({ margin: 3, citedCells: 0, totalCells: 8, sourceCount: 0 });
    expect(c.score).toBeLessThanOrEqual(30);
    expect(c.level).toBe("Low");
    expect(c.factors.join(" ")).toMatch(/No evidence/);
  });
  it("drops as the lead shrinks", () => {
    const at = (margin: number) => computeConfidence({ margin, citedCells: 4, totalCells: 8, sourceCount: 2 }).score;
    expect(at(0)).toBeLessThan(at(0.5));
    expect(at(0.5)).toBeLessThan(at(1));
  });
  it("handles an empty matrix", () => {
    expect(computeConfidence({ margin: 0, citedCells: 0, totalCells: 0, sourceCount: 0 }).level).toBe("Low");
  });
});
