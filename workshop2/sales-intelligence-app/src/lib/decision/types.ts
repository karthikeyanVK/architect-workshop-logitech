export interface Criterion {
  label: string;
  weight: number;
  scores: Record<string, number>;
  evidence: string;
}

export interface NextStep {
  owner: string;
  action: string;
  due: string;
  impact: string;
}

/** Raw LLM output before deterministic scoring. */
export interface DecisionProposal {
  question: string;
  options: string[];
  criteria: Criterion[];
  recommendation: string;
  reasoning: string;
  riskIfNotTaken?: string;
  nextSteps: NextStep[];
}

export interface ScoredOption {
  label: string;
  weightedTotal: number;
  rank: number;
}

/** Scored by code, never by the LLM. */
export interface ScoredDecisionMatrix {
  question: string;
  options: ScoredOption[];
  criteria: Criterion[];
  winner: string;
  recommendation: string;
  reasoning: string;
  riskIfNotTaken?: string;
  nextSteps: NextStep[];
  confidence: "High" | "Medium" | "Low";
  confidenceReason: string;
}
