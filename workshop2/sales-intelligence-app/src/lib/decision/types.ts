import type { Source } from "../agent/types";

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;
export const MIN_CRITERIA = 2;
export const MAX_CRITERIA = 6;
export const SCORE_MIN = 1;
export const SCORE_MAX = 5;

export type Impact = "High" | "Medium" | "Low";
export type ConfidenceLevel = "High" | "Medium" | "Low";

export interface DecisionInput {
  question: string;
  /** Options the user wants compared. When empty the agent proposes them. */
  options?: string[];
}

/** What the model proposes: names, raw weights and 1-5 scores. Nothing numeric derived from these comes from the model. */
export interface DraftScore { criterion: string; score: number; rationale: string }
export interface Draft {
  summary: string;
  criteria: { name: string; weight: number; rationale: string }[];
  options: { name: string; description: string; risks: string[]; scores: DraftScore[] }[];
}

export interface Criterion { id: string; name: string; /** Normalised, sums to 1. */ weight: number; rationale: string }
export interface Cell { score: number; rationale: string; /** Valid source ids found in the rationale. */ cites: string[] }
export interface OptionRow {
  id: string;
  name: string;
  description: string;
  risks: string[];
  /** Keyed by criterion id. */
  cells: Record<string, Cell>;
  /** Weighted total on the 1-5 scale, 2 decimals. */
  total: number;
  rank: number;
}

export interface Confidence {
  /** 0-100. */
  score: number;
  level: ConfidenceLevel;
  factors: string[];
}

export interface NextStep { action: string; owner: string; due: string; impact: Impact }

export interface DecisionResult {
  question: string;
  summary: string;
  criteria: Criterion[];
  options: OptionRow[];
  recommendation: { optionId: string; title: string; rationale: string; confidence: Confidence };
  nextSteps: NextStep[];
  sources: Source[];
  /** One line per tool call the agent made. */
  activity: string[];
}

export type DecisionErrorCode = "invalid_input" | "invalid_draft" | "aborted" | "agent_failed";

export class DecisionError extends Error {
  constructor(public code: DecisionErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DecisionError";
  }
}
