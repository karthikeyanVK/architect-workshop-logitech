# Chat conversation flow

The core user loop: type a question (or click a starter), watch the agent plan → execute tools → stream an answer, then read the response with cited sources.

## Sub-features

- Starter questions on the empty state screen
- Composer textarea with keyboard submit (Enter) and button submit
- Streaming assistant response with stage indicators (planning / execution / reasoning)
- Multiple conversations via the sidebar + New Chat
- Stop button to cancel an in-flight request

## How to get to it (user POV)

1. Open `http://localhost:3000` in a browser.
2. The welcome screen shows four starter question chips. Click one, or type in the composer and press Enter or click Send.
3. The header shows "New chat" (then updates to the question text once a reply starts).
4. The SI chip and "Working on it…" text appear while the agent runs.

## Driving it with Playwright

```ts
// e2e/ui-chat-flow.spec.ts

// 1. Load page — verify welcome screen
await page.goto("/");
await expect(page.getByRole("heading", { name: /what do you want to know about sales/i })).toBeVisible();

// 2. Submit via Enter
await page.locator("textarea").fill("What is the top customer?");
await page.locator("textarea").press("Enter");

// 3. Confirm user bubble in conversation log (not in sidebar or header)
const log = page.getByRole("log");
await expect(log.getByText("What is the top customer?")).toBeVisible({ timeout: 3000 });

// 4. Confirm SI chip appears (agent response started)
await expect(page.locator("[aria-hidden=true]").filter({ hasText: "SI" })).toBeVisible({ timeout: 10000 });
```

## Gotchas

- `getByText(questionText)` without scoping will match the sidebar button AND the h1 header (strict mode violation). Always scope to `page.getByRole("log")`.
- The send button is disabled until the composer has content — test this with `.toBeEnabled()` / `.toBeDisabled()` after fill/clear.
- The streaming cursor (`.animate-pulse`) is present while streaming; wait for it to detach (`{ state: "detached" }`) before asserting final answer content.
- LLM calls take 5–90 seconds depending on load; use `{ timeout: 60000 }` for assertions that require a full response.
