/**
 * Unit tests for citation extraction logic.
 * Covers the CITE_RE pattern and the citation-marking pass in graph.ts.
 */
import { describe, expect, it } from "vitest";

// Reproduce the citation regex from graph.ts
const CITE_RE = /\[(S\d+(?:\s*[,;]\s*S\d+)*)\]/g;

function extractCited(answer: string): Set<string> {
  const cited = new Set<string>();
  for (const m of answer.matchAll(CITE_RE)) {
    for (const id of m[1].split(/[,;]\s*/)) cited.add(id.trim());
  }
  return cited;
}

describe("citation extraction (CITE_RE)", () => {
  it("extracts a single citation", () => {
    const cited = extractCited("Revenue was $5M [S1] in Q4.");
    expect(cited).toEqual(new Set(["S1"]));
  });

  it("extracts multiple separate citations", () => {
    const cited = extractCited("See [S1] and [S2] for details.");
    expect(cited).toEqual(new Set(["S1", "S2"]));
  });

  it("extracts comma-separated citations within one bracket", () => {
    const cited = extractCited("According to [S1, S2, S3] the policy is...");
    expect(cited).toEqual(new Set(["S1", "S2", "S3"]));
  });

  it("extracts semicolon-separated citations within one bracket", () => {
    const cited = extractCited("Evidence from [S1; S2].");
    expect(cited).toEqual(new Set(["S1", "S2"]));
  });

  it("handles mixed separators", () => {
    const cited = extractCited("Data [S1, S3; S5].");
    expect(cited).toEqual(new Set(["S1", "S3", "S5"]));
  });

  it("returns empty set when no citations are present", () => {
    const cited = extractCited("Here is an answer with no citations at all.");
    expect(cited.size).toBe(0);
  });

  it("does not match plain brackets without S# pattern", () => {
    const cited = extractCited("Value is [42] and [other].");
    expect(cited.size).toBe(0);
  });

  it("handles citations at the start and end of the string", () => {
    const cited = extractCited("[S1] opens the sentence and closes [S2]");
    expect(cited).toEqual(new Set(["S1", "S2"]));
  });

  it("deduplicated — same source cited multiple times counts once", () => {
    const cited = extractCited("[S1] is good. Also [S1] again.");
    expect(cited.size).toBe(1);
    expect(cited.has("S1")).toBe(true);
  });
});

describe("source cited flag derivation", () => {
  it("marks cited sources correctly", () => {
    type Source = { id: string; cited?: boolean };
    const answer = "Revenue [S1] and pipeline [S3].";
    const sources: Source[] = [
      { id: "S1" },
      { id: "S2" },
      { id: "S3" },
    ];
    const cited = extractCited(answer);
    for (const s of sources) s.cited = cited.has(s.id);

    expect(sources[0].cited).toBe(true);
    expect(sources[1].cited).toBe(false);
    expect(sources[2].cited).toBe(true);
  });
});
