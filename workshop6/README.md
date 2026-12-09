# Workshop 6 - pstack and Verification

This workshop teaches how to let the agent prove its own work. You give the intent, the agent builds the verification, reproduces a bug, fixes it, and shows evidence. You review the evidence, not every line of code. That is what makes agent-written code trustworthy.

---

> Run `/clear` in the Claude prompt.

---

> **Assumption:** the Sales Intelligence app from workshop 2 is running locally at `http://localhost:3000` (`npm run dev` in `workshop2/sales-intelligence-app`). The `pstack` plugin is installed (see [Workshop 1 → Prerequisites](../workshop1/README.md#prerequisites)).

---

# Concept 1 - Create the verification skill

### 1. Invoke pstack

`/pstack:create-verification-skill` generates a project-local skill that drives the app the way a user does and proves behavior.

Paste into Claude Code:

````
/pstack:create-verification-skill for workshop2/sales-intelligence-app.

Identify the major areas (chat API, SQL guardrails, RAG search, UI chat flow, citation rendering). For each area write:
- functional test cases (user-level behaviour, as a plain-language table)
- unit test cases with vitest (existing setup)
- Playwright test cases that run in a real browser against http://localhost:3000

Save screenshots to workshop2/sales-intelligence-app/verification/screenshots/.
Add an npm script "verify" that runs unit tests and Playwright (use --reporter=line).
````

### 2. Verify

- The new skill appears under `.claude/skills/`.
- In `workshop2/sales-intelligence-app`:

```bash
npm run verify
```

All unit and browser tests pass.

Output:

![Verification run](image.png)

---

# Concept 2 - Reproduce, fix and verify a bug with poteto-mode

### 1. The bug

**Title:** answers that cite two sources together show raw `[S1, S2]` text instead of source chips.

**Steps:**
1. Open `http://localhost:3000`.
2. Click the suggested question "What is our discount approval policy?".
3. Wait for the answer. Look at a sentence supported by more than one source.

**Expected:** every citation is a clickable indigo chip (`S1`, `S2`) that opens the source below the answer.

**Actual:** a single citation like `[S1]` is a chip, but a combined one shows the literal text `[S1, S2]` and cannot be clicked.

**Impact:** the answer's evidence cannot be opened, so users cannot check the sources and trust drops.

> The model does not always combine citations, so the agent should reproduce this deterministically: seed a conversation into `localStorage` (key `sia.conversations.v1`) whose answer contains `[S1, S2]`, with no backend call.

### 2. Hand it to the agent

Do not tell the agent how to fix it. State the intent and the proof you want.

Paste into Claude Code:

````
/pstack:poteto-mode Reproduce, fix and verify this bug.

Bug: answers that cite two sources together show raw [S1, S2] text instead of source chips.
Steps: open http://localhost:3000, click "What is our discount approval policy?", wait for the answer.
Expected: every citation is a clickable indigo chip (S1, S2) that opens its source. Actual: [S1] is a chip, but [S1, S2] shows as literal text and cannot be clicked.

1. Reproduce first: write a failing Playwright test using the verification skill from Concept 1. Seed a conversation into localStorage (key sia.conversations.v1) whose answer contains [S1, S2] so no backend call is needed.
2. Fix the root cause so single, combined and multiple citations all render as chips.
3. Re-run the verification skill and the new test. All must pass.
4. Take a screenshot of the fixed answer showing the chips and save it to workshop2/sales-intelligence-app/verification/screenshots/citations-fixed.png
5. Tell me where the screenshot is.

Do not ask me to check anything manually.
````

### 3. What to look for

- The agent shows the new test **failing** before the fix and **passing** after.
- The existing verification still passes (no regressions).
- Screenshot of the fixed answer: `workshop2/sales-intelligence-app/verification/screenshots/citations-fixed.png`. `S1` and `S2` are chips, no raw `[S1, S2]`.
- If a Playwright test fails, its artifacts are in `workshop2/sales-intelligence-app/test-results/`.

Output:

![Citations fixed](image-1.png)

---

# Why this matters

- **Intent over steps:** you describe the bug and the expected result, not the fix.
- **Evidence over trust:** failing-then-passing test plus a screenshot replaces a human re-checking.
- **The test stays:** the reproduction becomes a regression test for every future change.
