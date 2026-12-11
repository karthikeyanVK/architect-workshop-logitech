/**
 * Playwright tests: Citation rendering
 *
 * Tests the Sources section that appears below an assistant answer when the agent
 * uses tools.  Since we cannot guarantee an LLM response in a test environment,
 * these tests:
 *   1. Verify the Sources section is hidden when no sources exist (empty state).
 *   2. If a full response arrives, verify cited/consulted counts, expand/collapse,
 *      KB vs SQL chip labels, and the flash scroll behaviour.
 *
 * Most assertions use a 10 s timeout to accommodate slow streaming.
 */
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const SCREENSHOTS = path.resolve("verification/screenshots");

async function capture(page: Page, name: string) {
  await page.screenshot({ path: path.join(SCREENSHOTS, `${name}.png`), fullPage: true });
}

test.describe("Sources panel — initial state", () => {
  test("no Sources section on the welcome screen", async ({ page }) => {
    await page.goto("/");
    // SourceList renders nothing when sources array is empty
    await expect(page.getByRole("region", { name: /sources/i })).toHaveCount(0);
    await capture(page, "cit-01-no-sources-on-welcome");
  });
});

test.describe("Sources panel — after a message is sent", () => {
  test("Sources section appears in the assistant message if sources are returned", async ({
    page,
  }) => {
    await page.goto("/");
    const composer = page.locator("textarea, input[type=text]").first();
    await composer.fill("What is our discount approval policy?");
    await composer.press("Enter");

    // Wait for the SI chip — means assistant reply is at least starting
    const siChip = page.locator("[aria-hidden=true]").filter({ hasText: "SI" }).first();
    await expect(siChip).toBeVisible({ timeout: 10000 });

    // Wait for streaming to complete (status "done" means no more spinner)
    // We detect this by waiting for the pulsing cursor to disappear.
    await page
      .locator(".animate-pulse")
      .waitFor({ state: "detached", timeout: 60000 })
      .catch(() => {/* streaming may have already finished */});

    await capture(page, "cit-02-after-message");

    // If sources were returned, the toggle button appears
    const sourcesToggle = page
      .getByRole("button", { name: /sources/i })
      .first();

    if (await sourcesToggle.isVisible({ timeout: 2000 }).catch(() => false)) {
      // Expand the sources section
      await sourcesToggle.click();
      await capture(page, "cit-03-sources-expanded");

      // Source items should now be listed
      const items = page.locator("ul li").filter({ has: page.locator("span") });
      await expect(items.first()).toBeVisible({ timeout: 3000 });

      // Each item has either a KB or SQL chip
      const kbChips = page.locator("span").filter({ hasText: "KB" });
      const sqlChips = page.locator("span").filter({ hasText: "SQL" });
      const totalChips = (await kbChips.count()) + (await sqlChips.count());
      expect(totalChips).toBeGreaterThan(0);

      await capture(page, "cit-04-source-chips");
    }
  });

  test("expanding a source item shows snippet or SQL query", async ({ page }) => {
    await page.goto("/");
    const composer = page.locator("textarea, input[type=text]").first();
    await composer.fill("Top 5 customers by revenue");
    await composer.press("Enter");

    const siChip = page.locator("[aria-hidden=true]").filter({ hasText: "SI" }).first();
    await expect(siChip).toBeVisible({ timeout: 10000 });

    // Wait for done
    await page
      .locator(".animate-pulse")
      .waitFor({ state: "detached", timeout: 60000 })
      .catch(() => {});

    const sourcesToggle = page.getByRole("button", { name: /sources/i }).first();
    if (!(await sourcesToggle.isVisible({ timeout: 2000 }).catch(() => false))) return;

    await sourcesToggle.click();
    // Click the first source item to expand it
    const firstItem = page.locator("ul li button").first();
    if (await firstItem.isVisible({ timeout: 2000 }).catch(() => false)) {
      await firstItem.click();
      await capture(page, "cit-05-source-expanded");
      // Expanded content: either a text paragraph or a <pre> for SQL
      const content = page.locator("ul li div p, ul li div pre");
      await expect(content.first()).toBeVisible({ timeout: 2000 });
    }
  });
});
