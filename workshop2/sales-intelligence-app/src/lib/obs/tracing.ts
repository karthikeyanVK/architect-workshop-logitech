import "server-only";
import { SpanStatusCode, trace, type Attributes, type Context, type Span, type Tracer } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BasicTracerProvider, BatchSpanProcessor, type ReadableSpan, type SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { TraceBuffer, type SpanRecord } from "./store";

/**
 * In-process OpenTelemetry tracing. The provider and context manager are deliberately NOT registered globally:
 * Next.js ships its own @opentelemetry/api and would otherwise pour every framework span (incl. the dashboard's
 * own 5s polling) into the buffer. Our spans parent through a private AsyncLocalStorage context manager.
 * ponytail: ring buffer is per process (dev/single instance); set OTEL_EXPORTER_OTLP_ENDPOINT to ship spans to a real backend.
 */

const toMs = ([s, ns]: [number, number]) => s * 1e3 + ns / 1e6;

export function toRecord(s: ReadableSpan): SpanRecord {
  const ctx = s.spanContext();
  return {
    traceId: ctx.traceId,
    spanId: ctx.spanId,
    parentId: s.parentSpanContext?.spanId,
    name: s.name,
    start: toMs(s.startTime),
    durationMs: Math.round(toMs(s.duration) * 10) / 10,
    status: s.status.code === SpanStatusCode.ERROR ? "error" : "ok",
    error: s.status.message || undefined,
    attrs: { ...s.attributes },
  };
}

/** SpanProcessor that copies finished spans into the in-memory ring buffer. */
export class BufferSpanProcessor implements SpanProcessor {
  constructor(private readonly buffer: TraceBuffer) {}
  onStart(): void {}
  onEnd(span: ReadableSpan): void {
    this.buffer.add(toRecord(span));
  }
  forceFlush(): Promise<void> { return Promise.resolve(); }
  shutdown(): Promise<void> { return Promise.resolve(); }
}

interface Obs { tracer: Tracer; cm: AsyncLocalStorageContextManager; buffer: TraceBuffer }
const g = globalThis as unknown as { __obs?: Obs };

/** HMR-safe singleton: one provider + buffer per process. */
function obs(): Obs {
  if (g.__obs) return g.__obs;
  const buffer = new TraceBuffer(200);
  const processors: SpanProcessor[] = [new BufferSpanProcessor(buffer)];
  const otlp = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (otlp) processors.push(new BatchSpanProcessor(new OTLPTraceExporter({ url: `${otlp.replace(/\/+$/, "")}/v1/traces` })));
  const provider = new BasicTracerProvider({
    resource: resourceFromAttributes({ "service.name": process.env.OTEL_SERVICE_NAME?.trim() || "sales-intelligence-app" }),
    spanProcessors: processors,
  });
  g.__obs = { tracer: provider.getTracer("sales-intelligence"), cm: new AsyncLocalStorageContextManager().enable(), buffer };
  return g.__obs;
}

export const traceBuffer = (): TraceBuffer => obs().buffer;

/** Active span of the private context (used by the logger for trace_id/span_id). */
export const activeSpan = (): Span | undefined => trace.getSpan(obs().cm.active());

function fail(span: Span, e: unknown) {
  const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300);
  const status = (e as { status?: unknown })?.status;
  if (typeof status === "number") span.setAttribute("http.response.status_code", status);
  if (status === 429) span.setAttribute("error.type", "rate_limited");
  span.setStatus({ code: SpanStatusCode.ERROR, message: msg });
}

/** Mark a span failed without throwing (for code paths that turn errors into values). */
export const markError = (span: Span, message: string) => span.setStatus({ code: SpanStatusCode.ERROR, message: message.slice(0, 300) });

function start(name: string, attrs: Attributes): { span: Span; ctx: Context } {
  const { tracer, cm } = obs();
  const parent = cm.active();
  const span = tracer.startSpan(name, { attributes: attrs }, parent);
  return { span, ctx: trace.setSpan(parent, span) };
}

/** Run fn inside a child span of the active one. Errors are recorded and rethrown; the span always ends. */
export async function withSpan<T>(name: string, attrs: Attributes, fn: (span: Span) => Promise<T> | T): Promise<T> {
  const { span, ctx } = start(name, attrs);
  try {
    return await obs().cm.with(ctx, () => fn(span));
  } catch (e) {
    fail(span, e);
    throw e;
  } finally {
    span.end();
  }
}

/** Span around an async generator: every resume runs inside the span's context, so nested spans parent correctly. */
export async function* withSpanGen<T>(name: string, attrs: Attributes, make: (span: Span) => AsyncGenerator<T>): AsyncGenerator<T> {
  const { span, ctx } = start(name, attrs);
  const { cm } = obs();
  const it = cm.with(ctx, () => make(span));
  try {
    for (;;) {
      const r = await cm.with(ctx, () => it.next());
      if (r.done) return;
      yield r.value;
    }
  } catch (e) {
    fail(span, e);
    throw e;
  } finally {
    await cm.with(ctx, () => it.return?.(undefined)).catch(() => undefined);
    span.end();
  }
}

interface Usage { prompt_tokens?: number; completion_tokens?: number }

/** Semconv token attributes; null-safe (usage is absent on some responses / mocked clients). */
export function setUsage(span: Span, usage: Usage | null | undefined) {
  if (!usage) return;
  if (typeof usage.prompt_tokens === "number") span.setAttribute("gen_ai.usage.input_tokens", usage.prompt_tokens);
  if (typeof usage.completion_tokens === "number") span.setAttribute("gen_ai.usage.output_tokens", usage.completion_tokens);
}

export const llmAttrs = (model: string, stream = false): Attributes => ({
  "gen_ai.system": "azure.openai",
  "gen_ai.operation.name": "chat",
  "gen_ai.request.model": model,
  "llm.stream": stream,
});

/** Non-streaming chat completion in an `llm.chat` span with model, usage and latency (= span duration). */
export const tracedChat = <T extends { usage?: Usage | null; model?: string }>(model: string, call: () => Promise<T>): Promise<T> =>
  withSpan("llm.chat", llmAttrs(model), async (span) => {
    const res = await call();
    setUsage(span, res?.usage);
    if (res?.model) span.setAttribute("gen_ai.response.model", res.model);
    return res;
  });
