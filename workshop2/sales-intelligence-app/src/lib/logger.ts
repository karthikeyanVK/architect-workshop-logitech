import "server-only";
import { activeSpan } from "./obs/tracing";

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Level = keyof typeof LEVELS;

const SENSITIVE = /key|secret|password|token|connection|authorization/i;

/** Deep copy without keys that look like credentials (defence in depth: callers must still never pass secrets). */
export function redact(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(redact);
  if (!v || typeof v !== "object" || v.constructor !== Object) return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !SENSITIVE.test(k)).map(([k, x]) => [k, redact(x)]));
}

/** Structured JSON-lines logger (same shape as the ingestion job) + trace_id/span_id of the active span. Never pass secrets as fields. */
export function makeLogger(minLevel = "info", base: Record<string, unknown> = {}) {
  const min = LEVELS[(minLevel as Level) in LEVELS ? (minLevel as Level) : "info"];
  const emit = (level: Level, msg: string, extra?: Record<string, unknown>) => {
    if (LEVELS[level] < min) return;
    const sc = activeSpan()?.spanContext();
    const trace = sc ? { trace_id: sc.traceId, span_id: sc.spanId } : {};
    const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...trace, ...(redact({ ...base, ...extra }) as object) });
    (level === "error" ? console.error : console.log)(line);
  };
  return {
    debug: (m: string, e?: Record<string, unknown>) => emit("debug", m, e),
    info: (m: string, e?: Record<string, unknown>) => emit("info", m, e),
    warn: (m: string, e?: Record<string, unknown>) => emit("warn", m, e),
    error: (m: string, e?: Record<string, unknown>) => emit("error", m, e),
    child: (more: Record<string, unknown>) => makeLogger(minLevel, { ...base, ...more }),
  };
}
export type Logger = ReturnType<typeof makeLogger>;

export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
