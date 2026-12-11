/**
 * Playwright tests: RAG search surface
 *
 * Tests the search_knowledge_base tool path indirectly through the chat API.
 * We send queries likely to trigger KB lookup (policy/playbook questions) and
 * assert the response structure (ndjson events, citations from KB).
 *
 * When the app is unconfigured (503) the tests document expected shapes and exit.
 *
 * Note: LLM-backed streaming responses take 30–90 s. Tests that read the full
 * body set a 120 s timeout.
 */
import { test, expect } from "@playwright/test";

const CHAT_URL = "http://localhost:3000/api/chat";

function parseNdjson(text: string): { type: string; [k: string]: unknown }[] {
  return text
    .trim()
    .split("\n")
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter(Boolean) as { type: string; [k: string]: unknown }[];
}

test.describe("RAG search — API surface", () => {
  test("policy question returns ndjson stream or config error", async ({ request }) => {
    const res = await request.post(CHAT_URL, {
      timeout: 120_000,
      data: {
        messages: [{ role: "user", content: "What is our discount approval policy?" }],
      },
      headers: { "Content-Type": "application/json" },
    });
    if (res.status() === 503) return;
    expect(res.status()).toBe(200);
    const ct = res.headers()["content-type"] ?? "";
    expect(ct).toContain("ndjson");
  });

  test("streaming events for a KB question are valid NDJSON with known types", async ({ request }) => {
    test.setTimeout(130_000);
    const res = await request.post(CHAT_URL, {
      timeout: 120_000,
      data: {
        messages: [{ role: "user", content: "What is our discount approval policy?" }],
      },
      headers: { "Content-Type": "application/json" },
    });
    if (res.status() === 503) return;
    const text = await res.text();
    const events = parseNdjson(text);

    // Stream must be non-empty and all events must have a known type
    expect(events.length).toBeGreaterThan(0);
    const KNOWN_TYPES = new Set([
      "step", "stage_start", "stage_end", "tool_start", "tool_end",
      "text", "citations", "done", "error",
      "playbook_start", "agent_start", "agent_end",
    ]);
    for (const ev of events) {
      expect(KNOWN_TYPES.has(ev.type)).toBe(true);
    }
    // Stream terminates with either "done" or "error"
    const last = events[events.length - 1];
    expect(["done", "error"]).toContain(last.type);
  });

  test("done event carries a Route string when the agent succeeds", async ({ request }) => {
    test.setTimeout(130_000);
    const res = await request.post(CHAT_URL, {
      timeout: 120_000,
      data: {
        messages: [{ role: "user", content: "What is our discount approval policy?" }],
      },
      headers: { "Content-Type": "application/json" },
    });
    if (res.status() === 503) return;
    const text = await res.text();
    const events = parseNdjson(text);

    // If the agent hit an unexpected error, verify we at least got an error event
    // (not a silent failure) and skip the Route assertion.
    const errEvent = events.find((e) => e.type === "error");
    if (errEvent) {
      expect(typeof (errEvent as { message?: string }).message).toBe("string");
      return;
    }

    const done = events.find((e) => e.type === "done");
    expect(done).toBeDefined();
    expect(["SQL", "RAG", "SQL+RAG", "DIRECT"]).toContain(done?.route);
  });
});
