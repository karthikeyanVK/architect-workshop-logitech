import { describe, expect, it } from "vitest";
import { parseAnalysis, score } from "./score";

const sc = (criterion: string, score: unknown) => ({ criterion, score, rationale: `${criterion} why` });
const raw = (over: Record<string, unknown> = {}) => ({
  decision: "Pick a path",
  criteria: [{ name: "Margin", weight: 3, why: "" }, { name: "Speed", weight: 1, why: "" }],
  options: [
    { name: "A", summary: "a", scores: [sc("Margin", 5), sc("Speed", 1)] },
    { name: "B", summary: "b", scores: [sc("Margin", 2), sc("Speed", 5)] },
  ],
  evidence: [{ signal: "s", value: "1 [S1]", source: "[S1]" }],
  risks: ["r"],
  next_steps: [{ title: "Do it", detail: "d", impact: "high", owner: "AE", due: "Fri" }],
  missing: [],
  ...over,
});

describe("parseAnalysis", () => {
  it("drops bad weights and duplicate criteria, nulls bad scores", () => {
    const a = parseAnalysis(raw({
      criteria: [{ name: "Margin", weight: 3 }, { name: "margin", weight: 1 }, { name: "Bad", weight: -1 }, { name: "Speed", weight: "2" }],
      options: [
        { name: "A", scores: [sc("Margin", 6), sc("Speed", 4)] },
        { name: "B", scores: [sc("Margin", 2.5)] },
      ],
    }));
    expect(a.criteria.map((c) => c.name)).toEqual(["Margin", "Speed"]);
    expect(a.options[0].cells.map((c) => c.score)).toEqual([null, 4]);
    expect(a.options[1].cells.map((c) => c.score)).toEqual([null, null]);
  });

  it("defaults unknown impact to medium and drops steps without a title", () => {
    const a = parseAnalysis(raw({ next_steps: [{ title: "x", impact: "huge" }, { detail: "no title" }] }));
    expect(a.nextSteps).toEqual([{ title: "x", detail: "", impact: "medium", owner: "", due: "" }]);
  });

  it("throws when fewer than 2 options or criteria remain", () => {
    expect(() => parseAnalysis(raw({ options: [{ name: "A", scores: [] }] }))).toThrow(/fewer than 2 options/);
    expect(() => parseAnalysis(raw({ criteria: [{ name: "Margin", weight: 1 }] }))).toThrow(/fewer than 2 usable criteria/);
    expect(() => parseAnalysis({})).toThrow();
  });
});

describe("score", () => {
  it("normalises weights, computes totals and ranks best first", () => {
    const s = score(parseAnalysis(raw()));
    expect(s.criteria.map((c) => c.weight)).toEqual([0.75, 0.25]);
    expect(s.options.map((o) => [o.name, o.rank, o.total])).toEqual([["A", 1, 4], ["B", 2, 2.75]]);
    expect(s.recommended).toBe("A");
  });

  it("counts a missing score as 1 and lowers confidence", () => {
    const s = score(parseAnalysis(raw({ options: [
      { name: "A", scores: [sc("Margin", 5)] },
      { name: "B", scores: [sc("Margin", 2), sc("Speed", 5)] },
    ] })));
    expect(s.options[0].total).toBeCloseTo(0.75 * 5 + 0.25 * 1);
    expect(s.confidence.reasons).toContain("1 unscored cell");
  });

  it("is High only with a clear lead, 3+ cited evidence and no gaps", () => {
    const ev = [1, 2, 3].map((n) => ({ signal: "s", value: `v [S${n}]`, source: "" }));
    expect(score(parseAnalysis(raw({ evidence: ev }))).confidence.level).toBe("High");
    expect(score(parseAnalysis(raw({ evidence: ev, missing: ["pricing"] }))).confidence.level).toBe("Medium");
  });

  it("is Low when evidence is uncited or the top two are close", () => {
    expect(score(parseAnalysis(raw({ evidence: [{ signal: "s", value: "no cite", source: "" }] }))).confidence.level).toBe("Low");
    const close = raw({ options: [
      { name: "A", scores: [sc("Margin", 3), sc("Speed", 3)] },
      { name: "B", scores: [sc("Margin", 3), sc("Speed", 3)] },
    ] });
    expect(score(parseAnalysis(close)).confidence.level).toBe("Low");
  });
});
