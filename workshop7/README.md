# Workshop 7 — Eval, Observability & Monitoring with Worktree Isolation

Evaluate LLM + RAG quality, then add observability and monitoring so the agent is production-ready.

## Approach: two subagents in isolated worktrees, one prompt

Eval and Observability are independent. One session fans out two subagents with `isolation: "worktree"`. Each gets its own folder and branch, so they can't overwrite each other's files. Both run in the background while the main session stays free. When both finish, the main session merges, fixes conflicts and runs the tests. You validate once, on `main`.

Flow:
1. Give the single prompt below (Part 1).
2. Agents build in parallel, then the main session merges.
3. Run the eval (Part 2).
4. Start the app and view the Evaluation page and Observability dashboard (Part 3).

---

## Part 1 — Build with worktree isolation (subagents in parallel)

> Run `/clear` in the Claude prompt.

> **Commit first.** Worktree agents start from your last commit, not your working folder. If Workshops 2-6 are uncommitted, the agents build on the original starter code. From the repo root run `git add -A && git commit -m "workshops 2-6"` (`.env` is git-ignored).

Then paste:

```text
/plan Use two subagents with worktree isolation and run them in parallel. In each worktree, copy `.env` from the main checkout and run `npm install` first. Work in parallel inside each agent wherever possible.

Agent A — Evaluation (LLM & RAG) for the existing Sales Intelligence Agent:

LLM Evaluation:
- Correctness, relevance, groundedness, consistency and format adherence.
- Use test questions with expected answers and scoring criteria.

RAG Evaluation:
- Context precision, context recall, MRR, faithfulness and answer relevance.
- Evaluate retrieved documents against ground-truth relevance labels.

Create a test dataset based on existing sales KB and SQL data. Generate a consolidated JSON/CSV report with individual scores and overall metrics, written under `eval/rerank/reports/`. Give me npm scripts `build:rerank-dataset` and `test:rerank`, with detailed RAG and LLM scores.

Add an Evaluation Reports page to the existing app that automatically discovers and displays report folders, metrics, test results, comparisons, timestamps and detailed results. Include summary cards, charts, filters and report details. Newly generated reports must appear automatically without manual configuration.

Agent B — Observability for the existing Sales Intelligence Agent:

Implement end-to-end tracing across LangGraph nodes, LLM calls, SQL execution, RAG retrieval and agent orchestration.

Capture:
- Request ID and execution flow.
- Node start/end times and duration.
- LLM model, token usage and API latency.
- SQL execution time, rows returned and errors.
- Retrieval performance and document references.
- Agent failures, retries and total execution cost.

Add an Observability dashboard to the existing UI showing execution traces, latency, token consumption, error rates and agent status. Use structured logging and OpenTelemetry-compatible tracing. Never log sensitive data or credentials.

Both agents: reuse existing architecture, connections and UI components. Avoid modifying agent functionality and unrelated changes.

When both finish, merge both branches into main, fix any conflicts (expect a small routes/nav conflict, since both add a page), and run the tests.
```

Approve the plan. The agents run in the background. A worktree where nothing changed is cleaned up automatically.

---

## Part 2 — Run the eval (on `main`, after the merge)

In the `sales-intelligence-app` folder.

### 1. Build the dataset

```bash
npm run build:rerank-dataset
```

Output:

![Rerank dataset build output](image.png)

### 2. Run RAG retrieval evaluation

```bash
npm run test:rerank
```

Output:

![Rerank evaluation output](image-2.png)

---

## Part 3 — Validate on `main`

```bash
npm run dev
```

Send a few agent questions first so traces show up in the dashboard.

### 1. View details in the Evaluation page

Click the evaluation link to open the report details:

![Evaluation report details](image-3.png)

### 2. View the Observability dashboard

Navigate to **Observability** in the web app.

Output:

![Observability dashboard](image-1.png)

Both nav entries should be present after the merge. Fix any bug on `main` and commit.
