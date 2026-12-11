import { beforeEach, describe, expect, it, vi } from "vitest";

const missingConfig = vi.fn<() => string[]>(() => []);
const runDecision = vi.fn();
vi.mock("@/lib/config", () => ({ missingConfig: () => missingConfig(), loadConfig: () => ({ logLevel: "error" }) }));
vi.mock("@/lib/decision/run", async () => {
  const actual = await vi.importActual<typeof import("@/lib/decision/run")>("@/lib/decision/run");
  return { ...actual, runDecision: (...a: unknown[]) => runDecision(...a) };
});

import { POST, runtime } from "./route";
import { DecisionError } from "@/lib/decision/types";

const post = (body: unknown, raw = false) => POST(new Request("http://x/api/decision", { method: "POST", body: raw ? (body as string) : JSON.stringify(body) }));

beforeEach(() => {
  vi.clearAllMocks();
  missingConfig.mockReturnValue([]);
  runDecision.mockResolvedValue({ question: "q", options: [] });
});

describe("POST /api/decision", () => {
  it("exports nodejs runtime", () => expect(runtime).toBe("nodejs"));

  it("returns the result and passes cleaned input and the request signal", async () => {
    const req = new Request("http://x/api/decision", { method: "POST", body: JSON.stringify({ question: "  Offer?  ", options: [" a ", "b"] }) });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ question: "q", options: [] });
    const [input, opts] = runDecision.mock.calls[0];
    expect(input).toEqual({ question: "Offer?", options: ["a", "b"] });
    expect(opts.signal).toBe(req.signal);
  });

  it("503 with the names of missing config, without running", async () => {
    missingConfig.mockReturnValue(["API_BASE"]);
    const res = await post({ question: "q" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Missing configuration", missing: ["API_BASE"] });
    expect(runDecision).not.toHaveBeenCalled();
  });

  it.each([["{bad", true], [{}, false], [{ question: "" }, false], [{ question: "q", options: ["one"] }, false], [{ question: "q", options: "a" }, false]])("400 on bad input %#", async (body, raw) => {
    expect((await post(body, raw)).status).toBe(400);
    expect(runDecision).not.toHaveBeenCalled();
  });

  it("502 when the agent cannot produce a matrix, without leaking details", async () => {
    runDecision.mockRejectedValue(new DecisionError("agent_failed", "secret internals"));
    const res = await post({ question: "q" });
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toMatch(/secret/);
  });

  it("503 when the model service rejects us", async () => {
    runDecision.mockRejectedValue(Object.assign(new Error("denied"), { status: 401 }));
    expect((await post({ question: "q" })).status).toBe(503);
  });

  it("500 on anything else, without leaking details", async () => {
    runDecision.mockRejectedValue(new Error("db password is hunter2"));
    const res = await post({ question: "q" });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/hunter2/);
  });
});
