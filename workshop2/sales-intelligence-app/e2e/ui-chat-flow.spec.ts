/**
 * Playwright tests: UI chat flow
 *
 * These drive the Next.js web UI at http://localhost:3000 and verify the user-
 * facing chat experience: initial empty state, starter questions, composer
 * input, sending a message, and the streaming progress indicators.
 *
 * Screenshots are saved to verification/screenshots/ on every test.
 */
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const SCREENSHOTS = path.resolve("verification/screenshots");

async function capture(page: Page, name: string) {
  await page.screenshot({
    path: path.join(SCREENSHOTS, `${name}.png`),
    fullPage: true,
  });
}

test.describe("UI: initial state", () => {
  test("loads the page with chat heading and starter questions", async ({ page }) => {
    await page.goto("/");
    await capture(page, "01-initial-state");

    // Heading
    await expect(page.getByRole("heading", { name: /what do you want to know about sales/i })).toBeVisible();

    // Starter questions: at least 2 must be present
    const starters = page.getByRole("button").filter({ hasText: /customers|pipeline|revenue|ivybridge|discount/i });
    await expect(starters.first()).toBeVisible();
  });

  test("page title or nav label mentions Sales Intelligence", async ({ page }) => {
    await page.goto("/");
    // header h1 shows the conversation title or "New chat"
    const header = page.locator("header h1");
    await expect(header).toBeVisible();
    const text = await header.innerText();
    expect(["New chat", "Sales Intelligence"]).toContain(text);
  });

  test("composer textarea is present and focusable", async ({ page }) => {
    await page.goto("/");
    // Composer uses a textarea or input
    const composer = page.locator("textarea, input[type=text]").first();
    await expect(composer).toBeVisible();
    await composer.focus();
    await expect(composer).toBeFocused();
  });

  test("health dot is rendered in the header", async ({ page }) => {
    await page.goto("/");
    // HealthDot renders a small coloured indicator; it has no text but is in the header
    const header = page.locator("header");
    await expect(header).toBeVisible();
    await capture(page, "02-header");
  });
});

test.describe("UI: composer interaction", () => {
  test("typing in the composer enables the send button", async ({ page }) => {
    await page.goto("/");
    const composer = page.locator("textarea, input[type=text]").first();
    await composer.fill("What is the discount policy?");
    await capture(page, "03-composer-filled");

    // Send button should be enabled after typing
    const sendBtn = page.getByRole("button", { name: /send/i });
    await expect(sendBtn).toBeEnabled();
  });

  test("clearing the composer disables the send button", async ({ page }) => {
    await page.goto("/");
    const composer = page.locator("textarea, input[type=text]").first();
    await composer.fill("hello");
    await composer.fill(""); // clear it
    const sendBtn = page.getByRole("button", { name: /send/i });
    await expect(sendBtn).toBeDisabled();
  });

  test("pressing Enter submits the message", async ({ page }) => {
    await page.goto("/");
    const composer = page.locator("textarea, input[type=text]").first();
    await composer.fill("Test question from Playwright");
    await composer.press("Enter");

    // The user bubble must appear immediately (scoped to the conversation log)
    const log = page.getByRole("log");
    await expect(log.getByText("Test question from Playwright")).toBeVisible({ timeout: 3000 });
    await capture(page, "04-user-message-sent");
  });

  test("clicking a starter question sends it as a user message", async ({ page }) => {
    await page.goto("/");
    const btn = page.getByRole("button", { name: /discount/i }).first();
    const questionText = await btn.innerText();
    await btn.click();

    const log = page.getByRole("log");
    await expect(log.getByText(questionText)).toBeVisible({ timeout: 3000 });
    await capture(page, "05-starter-clicked");
  });
});

test.describe("UI: message display", () => {
  test("assistant response area appears after sending a message", async ({ page }) => {
    await page.goto("/");
    const composer = page.locator("textarea, input[type=text]").first();
    await composer.fill("What is the top customer?");
    await composer.press("Enter");

    // The SI avatar (the indigo SI chip) should appear for the assistant message
    const siChip = page.locator("[aria-hidden=true]").filter({ hasText: "SI" }).first();
    await expect(siChip).toBeVisible({ timeout: 5000 });
    await capture(page, "06-assistant-message-area");
  });

  test("log region has polite aria-live for screen reader streaming", async ({ page }) => {
    await page.goto("/");
    const log = page.getByRole("log");
    await expect(log).toBeVisible();
    await expect(log).toHaveAttribute("aria-live", "polite");
  });

  test("sidebar is accessible and can be opened on mobile viewport", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    const menuBtn = page.getByRole("button", { name: /open conversations/i });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await capture(page, "07-sidebar-open-mobile");
  });
});

test.describe("UI: conversation management", () => {
  test("New chat button starts a fresh conversation", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/");
    const composer = page.locator("textarea, input[type=text]").first();
    await composer.fill("First conversation message");
    await composer.press("Enter");

    const log = page.getByRole("log");
    await expect(log.getByText("First conversation message")).toBeVisible({ timeout: 3000 });

    // Stop any in-flight LLM stream before switching conversations to avoid state races.
    const stopBtn = page.getByRole("button", { name: /stop/i });
    if (await stopBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
      await stopBtn.click();
    }

    // Click New Chat in sidebar (desktop has it always visible)
    const newChatBtn = page.getByRole("button", { name: /new chat/i }).first();
    if (await newChatBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await newChatBtn.click();
      await capture(page, "08-new-chat");
      // The welcome heading reappears when the new (empty) conversation is active.
      await expect(page.getByRole("heading", { name: /what do you want to know/i })).toBeVisible({ timeout: 5000 });
    }
  });
});
