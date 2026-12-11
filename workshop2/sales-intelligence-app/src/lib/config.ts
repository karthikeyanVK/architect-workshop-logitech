import "server-only";

const str = (k: string, d = ""): string => (process.env[k] ?? d).trim();
const num = (k: string, d: number): number => {
  const v = str(k);
  if (!v) return d;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Env ${k} must be a positive number`);
  return n;
};
const bool = (k: string, d: boolean): boolean => {
  const v = str(k);
  if (!v) return d;
  return /^(true|1|yes)$/i.test(v);
};

/** <base>-<audience>; idempotent if the value already carries the suffix (same rule as the ingestion job). */
export const withAudience = (base: string, audience: string): string =>
  !base ? "" : base.endsWith(`-${audience}`) ? base : `${base}-${audience}`;

export const AUDIENCE_RE = /^[a-z0-9-]{1,12}$/;

export const ALL_TABLES = [
  "activities", "campaigns", "contacts", "customer_health", "customers", "invoices",
  "leads", "opportunities", "products", "sales_representatives", "subscriptions",
] as const;

export interface Config {
  audience: string;
  openai: { endpoint: string; apiKey: string; apiVersion: string; chatDeployment: string; embeddingDeployment: string; dimensions: number };
  cosmos: { endpoint: string; key: string; database: string; container: string };
  kbBlobContainer: string;
  sql: { connectionString: string; allowedTables: string[]; maxRows: number; timeoutMs: number };
  agent: { maxSteps: number; historyMessages: number };
  logLevel: string;
  rerank: {
    endpoint: string;    // COSMOS_INFERENCE_ENDPOINT
    key: string;         // COSMOS_INFERENCE_KEY
    model: string;       // RERANK_MODEL, default "aisearch-reranker"
    apiVersion: string;  // RERANK_API_VERSION, default "2026-10-30"
    path: string;        // RERANK_PATH, default "/inference/semanticReranking"
    enabled: boolean;    // RERANK_ENABLED, default true
    candidates: number;  // RERANK_CANDIDATES pool size, default 30 (clamped 20–50)
    topN: number;        // RERANK_TOP_N final results, default 5
    timeoutMs: number;   // RERANK_TIMEOUT_MS, default 10000
  };
}

let cached: Config | undefined;

export function loadConfig(): Config {
  if (cached) return cached;
  const audience = str("AUDIENCE_NAME").toLowerCase();
  const tables = str("SQL_ALLOWED_TABLES").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
  cached = {
    audience,
    openai: {
      endpoint: str("API_BASE"),
      apiKey: str("API_KEY"),
      apiVersion: str("API_VERSION"),
      chatDeployment: str("DEPLOYMENT_NAME"),
      embeddingDeployment: str("EMBEDDING_DEPLOYMENT"),
      dimensions: num("EMBEDDING_DIMENSIONS", 1536),
    },
    cosmos: {
      endpoint: str("COSMOS_ENDPOINT"),
      key: str("COSMOS_KEY"),
      database: withAudience(str("COSMOS_DATABASE"), audience),
      container: withAudience(str("COSMOS_CONTAINER"), audience),
    },
    kbBlobContainer: withAudience(str("KB_BLOB_CONTAINER"), audience),
    sql: {
      // Prefer the read-only login when provided.
      connectionString: str("SQL_DB_SALESINTELLIGENCE_READONLY") || str("SQL_DB_SALESINTELLIGENCE"),
      allowedTables: tables.length ? tables : [...ALL_TABLES],
      maxRows: num("SQL_MAX_ROWS", 200),
      timeoutMs: num("SQL_TIMEOUT_MS", 15000),
    },
    agent: { maxSteps: num("AGENT_MAX_STEPS", 6), historyMessages: num("AGENT_HISTORY_MESSAGES", 20) },
    logLevel: str("LOG_LEVEL", "info"),
    rerank: {
      endpoint: str("COSMOS_INFERENCE_ENDPOINT"),
      key: str("COSMOS_INFERENCE_KEY"),
      model: str("RERANK_MODEL", "aisearch-reranker"),
      apiVersion: str("RERANK_API_VERSION", "2026-10-30"),
      path: str("RERANK_PATH", "/inference/semanticReranking"),
      enabled: bool("RERANK_ENABLED", true),
      candidates: Math.min(50, Math.max(20, num("RERANK_CANDIDATES", 30))),
      topN: num("RERANK_TOP_N", 5),
      timeoutMs: num("RERANK_TIMEOUT_MS", 10000),
    },
  };
  return cached;
}

/** Names (never values) of required settings that are absent or invalid. Nothing is invented. */
export function missingConfig(cfg: Config = loadConfig()): string[] {
  const m: string[] = [];
  if (!AUDIENCE_RE.test(cfg.audience)) m.push("AUDIENCE_NAME (lowercase alphanumeric/hyphen, max 12)");
  if (!cfg.openai.endpoint) m.push("API_BASE");
  if (!cfg.openai.apiVersion) m.push("API_VERSION");
  if (!cfg.openai.chatDeployment) m.push("DEPLOYMENT_NAME");
  if (!cfg.openai.embeddingDeployment) m.push("EMBEDDING_DEPLOYMENT");
  if (!cfg.cosmos.endpoint) m.push("COSMOS_ENDPOINT");
  if (!cfg.cosmos.key) m.push("COSMOS_KEY");
  if (!str("COSMOS_DATABASE")) m.push("COSMOS_DATABASE");
  if (!str("COSMOS_CONTAINER")) m.push("COSMOS_CONTAINER");
  if (!str("KB_BLOB_CONTAINER")) m.push("KB_BLOB_CONTAINER");
  if (!cfg.sql.connectionString) m.push("SQL_DB_SALESINTELLIGENCE");
  return m;
}

/** Non-fatal config warnings (no values). */
export function configWarnings(): string[] {
  const w: string[] = [];
  if (!str("SQL_DB_SALESINTELLIGENCE_READONLY")) w.push("SQL_DB_SALESINTELLIGENCE_READONLY not set; using main SQL login (app-level read-only guard only)");
  if (bool("RERANK_ENABLED", true) && (!str("COSMOS_INFERENCE_ENDPOINT") || !str("COSMOS_INFERENCE_KEY")))
    w.push("RERANK_ENABLED is true but COSMOS_INFERENCE_ENDPOINT or COSMOS_INFERENCE_KEY is missing; reranking will be skipped");
  return w;
}
