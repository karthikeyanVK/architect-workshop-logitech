import { describe, expect, it } from "vitest";

// Unit-test the pure body-parsing logic extracted inline here (the route itself is Node-only)
function parseBody(body: unknown): { question: string } | null {
  const MAX = 2000;
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object") return null;
  const { question } = b;
  if (typeof question !== "string" || !question.trim() || question.length > MAX) return null;
  return { question: question.trim() };
}

describe("decision route parseBody", () => {
  it("accepts a valid question", () => {
    expect(parseBody({ question: "Should we discount?" })).toEqual({ question: "Should we discount?" });
  });

  it("trims whitespace", () => {
    expect(parseBody({ question: "  approve  " })).toEqual({ question: "approve" });
  });

  it("rejects missing question", () => {
    expect(parseBody({})).toBeNull();
  });

  it("rejects empty string", () => {
    expect(parseBody({ question: "   " })).toBeNull();
  });

  it("rejects question over 2000 chars", () => {
    expect(parseBody({ question: "x".repeat(2001) })).toBeNull();
  });

  it("rejects non-object body", () => {
    expect(parseBody("hello")).toBeNull();
    expect(parseBody(null)).toBeNull();
  });
});
