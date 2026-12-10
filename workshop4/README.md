# Workshop 4 — MCP: Create, Expose & Use

Wrap the Sales Intelligence Agent as an MCP server, register it in Claude Code, and call it through a `/sales-plan` command.

---

## Part 1 — Create the MCP server

### 1. Generate the MCP server

Give the agent this prompt:

```text
Create an MCP (Model Context Protocol) server for the existing Sales Intelligence Agent using the official 
@modelcontextprotocol/sdk (TypeScript, stdio transport).

Expose these tools:
- plan_sales_query: takes a natural-language sales question, returns the Planning stage output (ordered analytical tasks) 
from the existing LangGraph planner.
- run_sql_query: runs a read-only SQL query through the existing SQL tool and guardrails, returns rows.
- search_sales_kb: searches the existing sales KB (RAG) and returns top documents with references.

Validate every tool input with a schema. Return clear errors, never stack traces. Do not log or return credentials.

Reuse the existing agent, tools, SQL connections and config. Do not duplicate logic and do not modify agent behaviour. 
Send all logs to stderr: stdout carries the MCP protocol. If you add zod, use ^3.25 (openai v4 does not accept zod 4).
Place the server in `mcp/` inside `sales-intelligence-app` and add npm scripts `mcp:start` and `mcp:inspect`.
```

### 2. Build and inspect

In the `sales-intelligence-app` folder:

> **Before you start:** stop `npm run dev` (Ctrl+C in its terminal). A running dev server can block the MCP server from connecting.

```bash
npm run mcp:inspect
```

Opens MCP Inspector in the browser.

**a) Connect.** The `tsx` server shows **Disconnected**. Click the toggle to switch it to **Connected**.

![Inspector: tsx disconnected](image-3.png)

**b) List tools.** Click the **Tools** tab. All 3 tools should be listed: `plan_sales_query`, `run_sql_query`, `search_sales_kb`.

![Inspector: tools list](image-4.png)

**c) Test `plan_sales_query`.** Select **Plan a sales query**, paste a question into the `question` field, click **Execute Tool**. Expect an ordered list of analytical tasks (no SQL run, no KB search).

Try these questions:

| # | Question | Expect |
|---|----------|--------|
| 1 | `We have 5 sales opportunities. Which deals are most likely to close this month and what are the next actions?` | Multiple tasks (SQL + KB) |


Output:

![MCP inspector output](image.png)

---

## Part 2 — Expose the MCP to Claude Code

### 1. Register the server

From the repo root:

```bash
claude mcp add sales-intelligence --scope project -- npm --silent --prefix workshop2/sales-intelligence-app run mcp:start
```

> `--silent` stops npm printing its banner into the MCP stream.

This writes `.mcp.json` at the repo root so everyone who clones the repo gets it.

### 2. Verify

1. Close `npm run dev`, the Inspector and any running Claude session.
2. From the **repo root**, start Claude again. The server path is relative, so it fails to connect if you start Claude in the app folder:

```bash
claude
```

3. Claude asks to approve the new project MCP server. Pick **Use this MCP server**.

![MCP server approval prompt](image-1.png)

4. Check it is connected:

```bash
claude mcp list
```

Output should show `sales-intelligence` as connected. Inside Claude, run `/mcp` to see its tools.

![MCP connected](image-2.png)

---

## Part 3 — Add the `/sales-plan` command

### 1. Create the command

Paste into Claude Code (still at the repo root):

```text
Create a project slash command `/sales-plan` at `.claude/commands/sales-plan.md`.

Behaviour:
- Takes the user's sales question as $ARGUMENTS.
- Calls the `plan_sales_query` tool from the `sales-intelligence` MCP server.
- Prints the returned plan as a numbered task list.
- Waits for my confirmation before calling `run_sql_query` or `search_sales_kb` for any task.

Add `allowed-tools` in the frontmatter limited to the `sales-intelligence` MCP tools. Keep the file short.
```

### 2. Use it

```text
/sales-plan We have 5 sales opportunities. Which deals are most likely to close this month and what are the next actions?
```

Output:

![/sales-plan command output](image-5.png)

---

## Next

Go to [Workshop 5](../workshop5/README.md).
