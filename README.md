# Become a Senior AI Architect

> Go from calling an LLM to owning the production AI stack.

Your job is shifting from writing every line to managing AI: delegating work based on the task, moving from guided to full delegation, and setting up the right verification, the same checks you once ran by hand with your team, now applied to AI.

This series teaches you to:

- **Use agents to code for you**: build better and verify what they produce.
- **Code agents to work for you**: design, build and evaluate production agents.
- **Expose agents to other organizations**: publish them as services others can call.

Check all your prerequisites, then head to **Workshop 1**.

---

## Prerequisites

| Tool | Verify | Expected |
|------|--------|----------|
| **Node.js & npm** | `node -v` and `npm -v` | Version number printed - at least 20.x |
| **Git** | `git --version` | Version number printed |
| **Claude Code** | `claude --version` | Version number printed |
| **Azure Functions Core Tools** | `func --version` | 4.x printed. Install steps in Workshop 1 |
| **GitHub CLI** | `gh auth status` | Logged in. Used in Workshop 6 |
| **MCP Inspector** | `npx @modelcontextprotocol/inspector` | Opens inspector UI in browser (Ctrl+C to stop). Used in Workshop 4 |

> **Note:** "command not found" / "not recognized" means not installed. Install first.

---

## Setup

**1. Clone repo**

```bash
git clone https://github.com/karthikeyanVK/architect-workshop-logitech.git
```

**2. Enter folder**

```bash
cd architect-workshop-logitech
```

**3. Open in VS Code**

```bash
code .
```

**4. Open VS Code terminal** (`` Ctrl + ` `` if not open in VS Code), then start Claude:

```bash
claude --permission-mode auto
```

---

## Workshops

Start with Workshop 1: Job Pipeline setup.

| # | Workshop | Topic |
|---|----------|-------|
| 1 | [RAG & Data Ingestion](workshop1/README.md) | Load knowledge base, chunk data for RAG |
| 2 | [Sales Intelligence Agent](workshop2/readme.md) | Hybrid retrieval, prompt hardening, reranking, few-shot |
| 3 | [Agentic AI Design](workshop3/README.md) | Planning, reasoning, multi-agent orchestration, human-in-loop |
| 4 | [MCP: Create, Expose & Use](workshop4/README.md) | Wrap agent as MCP server, call via `/sales-plan` |
| 5 | [pstack and Verification](workshop5/README.md) | Agent builds verification, proves its own fixes |
| 6 | [UI Prototyping](workshop6/README.md) | Explore throwaway UI designs with `/prototype` |
| 7 | [Eval, Observability & Monitoring](workshop7/README.md) | Parallel worktree agents build evals and dashboards |
