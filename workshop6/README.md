# Workshop 6 - UI Prototyping with /prototype

This workshop teaches how to use Matt Pocock's `/prototype` skill to explore UI options for the Sales Intelligence Agent before committing to one design.

---

> Run `/clear` in the Claude prompt.

---

# Concept 1 - Prototype the Chat UI

`/prototype` builds a throwaway prototype to answer a design question. It uses mock data only. Prototype code is disposable: verify the idea, then rebuild it properly.

### 1. Prototype with Claude Code

Paste into Claude Code:

````
/prototype Create a standalone UI prototype with three selectable modes: Data Analyst, Playbook Agent, and Decision Workspace. Dynamically change descriptions and suggested questions. Clicking questions simulates conversations with realistic hardcoded mock responses, charts, tables, reports and recommendations. Serve it at the route /prototype-modes in the existing Next.js app. Use parallel agents to independently build each mode. No backend or database changes. Preserve existing sidebar, chat layout and dark theme.
````


---


### 2. Open the prototype

With `npm run dev` running in `workshop2/sales-intelligence-app`, open in the browser:

```
http://localhost:3000/prototype-modes
```

The page shows three mode tabs at the top: **Data Analyst**, **Playbook Agent** and **Decision Workspace**. Selecting a tab changes the description and the suggested questions. A **PROTOTYPE · MOCK DATA** badge is shown in the top right.

### 3. Verify each mode

Click each tab, then click a suggested question. The question populates the chat and a simulated answer renders from hardcoded mock data.

> The prototype is generated, so your layout and mock content will differ from the screenshots below. What matters: each tab changes the description and suggestions, and each suggestion plays a simulated answer.

**Data Analyst** - tool trace, summary, chart (donut) and table.

![Data Analyst output](image.png)

**Playbook Agent** - playbook run with agents grouped in waves, signal bars, report and retention plan.

![Playbook Agent output](image-1.png)

**Decision Workspace** - weighted decision matrix, recommendation with confidence and next steps.

![Decision Workspace output](image-2.png)

Once all three modes work, move to the next step.

---

# Tickets

Turn the Decision Workspace prototype into a real feature with the `/ship-feature` skill. It takes a requirement to a reviewable GitHub PR: preflight, issue, branch, implement, validate, commit, push, PR. It asks for approval at three points: create issue, create branch, open PR.

### 1. Prerequisites

- `git` and GitHub CLI signed in: `gh auth login`
- A repo with a GitHub remote you can push to. A clone of the workshop repo can't be pushed to: fork it first, or point `origin` at your own repo.

### 2. Install the skill

```bash
npx github:karthikeyanVK/ship-feature
```

Source: https://github.com/karthikeyanVK/ship-feature. Restart Claude Code after installing.

### 3. Ship the Decision Workspace

Paste into Claude Code:

````
/ship-feature Implement the "Decision Workspace" mode from the /prototype-modes prototype as a real feature: weighted decision matrix, recommendation with confidence and next steps. Use the prototype as the design reference; replace the hardcoded mock data with real data.
````

Answer the questions it asks (issue, branch, PR). When it finishes, open the PR link on your GitHub account and review it.

## Next

Go to [Workshop 7](../workshop7/README.md).
