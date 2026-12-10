import "server-only";
import type { Source, ToolContext } from "../agent/types";
import { loadConfig } from "../config";
import { makeLogger } from "../logger";
import { withSpan } from "../obs/tracing";
import { runOne, type PlaybookAgent } from "../playbook/run";
import { parseAnalysis, score, type Scored } from "./score";

export const MAX_QUESTION_CHARS = 500;
const CITE_RE = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

export interface DecisionResult extends Scored { sources: Source[] }

/** One tool-using agent (the playbook agent loop) that gathers evidence and proposes options, criteria and 1-5 scores. */
const AGENT: PlaybookAgent = {
  id: "decision_analyst",
  objective: [
    "Analyse the sales decision in input.question using the tools (SQL facts, knowledge-base policy/playbook).",
    "Gather real evidence first; cite every evidence value with its [S#] marker.",
    "Propose 2-5 realistic options and 3-6 decision criteria with positive weights (any scale; they are normalised).",
    "Score every option on every criterion with an integer 1 (poor) to 5 (excellent), with a one-line rationale. Omit a score you cannot support instead of guessing.",
    'Key formats: criteria = [{"name","weight","why"}]; options = [{"name","summary","scores":[{"criterion","score","rationale"}]}];',
    'evidence = [{"signal","value","source"}]; risks = ["..."]; next_steps = [{"title","detail","impact":"high|medium|low","owner","due"}] (2-5, concrete, ordered);',
    "missing = data you needed but could not find. decision = the decision restated in one sentence.",
  ].join(" "),
  tools: ["describe_schema", "run_sql", "lookup_customer", "lookup_deal", "revenue_analysis", "pipeline_report", "search_knowledge_base"],
  dependsOn: [],
  output: ["decision", "criteria", "options", "evidence", "risks", "next_steps", "missing"],
};

export const runDecision = (question: string, signal?: AbortSignal): Promise<DecisionResult> =>
  withSpan("decision.run", { "agent.route": "DECISION" }, async () => {
    const sources: Source[] = [];
    const ctx: ToolContext = {
      log: makeLogger(loadConfig().logLevel).child({ decision: true }),
      addSource(s) {
        const id = `S${sources.length + 1}`;
        sources.push({ ...s, id } as Source);
        return id;
      },
    };
    const { output } = await runOne(AGENT, { question }, {}, ctx, signal);
    const scored = score(parseAnalysis(output));

    const cited = new Set<string>();
    const text = JSON.stringify([scored.evidence, scored.nextSteps, scored.options.map((o) => o.cells)]);
    for (const m of text.matchAll(CITE_RE)) for (const id of m[1].split(/[,;]\s*/)) cited.add(id.trim());
    return { ...scored, sources: sources.map((s) => ({ ...s, cited: cited.has(s.id) })) };
  });
