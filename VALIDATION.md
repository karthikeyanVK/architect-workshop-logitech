# Workshop Validation — 2026-12-11

Branch: `validation/workshop-review`. `main` is untouched.

## What was run

| Check | Result |
|---|---|
| W1 `npm test` (build + chunker tests) | ✅ 5/5 pass |
| W2 `npm run typecheck` | ✅ clean |
| W2 `npm test` (vitest) | ✅ 9/9 pass |
| W2 `npm run dev` + `/api/health` | ✅ ready, SQL ok, Cosmos ok (124 docs) |
| W2 repro: `OPP-0663` (baseline) | ✅ gap reproduces (Dunmore note not found) |
| W2 repro: "buyer says too expensive" | ✅ cites Pricing Objection Handling |
| W2 repro: refund / P1 SLA (baseline) | ✅ gap reproduces (answers from neighbouring docs) |
| W5 seeded bug `[S1, S2]` | ✅ present (`CITE_RE` matches single citations only) |
| W5 pstack skills `create-verification-skill`, `poteto-mode` | ✅ exist in pstack 0.15.51 |
| W6 `karthikeyanVK/ship-feature` | ✅ public repo exists |

Not run (they write to shared Azure resources or are LLM-generated steps): `npm run ingest:local`, `func start`, and the Claude Code prompts in W2–W7.

## Fixed in this branch (README only)

- **Root README**: added Azure Functions Core Tools and GitHub CLI to the prerequisites.
- **W1**: the skills are for Workshops 5 and 6, not 4 (after the reorder). Cleaned up the `COSMOS_ENDPOINT` code block.
- **W2**: the baseline `OPP-0663` answer lists other deals. The "search did not return…" reply only appears after the Tool Rules step. Fixed the `prompt.ts` path. Added a bash form of `RERANK_CANDIDATES`.
- **W3**: wrong playbook path (`src/lib/` changed to `src/lib/playbook/`).
- **W4**: start Claude from the repo root. `.mcp.json` uses `--prefix workshop2/...`, which breaks if Claude is started from the app folder.
- **W5**: added the missing "### 1." heading in Concept 2.
- **W6**: duplicate step numbering. The prompt now names the `/prototype-modes` route the verify step expects. Noted that the dev server must be running, and that attendees need a fork to push a PR.

## Needs your decision (not changed)

1. **Repo is PRIVATE** (`karthikeyanVK/architect-workshop-logitech`). The `git clone` in the setup steps will fail for attendees unless it's made public or they're invited.
2. **W7 vs W2 `test:rerank`**: W2's Cohere step already creates `npm run test:rerank`. W7 Agent A is asked to create it again, which may overwrite or clash. Consider renaming one (e.g. `test:eval`) or saying "extend the existing".
3. **W3 playbook prompt** references `FEW_SHOT_PATH` and `StageProgress.tsx`. Neither is in the base code: they exist only if Claude picked those names in the W2 few-shot step and the W3 planning step. Consider generic wording ("the few-shot loader in prompt.ts", "the stage progress component from the planning step").
4. **W5** needs Playwright browsers (`npx playwright install`). Claude usually handles this, but it can stall on slow networks. Consider a prerequisite line.
5. **Stray empty file** `workshop2/sales-intelligence-app/The` is tracked. Probably an accidental redirect, so it's safe to delete.
6. **Root `.gitignore`** repeats the same `.claude-flow` lines several times (harmless).
7. **Minor**: W1 "You will learn" lists W2 topics (Hybrid Retrieval, Reranking). W1/W2 `Status: TBD`. W3–W7 have no Overview table, unlike W1/W2. W4 Part 1 doesn't say to `/clear` or where to paste the prompt.
