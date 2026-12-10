# Workshop validation, 11 December 2026

Run on macOS, Node 24.18, with separate data (`AUDIENCE_NAME=valhari`, Cosmos account `ws-3`).

| # | Result | What was run |
|---|---|---|
| 1 | Pass | 124 of 124 files uploaded and ingested, 234 chunks, 0 failures |
| 2 | Pass after README fixes | Hybrid search, Tool Rules and few-shot checked live; 200-query rerank evaluation with 0 errors |
| 3 | Pass after a code fix | Live stages and playbook waves; "top 5 open deals" never listed deals before the fix |
| 4 | Pass after README fixes | MCP server, Inspector (command-line mode), Claude Code connection, `/sales-plan` |
| 5 | Pass | Citation bug reproduced, fixed and covered by a browser test |
| 6 | Partly run | Prototype passes; `/ship-feature` **not run** because it opens a real issue and PR |
| 7 | Pass, LLM scoring sampled | Dataset build, both dashboards; LLM scoring on 12 questions (11 passed), not the full set |

Workshop 2 rerank and few-shot, Workshop 3 and Workshop 7 were checked using the trainer's finished code
(`karthikeyanvk/1-decision-workspace-matrix`). Their prompts were not pasted into a fresh Claude Code session, so a
newly generated solution may differ. Windows was not tested.

## Branches

- `validation/readme-fixes` (from `main`): README corrections, this file and the starter-code fix.
- `validation/workshop-dry-run` (from `main`): Workshop 2 hybrid search and Tool Rules built from the starter code.
- `validation/reference-solution` (from the trainer's branch): Workshops 4 to 6 added on top.
