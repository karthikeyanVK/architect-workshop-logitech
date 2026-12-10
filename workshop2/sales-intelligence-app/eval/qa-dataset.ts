/* Generates eval/qa.json (LLM answer-quality set). Run via `npm run build:rerank-dataset` (after dataset.ts).
   SQL-grounded expected answers come from read-only SELECTs (runQuery always rolls back); KB-grounded ones are
   written by the chat model from the labelled source chunks of eval/queries.json. LLM output cached in eval/.cache. */
import { CosmosClient } from "@azure/cosmos";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../src/lib/config";
import { getOpenAI } from "../src/lib/openai";
import { runQuery } from "../src/lib/sql/db";
import type { AnswerFormat, Route } from "./metrics";

export interface QaItem {
  id: string;
  question: string;
  category: "sql" | "kb" | "sql+kb";
  expectedAnswer: string;
  requiredFacts: string[];
  expectedRoute: Route;
  expectedFormat: AnswerFormat;
  relevantKeys: string[];
}

const DIR = __dirname;
const CACHE = path.join(DIR, ".cache");
type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });

async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  fs.mkdirSync(CACHE, { recursive: true });
  const f = path.join(CACHE, `qa-${crypto.createHash("sha1").update(key).digest("hex")}.json`);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  const v = await fn();
  fs.writeFileSync(f, JSON.stringify(v));
  return v;
}

const rows = async (text: string, params: Row = {}) => (await runQuery<Row>(text, params, 1000)).rows;

type SqlCase = Omit<QaItem, "id" | "category" | "expectedRoute" | "relevantKeys">;

/** Fixed question templates; answers computed from the live DB at build time. */
async function sqlCases(): Promise<SqlCase[]> {
  const out: SqlCase[] = [];
  const add = (question: string, expectedFormat: AnswerFormat, facts: string[], expectedAnswer = facts.join("; ")) =>
    out.push({ question, expectedAnswer, requiredFacts: facts, expectedFormat });

  const [c] = await rows("SELECT COUNT(*) n FROM dbo.customers");
  add("How many customers do we have in total?", "markdown", [`${n(c.n)} customers`]);

  const reg = await rows("SELECT region, COUNT(*) n FROM dbo.customers GROUP BY region ORDER BY n DESC");
  add("How many customers do we have in each region?", "table", reg.map((r) => `${r.region}: ${n(r.n)}`));

  const seg = await rows("SELECT customer_segment s, COUNT(*) n FROM dbo.customers GROUP BY customer_segment ORDER BY n DESC");
  add("Break down our customers by segment.", "table", seg.map((r) => `${r.s}: ${n(r.n)}`));

  const top = await rows("SELECT TOP 5 company_name, annual_revenue FROM dbo.customers ORDER BY annual_revenue DESC");
  add("Who are our top 5 customers by annual revenue?", "table", top.map((r) => `${r.company_name}: ${n(r.annual_revenue)}`));

  const [risk] = await rows("SELECT COUNT(*) n FROM dbo.customers WHERE customer_status = 'At Risk'");
  add("How many customers currently have the status At Risk?", "markdown", [`${n(risk.n)} At Risk customers`]);

  const [open] = await rows("SELECT COUNT(*) n, SUM(deal_value) v FROM dbo.opportunities WHERE opportunity_status = 'Open'");
  add("What is the total value of our open pipeline and how many open deals are there?", "markdown", [`${n(open.n)} open deals`, `total value ${n(open.v)}`]);

  const stage = await rows("SELECT deal_stage, COUNT(*) n, SUM(deal_value) v FROM dbo.opportunities GROUP BY deal_stage ORDER BY v DESC");
  add("Show the deal count and total deal value by deal stage.", "table", stage.map((r) => `${r.deal_stage}: ${n(r.n)} deals, ${n(r.v)}`));

  const [won] = await rows("SELECT COUNT(*) n, SUM(deal_value) v FROM dbo.opportunities WHERE deal_stage = 'Closed Won'");
  add("How many deals have we closed won and what is their total value?", "markdown", [`${n(won.n)} Closed Won deals`, `total value ${n(won.v)}`]);

  const comp = await rows("SELECT TOP 3 competitor, COUNT(*) n FROM dbo.opportunities WHERE deal_stage = 'Closed Lost' AND competitor IS NOT NULL AND competitor <> '' GROUP BY competitor ORDER BY n DESC");
  add("Which competitors do we lose to most often? Give the top 3 with lost-deal counts.", "table", comp.map((r) => `${r.competitor}: ${n(r.n)}`));

  const reps = await rows(
    "SELECT TOP 3 r.name, SUM(o.deal_value) v FROM dbo.opportunities o JOIN dbo.sales_representatives r ON r.sales_rep_id = o.sales_rep_id WHERE o.deal_stage = 'Closed Won' GROUP BY r.name ORDER BY v DESC",
  );
  add("Who are the top 3 sales reps by closed-won deal value?", "table", reps.map((r) => `${r.name}: ${n(r.v)}`));

  const [od] = await rows("SELECT COUNT(*) n, SUM(total_amount) v FROM dbo.invoices WHERE payment_status = 'Overdue'");
  add("How many invoices are overdue and what is the total overdue amount?", "markdown", [`${n(od.n)} overdue invoices`, `total ${n(od.v)}`]);

  const plans = await rows("SELECT plan_name, COUNT(*) n FROM dbo.subscriptions WHERE subscription_status = 'Active' GROUP BY plan_name ORDER BY n DESC");
  add("How many active subscriptions do we have per plan?", "table", plans.map((r) => `${r.plan_name}: ${n(r.n)}`));

  const leads = await rows("SELECT lead_status, COUNT(*) n FROM dbo.leads GROUP BY lead_status ORDER BY n DESC");
  add("How many leads are in each lead status?", "table", leads.map((r) => `${r.lead_status}: ${n(r.n)}`));

  const opps = await rows(
    "SELECT TOP 4 o.opportunity_code, o.deal_stage, o.deal_value, cu.company_name FROM dbo.opportunities o JOIN dbo.customers cu ON cu.customer_id = o.customer_id ORDER BY o.deal_value DESC",
  );
  for (const o of opps)
    add(`What is the current deal stage and value of ${o.opportunity_code}, and which customer is it for?`, "markdown", [`stage ${o.deal_stage}`, `value ${n(o.deal_value)}`, `customer ${o.company_name}`]);

  const custs = await rows("SELECT TOP 3 customer_code, company_name, industry, region, customer_segment FROM dbo.customers ORDER BY customer_code");
  for (const cu of custs)
    add(`Give me the profile of ${cu.customer_code}: company name, industry, region and segment.`, "markdown", [
      `${cu.company_name}`, `industry ${cu.industry}`, `region ${cu.region}`, `segment ${cu.customer_segment}`,
    ]);
  return out;
}

interface Q { id: string; query: string; type: string; sourceKey: string; labels: Record<string, number> }

async function main() {
  const cfg = loadConfig();
  const sql = await sqlCases();
  console.log("sql cases", sql.length);

  // KB cases: deterministic pick from the retrieval set (skip vague/short queries).
  const { queries } = JSON.parse(fs.readFileSync(path.join(DIR, "queries.json"), "utf8")) as { queries: Q[] };
  const ok = (q: Q) => q.query.length >= 50 && !/\b(the report|this|that)\b/i.test(q.query);
  const pick = (type: string, k: number) => queries.filter((q) => q.type === type && ok(q)).slice(0, k);
  const kbQs = [...pick("policy", 8), ...pick("paraphrase", 6), ...pick("customer", 6)];
  const mixQs = pick("multi_hop", 4);

  const container = new CosmosClient({ endpoint: cfg.cosmos.endpoint, key: cfg.cosmos.key }).database(cfg.cosmos.database).container(cfg.cosmos.container);
  const { resources } = await container.items
    .query<{ docId: string; chunk_index: number; text: string; customer_ids?: string[]; opportunity_ids?: string[] }>(
      "SELECT c.docId, c.chunk_index, c.text, c.customer_ids, c.opportunity_ids FROM c WHERE c.type = 'chunk'",
    )
    .fetchAll();
  const chunk = new Map(resources.map((r) => [`${r.docId}#${r.chunk_index}`, r]));

  const SYS = `You write the reference answer for an evaluation set. Use ONLY the given passages/SQL facts. Return JSON {"expectedAnswer": "<1-3 sentences>", "requiredFacts": ["<2-4 short atomic facts the answer must contain>"]}.`;
  const kbItem = async (q: Q, withSql: boolean) => {
    const src = chunk.get(q.sourceKey);
    const extra = Object.entries(q.labels).filter(([k, g]) => g === 3 && k !== q.sourceKey).slice(0, 2).map(([k]) => chunk.get(k)?.text ?? "");
    let facts = "";
    if (withSql && src) {
      const codes = [...(src.opportunity_ids ?? [])].slice(0, 3);
      for (const code of codes)
        facts += JSON.stringify(
          (await rows("SELECT o.opportunity_code, o.deal_stage, o.deal_value, o.competitor, cu.company_name FROM dbo.opportunities o LEFT JOIN dbo.customers cu ON cu.customer_id = o.customer_id WHERE o.opportunity_code = @code", { code }))[0] ?? {},
        ) + "\n";
      for (const code of (src.customer_ids ?? []).slice(0, 3))
        facts += JSON.stringify((await rows("SELECT customer_code, company_name, region, customer_segment, customer_status FROM dbo.customers WHERE customer_code = @code", { code }))[0] ?? {}) + "\n";
    }
    const prompt = `QUESTION: ${q.query}\n\nPASSAGES:\n${[src?.text ?? "", ...extra].map((t, i) => `[${i + 1}] ${t.slice(0, 2500)}`).join("\n\n")}${facts ? `\n\nSQL FACTS:\n${facts}` : ""}`;
    const r = await cached(`${q.id}|${withSql}|v1|${prompt}`, async () => {
      const res = await getOpenAI().chat.completions.create({
        model: cfg.openai.chatDeployment, temperature: 0, response_format: { type: "json_object" },
        messages: [{ role: "system", content: SYS }, { role: "user", content: prompt }],
      });
      return JSON.parse(res.choices[0]?.message.content ?? "{}") as { expectedAnswer?: string; requiredFacts?: string[] };
    });
    return {
      question: q.query,
      category: withSql ? ("sql+kb" as const) : ("kb" as const),
      expectedAnswer: r.expectedAnswer ?? "",
      requiredFacts: r.requiredFacts ?? [],
      expectedRoute: (withSql ? "SQL+RAG" : "RAG") as Route,
      expectedFormat: "markdown" as const,
      relevantKeys: Object.entries(q.labels).filter(([, g]) => g >= 2).map(([k]) => k),
    };
  };
  const kb = await Promise.all(kbQs.map((q) => kbItem(q, false)));
  const mix = await Promise.all(mixQs.map((q) => kbItem(q, true)));

  // Interleave so `--limit N` samples every category.
  const sqlItems = sql.map((s) => ({ ...s, category: "sql" as const, expectedRoute: "SQL" as Route, relevantKeys: [] }));
  const lists = [sqlItems, kb, mix];
  const merged: Omit<QaItem, "id">[] = [];
  for (let i = 0; merged.length < sqlItems.length + kb.length + mix.length; i++) for (const l of lists) if (l[i]) merged.push(l[i]);
  const items: QaItem[] = merged.map((m, i) => ({ id: `QA${String(i + 1).padStart(3, "0")}`, ...m }));

  const meta = { generatedAt: new Date().toISOString(), model: cfg.openai.chatDeployment, counts: { sql: sqlItems.length, kb: kb.length, "sql+kb": mix.length } };
  fs.writeFileSync(path.join(DIR, "qa.json"), JSON.stringify({ meta, items }, null, 2));
  console.log("wrote qa.json", meta.counts);
  process.exit(0);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
