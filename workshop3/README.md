# Workshop 3 - Agentic AI Design

This workshop teaches how to use agentic architecture for planning and reasoning, and playbook execution.

---

> Run `/clear` in the Claude prompt.

---

## Planning and Reasoning

### 1. Reproduce the gap

In the chat window, ask:

```
We have 5 sales opportunities.
Identify which deals are most likely to close this month,
which deals need attention, and recommend the next actions.
```

Output will be:

**Screenshot:**

![Baseline output](image.png)

### 2. Fix it with Claude Code

Paste into Claude Code:

````
Enhance the existing Agent by integrating LangGraph-based Planning, Execution and Reasoning stages. Do not create a new agent or duplicate existing functionality.

- **Planning:** Break user queries into actionable analytical tasks.
- **Execution:** Execute required SQL queries and retrieve data.
- **Reasoning:** Evaluate results, identify risks, prioritize opportunities and recommend actions.
- **Replanning:** Revise the plan if information is insufficient (maximum two iterations).

Use LangGraph StateGraph with shared state and conditional edges.

### UI Updates
Add live stage progress indicators to the existing chat interface:
- Planning – In Progress / Completed
- Execution – In Progress / Completed
- Reasoning – In Progress / Completed

**Backend-to-UI Streaming:**
- Stream actual LangGraph node status updates to the frontend using the existing streaming mechanism.
- Update stage indicators as nodes start and complete.
- Show checkmarks for completed stages and highlight the active stage.
- Reflect replanning iterations where applicable.
- Do not simulate progress or hardcode stage transitions.
- Display final recommendations only when processing completes.

Reuse the existing agent, tools, SQL connections, streaming infrastructure, UI components and project architecture. Avoid unrelated changes.
````

### 3. Verify

Ask the **same question** again:

```
We have 5 sales opportunities.
Identify which deals are most likely to close this month,
which deals need attention, and recommend the next actions.
```

Stage indicators should show live progress, then the final recommendations, naming individual deals. Many sample deals have November 2026 close dates, so "this month" can return overdue ones. In case of error, please stop the web and start again. Output should look like:

**Screenshot:**

![Planning and reasoning output](image-1.png)

**Code used:**

![Code used](image-2.png)

---

## Playbook Execution - Enterprise Sales Assessment

### 1. Reproduce the gap

In the chat window, ask:

```
Run an enterprise sales assessment for Marlowe Credit Group (marlowecredit.com), industry: financial services.
```

Output will be: the agent answers ad hoc. No playbook, no agent trace, no structured report.

**Screenshot:**

![alt text](image-6.png)

### 2. Define the playbook

Open `workshop2/sales-intelligence-app/src/lib/playbook/enterprise_sales_assessment.md` (it exists but is empty) and copy the below content into it:

````
# Enterprise Sales Opportunity Assessment

version: 1.0
description: Research a prospective customer and identify potential sales opportunities.
input: company_name, website, industry

## company_research
objective: Research the target company. Use the knowledge base for any existing intelligence (meeting notes, lead intake notes, market trends). Say so when nothing is found; never invent facts.
tools: search_knowledge_base
output: company_profile, industry, business_model, key_challenges

## sales_intelligence
objective: Retrieve existing sales intelligence for the company: whether it is already a customer, deal and revenue history, and open opportunities.
tools: lookup_customer, lookup_deal, pipeline_report
output: existing_customers, sales_history, existing_opportunities

## opportunity_analysis
objective: Combine the company research and existing sales intelligence. Identify the main opportunity areas and give an opportunity_score from 1 to 10 with a one-line reason.
depends_on: company_research, sales_intelligence
output: opportunity_areas, opportunity_score

## solution_mapping
objective: Map the identified opportunity areas to our offerings. Cite product docs and pricing from the knowledge base as supporting evidence.
tools: search_knowledge_base
depends_on: opportunity_analysis
output: recommended_products, solution_fit, supporting_evidence

## sales_strategy
objective: Prepare the sales engagement strategy: how to approach the account, who to involve, and the next concrete actions.
depends_on: solution_mapping
output: engagement_strategy, next_actions, sales_assessment

## final_output
format: structured_report
sections: company_profile, opportunity_analysis, recommended_solutions, sales_strategy, next_actions
````

### 3. Fix it with Claude Code

Paste into Claude Code:

````
In `workshop2/sales-intelligence-app`, implement the playbook runner. The playbook definition already exists at `src/lib/playbook/enterprise_sales_assessment.md`. Do not change `agent/run.ts`.

1. Create `src/lib/playbook/run.ts`:
   - `parsePlaybook(md)`: split on `## `, parse `key: value` lines (`objective`, `tools`, `depends_on`, `output`). `## final_output` holds `format` and `sections`. The top-level `input:` line lists the inputs.
   - Throw on unknown tool (check against `TOOLS`), unknown `depends_on`, or cycle.
   - `runPlaybook(pb, input)`: group agents into waves by `depends_on` and run each wave with `Promise.all`.
   - Each agent runs an LLM tool-loop (max 4 steps) with tools limited to its allowlist. It gets the objective, the input and upstream outputs. It returns JSON keyed by its `output` fields.
   - Final step renders the `final_output` sections as markdown.
   - Reuse `executeTool` and `openAiTools` from `src/lib/tools/index.ts`.
   - Load the playbook with `fs` from `process.cwd()`, like `FEW_SHOT_PATH` in `agent/prompt.ts`.

2. Create `src/app/api/playbook/route.ts`:
   - POST `{company_name, website, industry}` returns `{agents, report}`.
   - Copy the validation style from `api/chat/route.ts`. Runtime nodejs.

3. Integrate playbook execution into the existing chat experience:
   - When a user request matches a defined playbook, invoke it automatically. Do this in the chat route or a thin wrapper, not inside `agent/run.ts`.
   - `runPlaybook` emits `agent_start` / `agent_end` events per agent. Stream them over the existing chat stream, reusing its event types in `agent/types.ts` and `chatState.ts`.
   - Show a compact execution trace in the existing UI (extend `StageProgress.tsx`): selected playbook, participating agents, stages, progress, intermediate results.
   - Show the final report as a normal assistant message in the conversation. Preserve the current UI.
   - Example question that must trigger the `enterprise_sales_assessment` playbook:
     > "Run an enterprise sales assessment for Contoso (contoso.com), industry: manufacturing."

     Expected: the chat route extracts `company_name=Contoso`, `website=contoso.com`, `industry=manufacturing`, runs the playbook, streams the trace (`company_research` + `sales_intelligence` in parallel, then `opportunity_analysis`, `solution_mapping`, `sales_strategy`), then posts the final report.
   - A normal question such as "Show the top 5 open deals" must still go through the existing agent, not the playbook.

4. Write the tests with parallel subagents (one `Agent` call per test area, all in one message, no shared files):
   - `src/lib/playbook/run.test.ts` (vitest, mocked OpenAI): parse valid file, bad tool rejected, cycle rejected, waves are `[[company_research, sales_intelligence], [opportunity_analysis], [solution_mapping], [sales_strategy]]`, upstream output reaches dependents, tool allowlist enforced, agents in one wave actually run concurrently.
   - `src/app/api/playbook/route.test.ts`: input validation (missing field returns 400), happy path returns `{agents, report}`.
   - Chat trigger test: the example question above invokes the playbook, "Show the top 5 open deals" does not.
   - Merge the results and run them together.

   Improve robustness: enforce tool allowlists at execution time; reject duplicate agents; support streaming events and cancellation via `emit` and `signal`; implement regex-first chat routing with conditional LLM extraction fallback; define explicit API error handling (400/503/500); show wave-based progress with intermediate results; test concurrency, routing failures, four-step limits, and execution errors. Verify frozen files remain untouched.
````

### 4. Verify

Ask the **same question** again:

```
Run an enterprise sales assessment for Marlowe Credit Group (marlowecredit.com), industry: financial services.
```

The trace should show `company_research` and `sales_intelligence` running in parallel, then `opportunity_analysis`, `solution_mapping`, `sales_strategy`, followed by the final report as an assistant message. Then ask `Show the top 5 open deals` - it must use the normal agent, no playbook trace, and list five individual deals.

**Screenshot:**

![alt text](image-7.png)

---

## Next

Go to [Workshop 4](../workshop4/README.md).
