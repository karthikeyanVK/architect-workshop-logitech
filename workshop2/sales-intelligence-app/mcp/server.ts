/**
 * Sales Intelligence MCP Server (stdio transport).
 *
 * Run via: node --env-file=.env --import ./scripts/server-only-loader.mjs --import tsx mcp/server.ts
 * (The server-only-loader bypasses Next.js "server-only" guards in the shared lib.)
 *
 * Tools exposed:
 *   plan_sales_query  — planning stage output for a natural-language sales question
 *   run_sql_query     — read-only SQL through the existing guard + connection pool
 *   search_sales_kb   — semantic + keyword search over the sales knowledge base
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { runPlanningOnly } from "../src/lib/agent/graph";
import { runSql } from "../src/lib/tools/runSql";
import { searchKnowledgeBase } from "../src/lib/tools/kb";
import type { ToolContext } from "../src/lib/agent/types";

// MCP stdio transport uses stdout for JSON-RPC; write all diagnostic output to stderr.
function makeStderrLogger(base: Record<string, unknown> = {}) {
  const write = (level: string, msg: string, extra?: Record<string, unknown>) =>
    process.stderr.write(JSON.stringify({ ts: new Date().toISOString(), level, msg, ...base, ...extra }) + "\n");
  return {
    debug: (m: string, e?: Record<string, unknown>) => write("debug", m, e),
    info:  (m: string, e?: Record<string, unknown>) => write("info",  m, e),
    warn:  (m: string, e?: Record<string, unknown>) => write("warn",  m, e),
    error: (m: string, e?: Record<string, unknown>) => write("error", m, e),
    child: (more: Record<string, unknown>) => makeStderrLogger({ ...base, ...more }),
  };
}

function makeCtx(): ToolContext {
  let count = 0;
  return {
    log: makeStderrLogger(),
    addSource: () => `S${++count}`,
  };
}

const server = new McpServer({ name: "sales-intelligence", version: "1.0.0" });

// ── plan_sales_query ─────────────────────────────────────────────────────────

server.tool(
  "plan_sales_query",
  "Takes a natural-language sales question and returns the Planning stage output — an ordered list of analytical tasks (data points and queries) the agent would execute to answer it.",
  {
    question: z
      .string()
      .min(1)
      .max(2000)
      .describe("The natural-language sales question to plan for"),
  },
  async ({ question }) => {
    try {
      const plan = await runPlanningOnly(question);
      const tasks = plan
        .split(/\n+/)
        .map((l) => l.replace(/^\d+\.\s*/, "").trim())
        .filter(Boolean);
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ plan, tasks }) }],
      };
    } catch (e) {
      return {
        content: [{ type: "text" as const, text: `Error running planning stage: ${e instanceof Error ? e.message : String(e)}` }],
        isError: true,
      };
    }
  },
);

// ── run_sql_query ────────────────────────────────────────────────────────────

server.tool(
  "run_sql_query",
  "Runs a read-only T-SQL SELECT on the sales database through the existing SQL guard and connection pool. Single statement only; no DDL/DML. Put user-supplied values in params to avoid injection.",
  {
    query: z
      .string()
      .min(1)
      .max(4000)
      .describe("A single T-SQL SELECT statement (CTEs, JOINs, and aggregations are allowed)"),
    params: z
      .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
      .optional()
      .describe('Named query parameters, e.g. { "region": "Europe" }'),
  },
  async ({ query, params }) => {
    const ctx = makeCtx();
    try {
      const result = await runSql.run({ query, params: params ?? {} }, ctx);
      if (!result.ok) {
        return {
          content: [{ type: "text" as const, text: `Query rejected: ${result.error}` }],
          isError: true,
        };
      }
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              rows: result.data,
              rowCount: result.rowCount,
              truncated: result.truncated ?? false,
            }),
          },
        ],
      };
    } catch (e) {
      return {
        content: [{ type: "text" as const, text: `Query failed: ${e instanceof Error ? e.message : String(e)}` }],
        isError: true,
      };
    }
  },
);

// ── search_sales_kb ──────────────────────────────────────────────────────────

server.tool(
  "search_sales_kb",
  "Searches the sales knowledge base (policies, playbooks, product docs, competitor profiles, customer intelligence) using hybrid vector + keyword search and returns the top matching passages with document references.",
  {
    query: z
      .string()
      .min(1)
      .max(1000)
      .describe("Natural-language search query"),
    category: z
      .enum([
        "Customer Intelligence",
        "Market Intelligence",
        "Product Knowledge",
        "Sales Operations",
        "Sales Playbooks",
      ])
      .optional()
      .describe("Optional category filter"),
    top: z
      .number()
      .int()
      .min(1)
      .max(10)
      .optional()
      .describe("Number of passages to return (default 5, max 10)"),
  },
  async ({ query, category, top }) => {
    const ctx = makeCtx();
    try {
      const args: Record<string, unknown> = { query };
      if (category !== undefined) args.category = category;
      if (top !== undefined) args.top = top;
      const result = await searchKnowledgeBase.run(args, ctx);
      if (!result.ok) {
        return {
          content: [{ type: "text" as const, text: `Search failed: ${result.error}` }],
          isError: true,
        };
      }
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ documents: result.data, count: result.rowCount }),
          },
        ],
      };
    } catch (e) {
      return {
        content: [{ type: "text" as const, text: `Search failed: ${e instanceof Error ? e.message : String(e)}` }],
        isError: true,
      };
    }
  },
);

// ── Start ────────────────────────────────────────────────────────────────────

const transport = new StdioServerTransport();
server.connect(transport).catch((e: unknown) => {
  process.stderr.write(
    `Failed to start MCP server: ${e instanceof Error ? e.message : String(e)}\n`,
  );
  process.exit(1);
});
