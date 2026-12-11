# Citation rendering

After the agent answers, all sources it consulted are shown in an expandable Sources panel. Citations in the answer text (`[S1]`, `[S1, S2]`) link to the corresponding source items via scroll-and-flash.

## Sub-features

- Sources toggle (shows cited N / consulted N counts)
- Cited sources sorted first, then consulted; each with a chip (S1, S2…)
- KB sources: violet "KB" badge, category + heading, snippet, path + doc ID + relevance
- SQL sources: sky "SQL" badge, label, row count, SQL query in `<pre>`
- Click a `[S#]` citation in the answer → opens Sources panel + scrolls + flashes the item
- Sources hidden entirely when no sources were used (DIRECT route)

## How to get to it (user POV)

1. Send a question that uses tools (any SQL or policy question).
2. Wait for the answer to finish streaming (cursor disappears).
3. A "Sources (N cited…)" toggle button appears below the answer.
4. Click to expand; click individual items to see snippet/query.

## Driving it with Playwright

```ts
// e2e/citation-rendering.spec.ts

// No sources on welcome screen
await expect(page.getByRole("region", { name: /sources/i })).toHaveCount(0);

// After an answer with sources:
const sourcesToggle = page.getByRole("button", { name: /sources/i }).first();
await sourcesToggle.click();

// Source items are listed
const kbChips  = page.locator("span").filter({ hasText: "KB" });
const sqlChips = page.locator("span").filter({ hasText: "SQL" });
expect((await kbChips.count()) + (await sqlChips.count())).toBeGreaterThan(0);

// Expand first source → snippet or SQL pre block visible
const firstItem = page.locator("ul li button").first();
await firstItem.click();
await expect(page.locator("ul li div p, ul li div pre").first()).toBeVisible();
```

**Unit (vitest) — `src/lib/agent/citations.test.ts`:**

```ts
// CITE_RE extracts single, comma, semicolon citations
expect(extractCited("Revenue [S1, S2]")).toEqual(new Set(["S1", "S2"]));
expect(extractCited("No citations here")).toEqual(new Set());

// cited flag derivation
for (const s of sources) s.cited = cited.has(s.id);
// S1 → cited:true; S2 (not in answer) → cited:false
```

## Gotchas

- The Sources panel only appears after the stream closes (`status:"done"`). Don't assert it while `.animate-pulse` is still visible.
- If the agent returns a DIRECT route (no tools used), `sources` is empty and SourceList renders `null`. Tests must handle this with `if (await sourcesToggle.isVisible(...))` guards.
- The flash animation uses `classList.remove("flash"); void el.offsetWidth; classList.add("flash")` — Playwright doesn't reflow between JS calls so the flash may not be visually observable; test the scroll and expansion instead.
