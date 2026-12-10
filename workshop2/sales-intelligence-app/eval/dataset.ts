/* Generates eval/queries.json. Run: npx tsx --env-file=.env eval/dataset.ts  (see eval/DATASET.md).
   Standalone: no src/lib imports (server-only). Idempotent: LLM/embedding/SQL results cached in eval/.cache. */
import { CosmosClient } from "@azure/cosmos";
import { AzureOpenAI } from "openai";
import sql from "mssql";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SEED = 42, TARGET = 200, SPARE = 14, TOPK = 30, BATCH = 8, CONC = 6;
const env = (k: string) => (process.env[k] ?? "").trim();
const wa = (b: string, a: string) => (b.endsWith("-" + a) ? b : b + "-" + a);
const dir = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const CACHE = path.join(dir, ".cache");
fs.mkdirSync(CACHE, { recursive: true });

// ---- seeded rng (mulberry32)
let s = SEED;
const rnd = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffle = <T,>(a: T[]) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---- disk cache keyed by hash
async function cached<T>(ns: string, key: string, fn: () => Promise<T>): Promise<T> {
  const f = path.join(CACHE, `${ns}-${crypto.createHash("sha1").update(key).digest("hex")}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  const v = await fn();
  fs.writeFileSync(f, JSON.stringify(v));
  return v;
}
async function pmap<T, R>(xs: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await fn(xs[k], k); } }));
  return out;
}
const retry = async <T,>(fn: () => Promise<T>): Promise<T> => { for (let a = 0; ; a++) { try { return await fn(); } catch (e) { if (a >= 4) throw e; await new Promise((r) => setTimeout(r, 1500 * (a + 1))); } } };

// ---- clients
const aud = env("AUDIENCE_NAME").toLowerCase();
const cosmos = new CosmosClient({ endpoint: env("COSMOS_ENDPOINT"), key: env("COSMOS_KEY") });
const ct = cosmos.database(wa(env("COSMOS_DATABASE"), aud)).container(wa(env("COSMOS_CONTAINER"), aud));
const ai = new AzureOpenAI({ endpoint: env("API_BASE"), apiKey: env("API_KEY"), apiVersion: env("API_VERSION") });
const CHAT = env("DEPLOYMENT_NAME"), EMB = env("EMBEDDING_DEPLOYMENT"), DIMS = Number(env("EMBEDDING_DIMENSIONS") || 1536);

interface Chunk { docId: string; title: string; category: string; subcategory: string; heading_path: string; chunk_index: number; text: string; customer_ids: string[]; opportunity_ids: string[]; sales_rep_ids: string[]; lead_ids: string[]; key: string }
const key = (c: { docId: string; chunk_index: number }) => `${c.docId}#${c.chunk_index}`;
const hasIds = (c: Chunk) => c.customer_ids.length + c.opportunity_ids.length > 0;

async function chat(prompt: string, system: string, temperature: number): Promise<any> {
  const r = await retry(() => ai.chat.completions.create({ model: CHAT, temperature, seed: SEED, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }));
  return JSON.parse(r.choices[0].message.content ?? "{}");
}
const embed = (t: string) => cached("emb", t, async () => (await retry(() => ai.embeddings.create({ model: EMB, input: t, dimensions: DIMS }))).data[0].embedding);

async function main() {
  // 1. chunks
  const { resources } = await ct.items.query("SELECT c.docId,c.title,c.category,c.subcategory,c.heading_path,c.chunk_index,c.text,c.customer_ids,c.opportunity_ids,c.sales_rep_ids,c.lead_ids FROM c WHERE c.type='chunk'").fetchAll();
  const chunks: Chunk[] = resources.map((r: any) => ({ ...r, customer_ids: r.customer_ids ?? [], opportunity_ids: r.opportunity_ids ?? [], sales_rep_ids: r.sales_rep_ids ?? [], lead_ids: r.lead_ids ?? [], key: key(r) }));
  const byKey = new Map(chunks.map((c) => [c.key, c]));
  const cats = [...new Set(chunks.map((c) => c.category))].sort();
  const perCat = Object.fromEntries(cats.map((k) => [k, chunks.filter((c) => c.category === k).length]));
  console.log("chunks", chunks.length, "docs", new Set(chunks.map((c) => c.docId)).size, perCat);

  // sample: skip tiny; drop surplus from over-represented categories, preferring non-first chunks of a doc
  let pool = chunks.filter((c) => c.text.trim().length >= 150);
  const rank = new Map<string, number>(); const seen: Record<string, number> = {};
  for (const c of [...pool].sort((a, b) => a.docId.localeCompare(b.docId) || a.chunk_index - b.chunk_index)) rank.set(c.key, (seen[c.docId] = (seen[c.docId] ?? -1) + 1));
  const want = TARGET + SPARE;
  const maxCat = Math.max(...Object.values(perCat));
  const droppable = shuffle(pool.filter((c) => !hasIds(c) && perCat[c.category] > maxCat * 0.9)).sort((a, b) => rank.get(b.key)! - rank.get(a.key)!);
  const drop = new Set(droppable.slice(0, Math.max(0, pool.length - want)).map((c) => c.key));
  pool = pool.filter((c) => !drop.has(c.key));
  // assign types
  const ids = shuffle(pool.filter(hasIds)); const typeOf = new Map<string, string>();
  ids.forEach((c, i) => typeOf.set(c.key, i < 20 ? "id_exact" : i < 40 ? "multi_hop" : "customer"));
  const rest = shuffle(pool.filter((c) => !hasIds(c)));
  rest.forEach((c, i) => typeOf.set(c.key, c.category === "Customer Intelligence" ? "customer" : i % 2 ? "paraphrase" : "policy"));
  const sources = shuffle(pool);

  // 2. SQL context
  const db = await sql.connect(env("SQL_DB_SALESINTELLIGENCE"));
  const q = async (text: string, codes: string[]) => { const rq = db.request(); codes.forEach((c, i) => rq.input("p" + i, c)); return (await rq.query(text.replace("@LIST", codes.map((_, i) => "@p" + i).join(",")))).recordset; };
  const sqlCtx = async (c: Chunk): Promise<string> => cached("sql", c.key, async () => {
    const out: string[] = [];
    if (c.customer_ids.length) for (const r of await q("SELECT customer_code,company_name,industry,region,country,customer_segment,customer_status,annual_revenue FROM customers WHERE customer_code IN (@LIST)", c.customer_ids)) out.push("CUSTOMER " + JSON.stringify(r));
    if (c.opportunity_ids.length) for (const r of await q("SELECT o.opportunity_code,o.opportunity_name,o.deal_stage,o.deal_value,o.expected_close_date,o.competitor,o.loss_reason,cu.company_name,cu.region,r.name rep_name FROM opportunities o LEFT JOIN customers cu ON cu.customer_id=o.customer_id LEFT JOIN sales_representatives r ON r.sales_rep_id=o.sales_rep_id WHERE o.opportunity_code IN (@LIST)", c.opportunity_ids)) out.push("OPPORTUNITY " + JSON.stringify(r));
    if (c.sales_rep_ids.length) for (const r of await q("SELECT rep_code,name,region,team FROM sales_representatives WHERE rep_code IN (@LIST)", c.sales_rep_ids)) out.push("REP " + JSON.stringify(r));
    return out.join("\n");
  });

  // 3. query generation
  const TYPE_RULES: Record<string, string> = {
    policy: "A factual question about the policy/process/product fact in the passage. Natural wording.",
    customer: "An account-specific question that names the REAL customer (company name from the passage or SQL context).",
    id_exact: "A question that includes one real identifier verbatim (e.g. OPP-0663 or CUST-0001) taken from the IDs below, asking something the passage answers.",
    paraphrase: "A question answerable by the passage but using different vocabulary: avoid copying distinctive words/phrases from the passage; use synonyms and plain language.",
    multi_hop: "A question that combines a SQL fact (customer name, deal stage, deal value, region, competitor or rep) with the knowledge in the passage, e.g. what the KB guidance says for that specific deal/account.",
  };
  const SYS = "You write realistic search questions that a sales rep or sales manager would type into a sales-intelligence assistant. Use only entities that appear in the provided passage/context; never invent names, numbers or codes. Return JSON {\"query\": string}. One question, 8-30 words, no preamble.";
  const gen = (c: Chunk, type: string, ctx: string) => cached("gen", `${c.key}|${type}|v1`, async () => {
    const idl = [...c.customer_ids, ...c.opportunity_ids, ...c.sales_rep_ids, ...c.lead_ids].join(", ") || "(none)";
    const p = `Question type: ${type}. ${TYPE_RULES[type]}\n\nDocument: ${c.title} [${c.category} / ${c.subcategory}]\nIDs: ${idl}\nSQL context:\n${ctx || "(none)"}\n\nPassage:\n${c.text.slice(0, 2500)}`;
    return (await chat(p, SYS, 0.7)).query as string;
  });
  const codeRe = /\b(?:OPP|CUST|REP|LEAD)-\d+\b/;
  const drafts = (await pmap(sources, CONC, async (c) => {
    const type = typeOf.get(c.key)!; const ctx = await sqlCtx(c);
    let query = (await gen(c, type, ctx))?.trim();
    if (type === "id_exact" && query && !codeRe.test(query)) { query = undefined as any; }
    return query ? { c, type, query } : null;
  })).filter(Boolean) as { c: Chunk; type: string; query: string }[];
  // dedupe
  const seenQ = new Set<string>(); const kept: typeof drafts = [];
  for (const d of drafts) { const n = d.query.toLowerCase().replace(/\W+/g, " ").trim(); if (!seenQ.has(n)) { seenQ.add(n); kept.push(d); } }
  // trim to TARGET: drop surplus from non-id types first
  const keep = [...kept]; for (let i = keep.length - 1; i >= 0 && keep.length > TARGET; i--) if (!["id_exact", "multi_hop"].includes(keep[i].type)) keep.splice(i, 1);
  if (keep.length < TARGET) throw new Error(`only ${keep.length} queries`);
  console.log("queries", keep.length, "(drafts", drafts.length, ")");

  // 4. labels
  const JSYS = "You grade whether a knowledge-base passage answers a user question. Grades: 0 irrelevant, 1 marginally related, 2 partially answers, 3 fully answers. Return JSON {\"grades\":[{\"i\":<index>,\"g\":<0-3>}...]} covering every passage.";
  const out: any[] = [];
  await pmap(keep, 3, async (d, qi) => {
    const src = d.c; const emb = await embed(d.query);
    const vec: string[] = await cached("vec", d.query, async () => {
      const r = await ct.items.query({ query: `SELECT TOP ${TOPK} c.docId,c.chunk_index FROM c WHERE c.type='chunk' ORDER BY VectorDistance(c.embedding,@e)`, parameters: [{ name: "@e", value: emb }] }).fetchAll();
      return r.resources.map((x: any) => key(x));
    });
    const share = (a: string[], b: string[]) => a.some((x) => b.includes(x));
    const linked = chunks.filter((x) => x.key !== src.key && (x.docId === src.docId || share(x.customer_ids, src.customer_ids) || share(x.opportunity_ids, src.opportunity_ids) || share(x.sales_rep_ids, src.sales_rep_ids) || share(x.lead_ids, src.lead_ids))).map((x) => x.key);
    const cand = [...new Set([...vec, ...linked.slice(0, 20)])].filter((k) => k !== src.key && byKey.has(k));
    const labels: Record<string, number> = { [src.key]: 3 };
    const batches: string[][] = []; for (let i = 0; i < cand.length; i += BATCH) batches.push(cand.slice(i, i + BATCH));
    for (const b of batches) {
      const g = await cached("judge", d.query + "|" + b.join(","), async () => {
        const body = b.map((k, i) => `[${i}] (${byKey.get(k)!.title} / ${byKey.get(k)!.heading_path})\n${byKey.get(k)!.text.slice(0, 1200)}`).join("\n\n");
        return (await chat(`Question: ${d.query}\n\nPassages:\n${body}`, JSYS, 0)).grades as { i: number; g: number }[];
      });
      for (const x of g ?? []) { const k = b[x.i]; if (k && x.g >= 1 && x.g <= 3) labels[k] = Math.round(x.g); }
    }
    out[qi] = { query: d.query, type: d.type, category: src.category, sourceKey: src.key, labels };
    if (qi % 20 === 0) console.log("labeled", qi);
  });

  const queries = out.map((o, i) => ({ id: "Q" + String(i + 1).padStart(3, "0"), query: o.query, type: o.type, category: o.category, sourceKey: o.sourceKey, expectedDocIds: [...new Set(Object.entries(o.labels).filter(([, g]) => (g as number) >= 2).map(([k]) => k.split("#")[0]))], labels: o.labels }));
  const meta = { generatedAt: new Date().toISOString(), kbChunkCount: chunks.length, labelMethod: "silver: source chunk=3 + gpt-4o-mini graded judge over top-30 vector candidates + linked-id chunks", seed: SEED, model: CHAT };
  fs.writeFileSync(path.join(dir, "queries.json"), JSON.stringify({ meta, queries }, null, 2));
  console.log("wrote", queries.length);
  process.exit(0);
}
main().catch((e) => { console.error(e?.message ?? e); process.exit(1); });
