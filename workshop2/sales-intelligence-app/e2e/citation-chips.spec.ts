/**
 * Regression test: combined citations like [S1, S2] must render as two
 * clickable chips, not as raw bracket text.
 *
 * Seeds a conversation via localStorage so no backend call is needed.
 */
import path from "node:path";
import { test, expect } from "@playwright/test";

const SCREENSHOTS = path.resolve("verification/screenshots");

test("combined citation [S1, S2] renders as two chips, not raw text", async ({ page }) => {
  const convId = "test-citation-multi-chip";
  const now = Date.now();

  const storageData = {
    conversations: [
      {
        id: convId,
        title: "Discount approval policy",
        messages: [
          {
            id: "msg-user-1",
            role: "user",
            content: "What is our discount approval policy?",
            steps: [],
            stages: [],
            sources: [],
            status: "done",
            startedAt: now - 10000,
          },
          {
            id: "msg-asst-1",
            role: "assistant",
            content:
              "Discounts up to 10% can be approved by the rep [S1]. Discounts between 10–25% require manager sign-off [S1, S2]. Discounts above 25% need VP approval [S2].",
            steps: [],
            stages: [],
            sources: [],
            status: "done",
            startedAt: now - 9000,
          },
        ],
        updatedAt: now - 9000,
      },
    ],
    activeId: convId,
  };

  await page.addInitScript((data) => {
    localStorage.setItem("sia.conversations.v1", JSON.stringify(data));
  }, storageData);

  await page.goto("/");

  // Wait for the assistant message to render from localStorage
  await expect(page.getByText("Discounts up to 10%")).toBeVisible({ timeout: 5000 });

  // S2 chip from the combined [S1, S2] must exist as a clickable button
  const s2Chips = page.getByRole("button", { name: "Show source S2" });
  await expect(s2Chips.first()).toBeVisible();

  // S1 chips must also exist (from standalone [S1] and from [S1, S2])
  const s1Chips = page.getByRole("button", { name: "Show source S1" });
  await expect(s1Chips.first()).toBeVisible();

  // The literal bracket text [S1, S2] must not appear anywhere in the DOM
  // When correctly rendered, the brackets are replaced by button elements.
  const rawBrackets = page.locator(
    "[role=log] *",
    { hasText: "[S1, S2]" },
  );
  await expect(rawBrackets).toHaveCount(0);

  await page.screenshot({
    path: path.join(SCREENSHOTS, "citations-fixed.png"),
    fullPage: true,
  });
});
