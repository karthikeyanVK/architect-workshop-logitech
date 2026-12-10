import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/config", () => ({ missingConfig: vi.fn(() => [] as string[]) }));
vi.mock("@/lib/decision/run", () => ({ MAX_QUESTION_CHARS: 500, runDecision: vi.fn() }));

import { missingConfig } from "@/lib/config";
import { runDecision } from "@/lib/decision/run";
import { POST, runtime } from "./route";

const post = (body: unknown, signal?: AbortSignal) =>
  POST(new Request("http://x/api/decision", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), signal }));

beforeEach(() => {
  vi.mocked(missingConfig).mockReturnValue([]);
  vi.mocked(runDecision).mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("POST /api/decision", () => {
  it("exports nodejs runtime", () => expect(runtime).toBe("nodejs"));

  it("503 when configuration is missing", async () => {
    vi.mocked(missingConfig).mockReturnValue(["API_KEY"]);
    const res = await post({ question: "q" });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ missing: ["API_KEY"] });
  });

  it.each([["not json"], [{}], [{ question: "" }], [{ question: "   " }], [{ question: 5 }], [{ question: "x".repeat(501) }]])("400 for %j", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(runDecision).not.toHaveBeenCalled();
  });

  it("200 returns the result and trims the question", async () => {
    vi.mocked(runDecision).mockResolvedValue({ recommended: "A" } as never);
    const res = await post({ question: "  go?  " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ recommended: "A" });
    expect(vi.mocked(runDecision).mock.calls[0][0]).toBe("go?");
  });

  it("422 when the analysis cannot form a matrix", async () => {
    vi.mocked(runDecision).mockRejectedValue(new Error("The analysis defined fewer than 2 options"));
    expect((await post({ question: "q" })).status).toBe(422);
  });

  it("500 hides internals", async () => {
    vi.mocked(runDecision).mockRejectedValue(new Error("secret connection string"));
    const res = await post({ question: "q" });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});
