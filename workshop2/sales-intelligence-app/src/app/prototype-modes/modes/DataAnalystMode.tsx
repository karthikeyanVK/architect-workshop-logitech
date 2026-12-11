"use client";
import type { ModeConfig } from "../modeTypes";

const customers = [
  { name: "Nebula Dynamics", value: 2840000, pct: 100, arr: "$2.84M", yoy: "+18%", health: "🟢 Healthy" },
  { name: "Cloudworks Inc", value: 2120000, pct: 74.6, arr: "$2.12M", yoy: "-4%", health: "🟡 At Risk" },
  { name: "Apex Retail Group", value: 1970000, pct: 69.4, arr: "$1.97M", yoy: "+11%", health: "🟢 Healthy" },
  { name: "Summit Logistics", value: 1650000, pct: 58.1, arr: "$1.65M", yoy: "+6%", health: "🟢 Healthy" },
  { name: "Evergreen Healthcare", value: 1430000, pct: 50.4, arr: "$1.43M", yoy: "+22%", health: "🟢 Healthy" },
];

const pipelineStages = [
  { stage: "Qualification", amer: "$3.2M", emea: "$2.8M", apac: "$1.4M", total: "$7.4M" },
  { stage: "Solution Design", amer: "$5.1M", emea: "$4.2M", apac: "$2.0M", total: "$11.3M" },
  { stage: "Proof of Value", amer: "$4.8M", emea: "$3.1M", apac: "$1.6M", total: "$9.5M" },
  { stage: "Negotiation", amer: "$3.9M", emea: "$2.7M", apac: "$1.1M", total: "$7.7M" },
  { stage: "Commit", amer: "$1.5M", emea: "$0.9M", apac: "$0.1M", total: "$2.5M" },
];

const regions = [
  { name: "AMER", quota: "$18.0M", actual: "$16.4M", pct: 91, status: "🟡 Near Miss", color: "bg-amber-400" },
  { name: "EMEA", quota: "$14.0M", actual: "$11.9M", pct: 85, status: "🔴 Below", color: "bg-red-500" },
  { name: "APAC", quota: "$8.0M", actual: "$5.2M", pct: 65, status: "🔴 Critical", color: "bg-red-500" },
  { name: "LATAM", quota: "$4.0M", actual: "$4.3M", pct: 108, status: "🟢 Above", color: "bg-emerald-500" },
];

const churnAccounts = [
  { account: "Cloudworks Inc", arr: "$2.12M", risk: "🔴 High", signals: "QBR missed, NPS drop", contact: "23 days ago" },
  { account: "Irongate Mfg", arr: "$890K", risk: "🔴 High", signals: "Exec sponsor left, support tickets up", contact: "31 days ago" },
  { account: "BlueRidge Capital", arr: "$680K", risk: "🟡 Medium", signals: "Usage down 30%", contact: "11 days ago" },
  { account: "Waverly Foods", arr: "$540K", risk: "🟡 Medium", signals: "Contract renewal 45 days out", contact: "8 days ago" },
  { account: "ClearPath Legal", arr: "$320K", risk: "🟡 Medium", signals: "Competitor eval in progress", contact: "5 days ago" },
];

function TableWrapper({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="border-b border-zinc-300 dark:border-zinc-700 px-3 py-2 text-left font-semibold">
      {children}
    </th>
  );
}

function Td({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <td className={`border-b border-zinc-200 dark:border-zinc-800 px-3 py-2 ${className ?? ""}`}>
      {children}
    </td>
  );
}

function Bar({ pct, color = "bg-blue-500" }: { pct: number; color?: string }) {
  return (
    <div className="relative h-2 rounded-full bg-zinc-100 dark:bg-zinc-800">
      <div
        className={`h-2 rounded-full ${color} transition-all`}
        style={{ width: `${Math.min(pct, 100)}%` }}
      />
    </div>
  );
}

function Insight({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 px-4 py-3 text-sm text-blue-800 dark:text-blue-200">
      💡 {children}
    </div>
  );
}

function Q1() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Here are the top 5 customers by paid revenue in 2025, ranked by total ARR collected year-to-date.
      </p>

      {/* Bar chart */}
      <div className="space-y-3">
        {customers.map((c) => (
          <div key={c.name} className="space-y-1">
            <div className="flex justify-between text-xs text-zinc-600 dark:text-zinc-400">
              <span>{c.name}</span>
              <span className="font-medium tabular-nums">${(c.value / 1_000_000).toFixed(2)}M</span>
            </div>
            <Bar pct={c.pct} />
          </div>
        ))}
      </div>

      {/* Table */}
      <TableWrapper>
        <thead>
          <tr className="bg-zinc-50 dark:bg-zinc-800/50">
            <Th>Customer</Th>
            <Th>ARR</Th>
            <Th>YoY Change</Th>
            <Th>Account Health</Th>
          </tr>
        </thead>
        <tbody>
          {customers.map((c) => (
            <tr key={c.name} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30">
              <Td className="font-medium">{c.name}</Td>
              <Td className="tabular-nums">{c.arr}</Td>
              <Td className={`tabular-nums font-medium ${c.yoy.startsWith("+") ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                {c.yoy}
              </Td>
              <Td>{c.health}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrapper>

      <Insight>
        Evergreen Healthcare shows the strongest YoY growth at +22%, while Cloudworks Inc is the only top-5 account declining (-4%) — flag for account review. The top 5 accounts collectively represent <strong>$10.01M ARR</strong>, approximately 23% of total company revenue.
      </Insight>
    </div>
  );
}

function Q2() {
  return (
    <div className="space-y-4">
      <div className="flex gap-6 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-800 px-4 py-3">
        <div>
          <p className="text-xs text-zinc-500">Total Pipeline</p>
          <p className="text-xl font-bold tabular-nums">$38.4M</p>
        </div>
        <div>
          <p className="text-xs text-zinc-500">Open Deals</p>
          <p className="text-xl font-bold tabular-nums">142</p>
        </div>
        <div>
          <p className="text-xs text-zinc-500">Avg Deal Size</p>
          <p className="text-xl font-bold tabular-nums">$270K</p>
        </div>
      </div>

      <TableWrapper>
        <thead>
          <tr className="bg-zinc-50 dark:bg-zinc-800/50">
            <Th>Stage</Th>
            <Th>AMER</Th>
            <Th>EMEA</Th>
            <Th>APAC</Th>
            <Th>Total</Th>
          </tr>
        </thead>
        <tbody>
          {pipelineStages.map((row) => (
            <tr key={row.stage} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30">
              <Td className="font-medium">{row.stage}</Td>
              <Td className="tabular-nums">{row.amer}</Td>
              <Td className="tabular-nums">{row.emea}</Td>
              <Td className="tabular-nums">{row.apac}</Td>
              <Td className="tabular-nums font-semibold">{row.total}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrapper>

      <Insight>
        APAC is significantly underweighted in late-stage pipeline — only <strong>$1.2M</strong> combined across Negotiation and Commit vs $7.8M in AMER. APAC early-stage pipeline appears healthy but conversion to late stages is a risk area for Q4 close.
      </Insight>
    </div>
  );
}

function Q3() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Quota attainment by region as of end of week 49. Three weeks remain in Q4.
      </p>

      <div className="space-y-4">
        {regions.map((r) => (
          <div key={r.name} className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2">
                <span className="font-semibold w-12">{r.name}</span>
                <span className="text-zinc-500 dark:text-zinc-400 text-xs">{r.actual} / {r.quota}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`font-semibold tabular-nums ${r.pct >= 100 ? "text-emerald-600 dark:text-emerald-400" : r.pct >= 90 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400"}`}>
                  {r.pct}%
                </span>
                <span className="text-xs">{r.status}</span>
              </div>
            </div>
            <Bar pct={r.pct} color={r.color} />
          </div>
        ))}
      </div>

      <TableWrapper>
        <thead>
          <tr className="bg-zinc-50 dark:bg-zinc-800/50">
            <Th>Region</Th>
            <Th>Quota</Th>
            <Th>Actual</Th>
            <Th>Attainment</Th>
            <Th>Status</Th>
          </tr>
        </thead>
        <tbody>
          {regions.map((r) => (
            <tr key={r.name} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30">
              <Td className="font-medium">{r.name}</Td>
              <Td className="tabular-nums">{r.quota}</Td>
              <Td className="tabular-nums">{r.actual}</Td>
              <Td className={`tabular-nums font-semibold ${r.pct >= 100 ? "text-emerald-600 dark:text-emerald-400" : r.pct >= 90 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400"}`}>
                {r.pct}%
              </Td>
              <Td>{r.status}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrapper>

      <Insight>
        <strong>APAC is critical</strong> at 65% attainment with only 3 weeks left — needs $2.8M in closed business which is not supported by current late-stage pipeline. EMEA requires 2 large Commit deals (~$1.05M each) to reach quota. LATAM is the only region tracking above plan.
      </Insight>
    </div>
  );
}

function Q4() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Identified <strong className="text-zinc-900 dark:text-zinc-100">7 accounts</strong> with elevated churn signals based on engagement, support activity, NPS trends, and contract proximity. Showing top 5 by ARR risk.
      </p>

      <TableWrapper>
        <thead>
          <tr className="bg-zinc-50 dark:bg-zinc-800/50">
            <Th>Account</Th>
            <Th>ARR</Th>
            <Th>Risk</Th>
            <Th>Key Signals</Th>
            <Th>Last Contact</Th>
          </tr>
        </thead>
        <tbody>
          {churnAccounts.map((a) => (
            <tr key={a.account} className="hover:bg-zinc-50 dark:hover:bg-zinc-800/30">
              <Td className="font-medium">{a.account}</Td>
              <Td className="tabular-nums">{a.arr}</Td>
              <Td>{a.risk}</Td>
              <Td className="text-zinc-600 dark:text-zinc-400 text-xs max-w-[200px]">{a.signals}</Td>
              <Td className="text-zinc-500 text-xs whitespace-nowrap">{a.contact}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrapper>

      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Recommended Actions</p>
        <div className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10 px-4 py-3 space-y-1">
          <p className="text-sm font-semibold text-red-800 dark:text-red-300">Cloudworks Inc — Immediate</p>
          <p className="text-xs text-red-700 dark:text-red-400">Schedule executive sponsor call within 48h. QBR was missed 23 days ago — NPS dropped 18 points since last quarter. Assign CSM to conduct a health check and prepare a success plan before December renewal window opens.</p>
        </div>
        <div className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10 px-4 py-3 space-y-1">
          <p className="text-sm font-semibold text-red-800 dark:text-red-300">Irongate Mfg — Urgent</p>
          <p className="text-xs text-red-700 dark:text-red-400">Exec sponsor departure is a high-risk trigger. Identify and map new champion within 1 week. Support ticket volume is up 40% — escalate to tier-2 support and arrange a technical review call to demonstrate responsiveness.</p>
        </div>
      </div>
    </div>
  );
}

function MockResponse({ questionId }: { questionId: string }) {
  if (questionId === "q1") return <Q1 />;
  if (questionId === "q2") return <Q2 />;
  if (questionId === "q3") return <Q3 />;
  if (questionId === "q4") return <Q4 />;
  return <div className="text-zinc-500 italic">Unknown question.</div>;
}

export const dataAnalystMode: ModeConfig = {
  id: "data-analyst",
  name: "Data Analyst",
  tagline: "Query live sales data with charts & tables",
  description:
    "Ask questions against the live sales database. I return structured tables, revenue charts, pipeline breakdowns, and trend analysis — all grounded in real numbers.",
  icon: "📊",
  badge: "Analytics",
  badgeColor: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300",
  questions: [
    { id: "q1", text: "Top 5 customers by paid revenue in 2025" },
    { id: "q2", text: "How is our pipeline split by stage and region?" },
    { id: "q3", text: "Which regions are underperforming vs quota?" },
    { id: "q4", text: "Show me churn risk customers" },
  ],
  MockResponse,
};
