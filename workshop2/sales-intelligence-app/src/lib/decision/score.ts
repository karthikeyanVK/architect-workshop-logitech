import type { Criterion, DecisionProposal, ScoredDecisionMatrix, ScoredOption } from "./types";

export function normalizeWeights(criteria: Criterion[]): Criterion[] {
  if (criteria.length === 0) return [];
  const total = criteria.reduce((s, c) => s + (Number.isFinite(c.weight) && c.weight > 0 ? c.weight : 0), 0);
  if (total <= 0) {
    const equal = 1 / criteria.length;
    return criteria.map((c) => ({ ...c, weight: equal }));
  }
  return criteria.map((c) => ({ ...c, weight: c.weight / total }));
}

export function computeScored(options: string[], criteria: Criterion[]): ScoredOption[] {
  const scored = options.map((label) => {
    const weightedTotal = criteria.reduce((sum, c) => {
      const raw = c.scores[label];
      const score = typeof raw === "number" && raw >= 1 && raw <= 5 ? raw : 3;
      return sum + c.weight * score;
    }, 0);
    return { label, weightedTotal, rank: 0 };
  });
  scored.sort((a, b) => b.weightedTotal - a.weightedTotal);
  scored.forEach((o, i) => { o.rank = i + 1; });
  return scored;
}

export function computeConfidence(
  scored: ScoredOption[],
  criteria: Criterion[],
): { confidence: "High" | "Medium" | "Low"; reason: string } {
  if (scored.length === 0 || criteria.length === 0) {
    return { confidence: "Low", reason: "No criteria or options provided" };
  }
  const winner = scored[0];
  const runnerUp = scored[1];
  const gap = runnerUp ? winner.weightedTotal - runnerUp.weightedTotal : 2;
  const citedCount = criteria.filter((c) => c.evidence?.includes("[S")).length;

  let confidence: "High" | "Medium" | "Low";
  if (winner.weightedTotal >= 3.5 && gap >= 0.5 && citedCount >= 2) {
    confidence = "High";
  } else if (winner.weightedTotal >= 2.5 && gap >= 0.3) {
    confidence = "Medium";
  } else {
    confidence = "Low";
  }

  const gapStr = runnerUp ? ` vs runner-up ${runnerUp.weightedTotal.toFixed(2)}` : "";
  const reason = `Winner scored ${winner.weightedTotal.toFixed(2)}/5.00${gapStr}; ${citedCount}/${criteria.length} criteria cited`;
  return { confidence, reason };
}

export function scoreMatrix(proposal: DecisionProposal): ScoredDecisionMatrix {
  const normalizedCriteria = normalizeWeights(proposal.criteria);
  const scored = computeScored(proposal.options, normalizedCriteria);
  const { confidence, reason } = computeConfidence(scored, normalizedCriteria);

  return {
    question: proposal.question,
    options: scored,
    criteria: normalizedCriteria,
    winner: scored[0]?.label ?? "",
    recommendation: proposal.recommendation,
    reasoning: proposal.reasoning,
    riskIfNotTaken: proposal.riskIfNotTaken,
    nextSteps: proposal.nextSteps ?? [],
    confidence,
    confidenceReason: reason,
  };
}
