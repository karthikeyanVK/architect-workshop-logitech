---
allowed-tools:
  - mcp__sales-intelligence__plan_sales_query
  - mcp__sales-intelligence__run_sql_query
  - mcp__sales-intelligence__search_sales_kb
---

Call `mcp__sales-intelligence__plan_sales_query` with the query: $ARGUMENTS

Print the returned plan as a numbered task list.

Then stop and ask me to confirm before executing any task via `mcp__sales-intelligence__run_sql_query` or `mcp__sales-intelligence__search_sales_kb`. Execute one task at a time, waiting for confirmation before each.
