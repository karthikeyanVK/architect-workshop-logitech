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
| **`prototype` skill** | Type `/` in Claude Code | `prototype` listed |
| **`pstack` plugin** | Type `/` in Claude Code | `pstack:*` commands listed |

Install steps for the `prototype` skill and `pstack` plugin are in [Workshop 1 → Prerequisites](workshop1/README.md#prerequisites).

> **Note:** "command not found" / "not recognized" means not installed. Install first.

---

## Setup

**1. Clone repo**

```bash
git clone https://github.com/karthikeyanVK/seniorai-workshop.git
```

**2. Enter folder**

```bash
cd seniorai-workshop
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

| # | Workshop | Topic | Status |
|---|----------|-------|--------|
| 1 | [Job Pipeline Setup and Run](workshop1/README.md) | TBD | Draft |
| 2 | [Workshop 2](workshop2/readme.md) | TBD | Planned |
| 3 | [Workshop 3](workshop3/README.md) | TBD | Planned |
| 4 | [Workshop 4](workshop4/README.md) | TBD | Planned |
| 5 | [Workshop 5](workshop5/README.md) | MCP: create, expose & `/sales-plan` | Planned |
| 6 | [Workshop 6](workshop6/README.md) | pstack and Verification | Planned |
| 7 | [Workshop 7](workshop7/README.md) | UI Prototyping with `/prototype` | Planned |
