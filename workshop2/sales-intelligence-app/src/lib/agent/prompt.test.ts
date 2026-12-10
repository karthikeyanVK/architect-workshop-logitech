import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Config } from "../config";
import { FEW_SHOT_FILE, buildSystemPrompt, loadFewShotExamples } from "./prompt";

const cfg = {} as Config;
const TODAY = "2026-01-02";

let dir: string;
let base: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "fewshot-"));
  base = buildSystemPrompt(cfg, TODAY, path.join(dir, "missing.md"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const tmp = (name: string, body: string) => { const f = path.join(dir, name); writeFileSync(f, body); return f; };

describe("loadFewShotExamples", () => {
  it("loads the real few-shot file", () => {
    const text = loadFewShotExamples();
    expect(text).toContain("## Example 1");
    expect(text).toContain("**150,000**");
  });

  it("returns '' for a missing file", () => {
    expect(loadFewShotExamples(path.join(dir, "nope.md"))).toBe("");
  });

  it("returns '' for empty / whitespace-only file", () => {
    expect(loadFewShotExamples(tmp("empty.md", ""))).toBe("");
    expect(loadFewShotExamples(tmp("blank.md", " \n\t\n"))).toBe("");
  });
});

describe("buildSystemPrompt", () => {
  it("includes the examples exactly once, after the existing sections", () => {
    const p = buildSystemPrompt(cfg, TODAY);
    expect(p).toContain(loadFewShotExamples(FEW_SHOT_FILE));
    expect(p.split("## Example 1").length - 1).toBe(1);
    expect(p.indexOf("## Formatting examples")).toBeGreaterThan(p.indexOf("## Style"));
  });

  it("falls back to the unchanged base prompt when file missing or empty", () => {
    const empty = buildSystemPrompt(cfg, TODAY, tmp("e.md", "  "));
    expect(empty).toBe(base);
    expect(empty).not.toContain("Formatting examples");
  });

  it("keeps existing prompt content (base is an exact prefix)", () => {
    expect(buildSystemPrompt(cfg, TODAY).startsWith(base)).toBe(true);
    expect(base).toContain(`Today is ${TODAY}.`);
    for (const h of ["## Routing", "## Data dictionary", "## Citations (required)", "## Tool Rules", "## Style"]) expect(base).toContain(h);
  });

  it("uses a custom few-shot file", () => {
    const p = buildSystemPrompt(cfg, TODAY, tmp("c.md", "Custom **7** example"));
    expect(p.endsWith("Custom **7** example")).toBe(true);
    expect(p).not.toContain("## Example 1");
  });
});
