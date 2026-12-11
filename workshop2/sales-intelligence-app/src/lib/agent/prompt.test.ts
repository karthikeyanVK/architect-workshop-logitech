import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Config } from "../config";
import { buildSystemPrompt, loadFewShotExamples } from "./prompt";

const EXAMPLES_PATH = path.join(process.cwd(), "src/lib/agent/few-shot-examples.md");

const minimalCfg = {} as Config;

// ── loadFewShotExamples ───────────────────────────────────────────────────────

describe("loadFewShotExamples", () => {
  it("loads the actual few-shot-examples.md file and returns non-empty content", () => {
    const content = loadFewShotExamples(EXAMPLES_PATH);
    expect(content.length).toBeGreaterThan(0);
    expect(content).toContain("**bold**");
  });

  it("returns empty string for a non-existent file", () => {
    expect(loadFewShotExamples("/nonexistent/path/that/does/not/exist.md")).toBe("");
  });

  it("returns empty string for a file with only whitespace", () => {
    const tmp = path.join(os.tmpdir(), `test-empty-${Date.now()}.md`);
    fs.writeFileSync(tmp, "   \n  \t  ");
    try {
      expect(loadFewShotExamples(tmp)).toBe("");
    } finally {
      fs.unlinkSync(tmp);
    }
  });

  it("uses the default path when no argument is provided", () => {
    const content = loadFewShotExamples();
    expect(content).toBe(loadFewShotExamples(EXAMPLES_PATH));
  });
});

// ── buildSystemPrompt ─────────────────────────────────────────────────────────

describe("buildSystemPrompt", () => {
  it("returns the base prompt unchanged when no examples are provided", () => {
    const prompt = buildSystemPrompt(minimalCfg);
    expect(prompt).toContain("Sales Intelligence Agent");
    expect(prompt).toContain("## Routing");
    expect(prompt).toContain("## Data dictionary");
    expect(prompt).toContain("## Grounding and honesty");
    expect(prompt).toContain("## Citations (required)");
    expect(prompt).toContain("## Tool Rules");
    expect(prompt).toContain("## Style");
  });

  it("includes today's date in the prompt", () => {
    const prompt = buildSystemPrompt(minimalCfg, "2026-12-11");
    expect(prompt).toContain("Today is 2026-12-11.");
  });

  it("appends few-shot examples when provided", () => {
    const examples = "## Example 1\nInput: 150000\nOutput: **150,000**";
    const prompt = buildSystemPrompt(minimalCfg, undefined, examples);
    expect(prompt).toContain(examples);
  });

  it("does not add any examples section when fewShotExamples is empty", () => {
    const prompt = buildSystemPrompt(minimalCfg, undefined, "");
    expect(prompt).not.toContain("## Example");
    expect(prompt.endsWith("grounded in the evidence.")).toBe(true);
  });

  it("examples appear after all base prompt sections", () => {
    const examples = "EXAMPLES_MARKER";
    const prompt = buildSystemPrompt(minimalCfg, undefined, examples);
    const styleEnd = prompt.indexOf("grounded in the evidence.");
    const exampleStart = prompt.indexOf("EXAMPLES_MARKER");
    expect(exampleStart).toBeGreaterThan(styleEnd);
  });

  it("separates the base prompt and examples with a blank line", () => {
    const examples = "EXAMPLES_MARKER";
    const prompt = buildSystemPrompt(minimalCfg, undefined, examples);
    expect(prompt).toContain("grounded in the evidence.\n\nEXAMPLES_MARKER");
  });
});

// ── Integration: final prompt passed to the LLM ───────────────────────────────

describe("final system prompt (simulates what run.ts passes to the LLM)", () => {
  it("contains the few-shot examples when loaded from the real file", () => {
    const examples = loadFewShotExamples(EXAMPLES_PATH);
    const prompt = buildSystemPrompt(minimalCfg, undefined, examples);
    expect(prompt).toContain(examples);
    expect(prompt).toContain("Sales Intelligence Agent");
  });

  it("includes bold formatting instruction from the examples file", () => {
    const examples = loadFewShotExamples(EXAMPLES_PATH);
    const prompt = buildSystemPrompt(minimalCfg, undefined, examples);
    expect(prompt).toContain("**bold**");
  });

  it("produces a single string with no duplicate prompt sections", () => {
    const examples = loadFewShotExamples(EXAMPLES_PATH);
    const prompt = buildSystemPrompt(minimalCfg, undefined, examples);
    const routingCount = (prompt.match(/## Routing/g) ?? []).length;
    const styleCount = (prompt.match(/## Style/g) ?? []).length;
    expect(routingCount).toBe(1);
    expect(styleCount).toBe(1);
  });
});
