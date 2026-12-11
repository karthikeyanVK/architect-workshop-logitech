# SQL data queries

The agent can run read-only SELECT queries against Azure SQL tables (customers, invoices, deals, pipeline, etc.). Every query passes through `validateSelect` before execution.

## Sub-features

- Read-only SELECT enforcement (validateSelect guard)
- Approved-table allowlist
- Multi-statement and comment injection rejection
- System-object and forbidden-keyword blocking
- SQL result rows rendered as a source with "SQL · N rows" label

## How to get to it (user POV)

Ask a data question that requires live CRM data:

> "Top 5 customers by paid revenue in 2025"
> "How is our open pipeline split by stage and region?"

The agent will call `run_sql` with a generated SELECT query. The activity panel shows "run_sql" with a row count. The Sources panel shows an SQL chip.

## Driving it with Playwright / vitest

**Unit (vitest) — `src/lib/sql/guard.test.ts`:**

```ts
// Accepts valid read
ok("SELECT TOP 5 customer_id FROM dbo.customers ORDER BY annual_revenue DESC");

// Rejects writes
bad("DELETE FROM invoices");
bad("UPDATE customers SET region = 'x'");

// Rejects injection patterns
bad("SELECT * FROM customers -- hi");
bad("SELECT 1 FROM customers; DROP TABLE customers");
bad("SELECT * FROM sys.tables");
bad("SELECT @@version");
```

**API (Playwright) — `e2e/sql-guardrails.spec.ts`:**

```ts
// SQL injection in the user message text is structurally valid (accepted at parse level)
// The guard fires when the agent calls run_sql, not at the HTTP layer
const res = await request.post("/api/chat", {
  data: { messages: [{ role: "user", content: "SELECT * FROM sys.tables" }] },
});
// 200 (configured) or 503 (unconfigured); never 400 from message text alone
expect([200, 503]).toContain(res.status());
```

## Gotchas

- The guard runs at tool-call time, not at HTTP request time. User messages containing SQL text are structurally valid at the API level.
- `@@variable` and `--comment` patterns are blocked on the SQL string passed to `run_sql`, not on the user's typed message.
- Approved tables are set via `SQL_ALLOWED_TABLES` env var; default is `ALL_TABLES` (11 tables). Narrowing the list at runtime is tested in guard.test.ts.
- Stack traces from SQL errors must NOT appear in the response body — this is verified in `e2e/sql-guardrails.spec.ts`.
