import { describe, expect, it } from "vitest";
import { parseDraft, parseJsonObject, parseRecommendation } from "./parse";

const good = {
  summary: "ctx [S1]",
  criteria: [{ name: "A", weight: 2, rationale: "r" }, { name: "B", weight: "1", rationale: "r" }],
  options: [
    { name: "X", description: "d", risks: ["r1"], scores: [{ criterion: "A", score: 4, rationale: "x" }, { criterion: "B", score: "3", rationale: "y" }] },
    { name: "Y", description: "d", scores: [] },
  ],
};

describe("parseJsonObject", () => {
  it("accepts fenced and prose-wrapped JSON, rejects arrays and junk", () => {
    expect(parseJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonObject('Here: {"a":1} done')).toEqual({ a: 1 });
    expect(parseJsonObject("[1]")).toBeUndefined();
    expect(parseJsonObject("nope")).toBeUndefined();
  });
});

describe("parseDraft", () => {
  it("parses a valid draft and coerces numeric strings", () => {
    const d = parseDraft(JSON.stringify(good));
    expect(d.criteria[1].weight).toBe(1);
    expect(d.options[0].scores[1].score).toBe(3);
    expect(d.options[1].risks).toEqual([]);
  });
  it.each([
    ["not json", "not a JSON object"],
    [JSON.stringify({ ...good, criteria: [good.criteria[0]] }), "criteria"],
    [JSON.stringify({ ...good, criteria: [good.criteria[0], { ...good.criteria[0] }] }), "unique"],
    [JSON.stringify({ ...good, criteria: [good.criteria[0], { name: "B", weight: 0 }] }), "positive"],
    [JSON.stringify({ ...good, options: [good.options[0]] }), "options"],
    [JSON.stringify({ ...good, options: [good.options[0], { ...good.options[0] }] }), "unique"],
  ])("rejects %#", (text, msg) => {
    expect(() => parseDraft(text)).toThrow(new RegExp(msg));
  });
});

describe("parseRecommendation", () => {
  it("normalises impact, defaults owner/due and caps steps at 5", () => {
    const steps = Array.from({ length: 7 }, (_, i) => ({ action: `a${i}`, impact: "high" }));
    const r = parseRecommendation(JSON.stringify({ rationale: "why", next_steps: [{ action: "x", impact: "weird" }, ...steps] }));
    expect(r.nextSteps).toHaveLength(5);
    expect(r.nextSteps[0]).toEqual({ action: "x", owner: "Unassigned", due: "Unscheduled", impact: "Medium" });
    expect(r.nextSteps[1].impact).toBe("High");
  });
  it("rejects a missing rationale or empty steps", () => {
    expect(() => parseRecommendation(JSON.stringify({ next_steps: [{ action: "x" }] }))).toThrow(/rationale/);
    expect(() => parseRecommendation(JSON.stringify({ rationale: "r", next_steps: [] }))).toThrow(/next step/);
  });
});
