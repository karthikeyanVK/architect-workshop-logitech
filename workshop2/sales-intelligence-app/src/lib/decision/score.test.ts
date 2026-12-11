import { describe, expect, it } from "vitest";
import { computeConfidence, computeScored, normalizeWeights, scoreMatrix } from "./score";
import type { DecisionProposal } from "./types";

describe("normalizeWeights", () => {
  it("normalizes weights to sum to 1", () => {
    const result = normalizeWeights([
      { label: "A", weight: 2, scores: {}, evidence: "" },
      { label: "B", weight: 3, scores: {}, evidence: "" },
    ]);
    const total = result.reduce((s, c) => s + c.weight, 0);
    expect(total).toBeCloseTo(1);
    expect(result[0].weight).toBeCloseTo(0.4);
    expect(result[1].weight).toBeCloseTo(0.6);
  });

  it("gives equal weights when all are zero or negative", () => {
    const result = normalizeWeights([
      { label: "A", weight: 0, scores: {}, evidence: "" },
      { label: "B", weight: -1, scores: {}, evidence: "" },
    ]);
    expect(result[0].weight).toBeCloseTo(0.5);
    expect(result[1].weight).toBeCloseTo(0.5);
  });

  it("returns empty array for empty input", () => {
    expect(normalizeWeights([])).toEqual([]);
  });
});

describe("computeScored", () => {
  it("ranks options by weighted total descending", () => {
    const criteria = [
      { label: "Strategic value", weight: 0.6, scores: { Approve: 5, Decline: 2 }, evidence: "" },
      { label: "Cost", weight: 0.4, scores: { Approve: 2, Decline: 5 }, evidence: "" },
    ];
    const result = computeScored(["Approve", "Decline"], criteria);
    // Approve: 0.6*5 + 0.4*2 = 3+0.8 = 3.8
    // Decline: 0.6*2 + 0.4*5 = 1.2+2 = 3.2
    expect(result[0].label).toBe("Approve");
    expect(result[0].weightedTotal).toBeCloseTo(3.8);
    expect(result[0].rank).toBe(1);
    expect(result[1].rank).toBe(2);
  });

  it("defaults missing scores to 3", () => {
    const criteria = [{ label: "X", weight: 1, scores: { A: 4 }, evidence: "" }];
    const result = computeScored(["A", "B"], criteria);
    expect(result.find((o) => o.label === "B")?.weightedTotal).toBeCloseTo(3);
  });

  it("clamps out-of-range scores to 3", () => {
    const criteria = [{ label: "X", weight: 1, scores: { A: 99 }, evidence: "" }];
    const result = computeScored(["A"], criteria);
    expect(result[0].weightedTotal).toBeCloseTo(3);
  });
});

describe("computeConfidence", () => {
  it("returns High for a strong winner with 2+ cited criteria", () => {
    const scored = [
      { label: "A", weightedTotal: 4.0, rank: 1 },
      { label: "B", weightedTotal: 3.0, rank: 2 },
    ];
    const criteria = [
      { label: "X", weight: 0.5, scores: {}, evidence: "[S1]" },
      { label: "Y", weight: 0.5, scores: {}, evidence: "[S2]" },
    ];
    const { confidence } = computeConfidence(scored, criteria);
    expect(confidence).toBe("High");
  });

  it("returns Medium for a moderate winner without enough citations", () => {
    const scored = [
      { label: "A", weightedTotal: 3.0, rank: 1 },
      { label: "B", weightedTotal: 2.5, rank: 2 },
    ];
    const criteria = [{ label: "X", weight: 1, scores: {}, evidence: "" }];
    const { confidence } = computeConfidence(scored, criteria);
    expect(confidence).toBe("Medium");
  });

  it("returns Low for a weak winner or tiny gap", () => {
    const scored = [
      { label: "A", weightedTotal: 2.1, rank: 1 },
      { label: "B", weightedTotal: 2.0, rank: 2 },
    ];
    const criteria = [{ label: "X", weight: 1, scores: {}, evidence: "" }];
    const { confidence } = computeConfidence(scored, criteria);
    expect(confidence).toBe("Low");
  });

  it("returns Low for empty inputs", () => {
    const { confidence } = computeConfidence([], []);
    expect(confidence).toBe("Low");
  });
});

describe("scoreMatrix", () => {
  it("scores a full proposal deterministically", () => {
    const proposal: DecisionProposal = {
      question: "Should we approve the discount?",
      options: ["Approve at 25%", "Decline"],
      criteria: [
        { label: "ARR preserved", weight: 0.5, scores: { "Approve at 25%": 5, Decline: 1 }, evidence: "[S1]" },
        { label: "Margin impact", weight: 0.5, scores: { "Approve at 25%": 3, Decline: 5 }, evidence: "[S2]" },
      ],
      recommendation: "Approve at 25%",
      reasoning: "ARR at risk outweighs margin concern",
      nextSteps: [{ owner: "VP Sales", action: "Submit approval", due: "this week", impact: "$1.4M ARR" }],
    };
    const result = scoreMatrix(proposal);
    // Approve: 0.5*5 + 0.5*3 = 4.0
    // Decline: 0.5*1 + 0.5*5 = 3.0
    expect(result.winner).toBe("Approve at 25%");
    expect(result.options[0].weightedTotal).toBeCloseTo(4.0);
    expect(result.options[0].label).toBe("Approve at 25%");
    expect(result.recommendation).toBe("Approve at 25%");
    expect(result.confidence).toBe("High");
    expect(result.nextSteps).toHaveLength(1);
  });

  it("propagates riskIfNotTaken when present", () => {
    const proposal: DecisionProposal = {
      question: "Go or no-go?",
      options: ["Go", "No-Go"],
      criteria: [{ label: "Market size", weight: 1, scores: { Go: 4, "No-Go": 2 }, evidence: "" }],
      recommendation: "Go",
      reasoning: "Large market",
      riskIfNotTaken: "Miss the window",
      nextSteps: [],
    };
    expect(scoreMatrix(proposal).riskIfNotTaken).toBe("Miss the window");
  });
});
