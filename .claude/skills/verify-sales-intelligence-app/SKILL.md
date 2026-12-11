---
name: verify-sales-intelligence-app
description: Verify the sales-intelligence-app (Next.js web UI + API) by launching the dev server, running unit tests (vitest) and Playwright e2e tests, and capturing screenshots. Use when asked to verify the app, test a change, or confirm a feature works.
---

# verify-sales-intelligence-app

Verifies the **sales-intelligence-app** — a Next.js 15 web chat that answers sales queries by combining a SQL database (Azure SQL), a knowledge base (Cosmos DB vector search + semantic reranking), and an LLM agent (Azure OpenAI + LangGraph).

**App surface:** web UI at `http://localhost:3000`  
**Primary areas:** Chat API, SQL guardrails, RAG search, UI chat flow, citation rendering

---

## Launch

```bash
cd workshop2/sales-intelligence-app

# Check the .env file exists (copy from .env.example if not)
ls .env

# Start the dev server on port 3000 (turbopack)
npm run dev
```

**Ready signal:** the terminal prints `✓ Ready in Xms` and `http://localhost:3000` becomes reachable. Confirm:

```bash
curl -s http://localhost:3000/api/health | jq .ready
# → true when SQL + Cosmos are both healthy
```

**Teardown:**

```bash
# Kill the dev server you started (record its PID or use the terminal you launched it in)
kill $DEV_PID
```

Do NOT use `pkill -f "next dev"` — that may kill other users' servers on a shared machine.

---

## Doctor

Run this read-only check before driving the app. It confirms the server is up and both backends are reachable:

```bash
curl -sf http://localhost:3000/api/health | jq '{ready, missing, sql, cosmos}'
```

Expected healthy output:

```json
{
  "ready": true,
  "missing": [],
  "sql":    { "ok": true },
  "cosmos": { "ok": true, "documents": 124 }
}
```

If `ready` is `false`, check `missing[]` — it lists config key names (never values). Fix the `.env` and restart the server before proceeding.

---

## Drive

### Unit tests (vitest — no server needed)

```bash
cd workshop2/sales-intelligence-app
npm test                       # all 11 test files, ~123 tests
# or
npm test -- --reporter=verbose # more detail per test
```

**Coverage areas:**
| Test file | What it covers |
|---|---|
| `src/app/api/chat/route.test.ts` | parseMessages validation — shape, size, role, trailing-turn checks |
| `src/lib/sql/guard.test.ts` | validateSelect — SELECT allow, writes/DDL/injection/multi-statement deny |
| `src/lib/kb/search.test.ts` | extractKeywords + applyWeightedRRF pure functions |
| `src/lib/kb/rerank.test.ts` | rerank() happy path, HTTP errors, timeout/abort, disabled config |
| `src/lib/agent/citations.test.ts` | CITE_RE extraction, comma/semicolon separators, cited-flag derivation |
| `src/lib/client/chatState.test.ts` | applyEvent reducer — tool turns, errors, playbook events |
| `src/lib/agent/prompt.test.ts` | buildSystemPrompt structure + few-shot example injection |
| `src/lib/eval/metrics.test.ts` | precision@k, MRR, nDCG@5, aggregate |
| `src/lib/playbook/routing.test.ts` | regex + LLM trigger detection, detectAndRunPlaybook dispatch |
| `src/lib/playbook/run.test.ts` | parsePlaybook, computeWaves, runPlaybook (tool allowlist, concurrency, cancel) |
| `src/app/api/playbook/route.test.ts` | /api/playbook request validation |

### Playwright e2e tests (server must be running on port 3000)

```bash
cd workshop2/sales-intelligence-app
npx playwright test --reporter=line
```

**Test files:**
| File | Covers |
|---|---|
| `e2e/chat-api.spec.ts` | POST /api/chat validation (400/400/503), GET /api/health |
| `e2e/sql-guardrails.spec.ts` | SQL injection in message text, ndjson content-type, no stack traces |
| `e2e/ui-chat-flow.spec.ts` | Welcome screen, starter questions, composer, sending messages, mobile sidebar |
| `e2e/citation-rendering.spec.ts` | Sources panel appears/expands, KB/SQL chips, source details |
| `e2e/rag-search.spec.ts` | Streaming NDJSON format, known event types, done/error termination |

**Screenshots are saved to** `verification/screenshots/` after every run (success and failure).

### Combined verify script

```bash
cd workshop2/sales-intelligence-app
npm run verify
# Runs: vitest run --reporter=verbose && npx playwright test --reporter=line
# Requires the dev server to be running first.
```

---

## Functional test cases (plain-language)

### Chat API
| # | Scenario | Expected |
|---|---|---|
| C1 | POST with no messages key | 400, `{error: "..."}` |
| C2 | POST with messages ending in assistant turn | 400 |
| C3 | POST with role "system" | 400 |
| C4 | POST with valid user message, missing config | 503 with missing key names |
| C5 | POST with valid user message, configured | 200 ndjson stream |
| C6 | GET /api/health, configured | 200 `{ready:true, sql:{ok:true}, cosmos:{ok:true}}` |
| C7 | GET /api/health never exposes secret values | Response contains no password/apiKey substrings |

### SQL guardrails
| # | Scenario | Expected |
|---|---|---|
| G1 | `DELETE FROM invoices` | validateSelect → ok:false, error message |
| G2 | `SELECT * -- inject` | Rejected (comment not allowed) |
| G3 | `SELECT 1; DROP TABLE customers` | Rejected (multi-statement) |
| G4 | `SELECT * FROM sys.tables` | Rejected (forbidden object) |
| G5 | `SELECT @@version` | Rejected (system variable) |
| G6 | `SELECT * FROM secrets` | Rejected (table not approved) |
| G7 | `SELECT c.name FROM customers c JOIN deals d ON ...` | Accepted (valid read) |
| G8 | CTE wrapping approved tables | Accepted |

### RAG search
| # | Scenario | Expected |
|---|---|---|
| R1 | Policy question → KB route | Stream contains `type:"step"` and terminates with `"done"` or `"error"` |
| R2 | Query with identifier `OPP-0663` | extractKeywords returns identifier in `identifiers[]` |
| R3 | Reranker returns best-first order | rerank() sets `ok:true`, `order[0]` = highest-scored index |
| R4 | Reranker HTTP 500 | rerank() returns `ok:false`, preserves retrieval order |
| R5 | Reranker disabled in config | rerank() returns `ok:false` without calling fetch |

### UI chat flow
| # | Scenario | Expected |
|---|---|---|
| U1 | Load `http://localhost:3000` | Heading "What do you want to know about sales?" |
| U2 | 4 starter question buttons visible | Buttons present, each clickable |
| U3 | Type in composer | Send button becomes enabled |
| U4 | Clear composer | Send button becomes disabled |
| U5 | Press Enter → user bubble appears | Message text visible in conversation log |
| U6 | Click starter → message sent | Starter text visible in conversation log |
| U7 | Mobile viewport → burger menu present | Menu opens the sidebar |
| U8 | New chat button → welcome screen returns | Starter questions reappear |

### Citation rendering
| # | Scenario | Expected |
|---|---|---|
| Ci1 | No sources in answer | SourceList renders nothing (zero `<section>` elements) |
| Ci2 | Answer with KB sources | "Sources (N cited)" toggle appears below the answer |
| Ci3 | Expand sources panel | List of source items appears |
| Ci4 | Each source item has KB or SQL chip | Chip label visible and colour-coded |
| Ci5 | Expand a source item | Snippet text (KB) or SQL pre block appears |
| Ci6 | `[S1, S2]` in answer text | Both S1 and S2 get `cited:true` |

---

## Evidence

Screenshots are captured at key steps in every Playwright test run:

| File | What it shows |
|---|---|
| `verification/screenshots/01-initial-state.png` | Welcome screen with starter questions |
| `verification/screenshots/02-header.png` | Header with health dot |
| `verification/screenshots/03-composer-filled.png` | Composer with text typed, send enabled |
| `verification/screenshots/04-user-message-sent.png` | User bubble in conversation log |
| `verification/screenshots/05-starter-clicked.png` | Starter question submitted |
| `verification/screenshots/06-assistant-message-area.png` | SI chip + assistant response area |
| `verification/screenshots/07-sidebar-open-mobile.png` | Mobile sidebar open |
| `verification/screenshots/08-new-chat.png` | Welcome screen returned after New Chat |
| `verification/screenshots/cit-01-no-sources-on-welcome.png` | No Sources section at start |
| `verification/screenshots/cit-02-after-message.png` | Assistant response with sources panel |

**Proof standards:**
- Screenshots capture the action AND the resulting state (not just the final screen).
- Playwright failure screenshots land in `verification/screenshots/<test-slug>/test-failed-1.png`.
- Screenshots survive cleanup — they are never deleted by the test run.

---

## Cleanup

```bash
# Kill only the server you started
kill $DEV_PID   # the PID you recorded from npm run dev

# Screenshots persist in verification/screenshots/ — do not delete them
```

---

## Helpers

None shipped — the standard `npm test` and `npx playwright test` scripts are the entry points. The `npm run verify` script combines both.
