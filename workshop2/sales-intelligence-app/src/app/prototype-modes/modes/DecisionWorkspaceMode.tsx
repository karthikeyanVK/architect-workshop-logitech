"use client";
import type { ModeConfig } from "../modeTypes";

function Q1Response() {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50 p-3 text-sm mb-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-zinc-700 dark:text-zinc-300">
          <span className="font-semibold">Ivybridge Cloudworks</span>
          <span>ARR <strong>$1.4M</strong></span>
          <span className="text-red-600 dark:text-red-400 font-medium">⚠ At risk — competitor eval in progress</span>
          <span>Renewal due in <strong>42 days</strong></span>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Discount Decision Analysis</h3>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className="border-b border-zinc-200 dark:border-zinc-700 px-3 py-2 text-left font-semibold text-emerald-700 dark:text-emerald-400 w-1/2">✅ Reasons to approve</th>
              <th className="border-b border-zinc-200 dark:border-zinc-700 px-3 py-2 text-left font-semibold text-red-600 dark:text-red-400 w-1/2">❌ Reasons to decline</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["$1.4M ARR preserved", "Sets precedent for future discounts"],
              ["Strategic EMEA reference customer", "30% exceeds standard approval threshold (needs CRO)"],
              ["Blocks competitor expansion into account", "Margin impact: ~$140K/yr"],
              ["3-year commit opportunity available", "Customer hasn't cited price as primary concern"],
            ].map(([pro, con], i) => (
              <tr key={i} className="border-b border-zinc-100 dark:border-zinc-800">
                <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{pro}</td>
                <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{con}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3">
        <span className="text-sm text-zinc-600 dark:text-zinc-400 font-medium">Decision Score</span>
        <span className="inline-flex items-center rounded-full bg-violet-100 dark:bg-violet-900/40 px-3 py-1 text-sm font-semibold text-violet-700 dark:text-violet-300">
          Approve with conditions: 72 / 100
        </span>
      </div>

      <div className="rounded-xl border border-violet-200 dark:border-violet-800/50 bg-violet-50 dark:bg-violet-900/20 p-4 text-sm">
        <p className="font-semibold text-violet-800 dark:text-violet-200 mb-1">Recommendation</p>
        <p className="text-zinc-700 dark:text-zinc-300">
          <strong>Approve at 25% (not 30%)</strong> contingent on 3-year commit. The 25% threshold keeps this within VP Sales approval authority and reduces margin erosion by $70K/yr compared to 30%. Bundle with a Customer Success Plan commitment. If the customer truly needs 30%, escalate to CRO with the 3-year prepay angle.
        </p>
      </div>

      <div className="rounded-xl border border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-900/10 p-3 text-sm text-zinc-700 dark:text-zinc-300">
        <span className="font-semibold text-red-700 dark:text-red-400">Risk if declined: </span>
        75% churn probability based on similar at-risk accounts. Expected value of declining: <strong>−$980K over 3 years</strong>.
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Next Steps</p>
        <ol className="space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300 list-decimal list-inside">
          <li>AE to schedule exec alignment call with Ivybridge CFO this week to understand true decision criteria.</li>
          <li>Submit 25% discount approval to VP Sales with 3-year commit term sheet attached.</li>
          <li>CSM to draft Success Plan outline — share with champion before renewal meeting to shift conversation from price to value.</li>
        </ol>
      </div>
    </div>
  );
}

function Q2Response() {
  const deals = [
    { rank: 1, account: "Meridian Systems", arr: "$780K", stage: "Negotiation", prob: "85%", hours: "12h", priority: "🔴 High" },
    { rank: 2, account: "Cloudworks Inc", arr: "$2.12M", stage: "PoV", prob: "60%", hours: "24h", priority: "🔴 High" },
    { rank: 3, account: "Vantage Analytics", arr: "$420K", stage: "Commit", prob: "95%", hours: "4h", priority: "🟡 Medium" },
    { rank: 4, account: "Orion Pharma", arr: "$340K", stage: "Solution Design", prob: "40%", hours: "16h", priority: "🟡 Medium" },
    { rank: 5, account: "Brightstone Ltd", arr: "$190K", stage: "Qualification", prob: "20%", hours: "8h", priority: "🟢 Low" },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50 p-3 text-sm mb-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-zinc-700 dark:text-zinc-300">
          <span>Q4 ends <strong>Dec 31</strong></span>
          <span><strong>18</strong> working days remain</span>
          <span><strong>6</strong> SE resources available (<strong>48 total SE hours</strong>)</span>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Prioritized Deal Table</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-700">
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">#</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Account</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">ARR</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Stage</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Close %</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">SE Hours</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Priority</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => (
                <tr key={d.rank} className="border-b border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2 text-zinc-500 dark:text-zinc-400">{d.rank}</td>
                  <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-200">{d.account}</td>
                  <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{d.arr}</td>
                  <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{d.stage}</td>
                  <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{d.prob}</td>
                  <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{d.hours}</td>
                  <td className="px-3 py-2">{d.priority}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-violet-200 dark:border-violet-800/50 bg-violet-50 dark:bg-violet-900/20 p-4 text-sm">
        <p className="font-semibold text-violet-800 dark:text-violet-200 mb-1">Allocation Recommendation</p>
        <p className="text-zinc-700 dark:text-zinc-300">
          Focus SE capacity on <strong>Meridian + Cloudworks</strong> = 36 of 48 available SE hours. Assign remaining 12h to <strong>Vantage Analytics</strong> to protect a near-certain close. These three deals represent <strong>$3.32M</strong> in potential Q4 revenue.
        </p>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Deals to Deprioritize This Quarter</p>
        <ul className="space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
          <li className="flex gap-2"><span className="text-zinc-400">1.</span><span><strong>Orion Pharma ($340K)</strong> — Qualification signals weak executive sponsorship. 40% probability at Solution Design is below benchmark. Recommend slipping to Q1 target date.</span></li>
          <li className="flex gap-2"><span className="text-zinc-400">2.</span><span><strong>Brightstone Ltd ($190K)</strong> — Early stage with 20% probability; 8 SE hours would have higher ROI in Q1. Park with nurture sequence.</span></li>
          <li className="flex gap-2"><span className="text-zinc-400">3.</span><span><strong>Any inbound below $150K</strong> — Route to partner channel for Q4; direct SE coverage not justified at current pipeline density.</span></li>
        </ul>
      </div>
    </div>
  );
}

function Q3Response() {
  const criteria = [
    { label: "Market size (TAM $4.2B)", weight: "25%", score: 4, weighted: "1.00" },
    { label: "Competitive landscape", weight: "20%", score: 2, weighted: "0.40" },
    { label: "Partner ecosystem readiness", weight: "20%", score: 3, weighted: "0.60" },
    { label: "Internal capacity (headcount)", weight: "15%", score: 2, weighted: "0.30" },
    { label: "Regulatory complexity", weight: "10%", score: 2, weighted: "0.20" },
    { label: "Existing customer demand", weight: "10%", score: 4, weighted: "0.40" },
  ];

  const risks = [
    {
      risk: "Competitive intensity (Synapse + 3 local players)",
      likelihood: "🔴 High",
      impact: "🔴 High",
      mitigation: "Lead with differentiated integrations; identify 2 lighthouse accounts to anchor credibility early.",
    },
    {
      risk: "Headcount ramp slower than expected",
      likelihood: "🟡 Medium",
      impact: "🔴 High",
      mitigation: "Open APAC AE requisitions by Q1 2027; consider interim coverage via EMEA team for strategic deals.",
    },
    {
      risk: "Regulatory/data residency compliance (AU, SG, JP)",
      likelihood: "🟡 Medium",
      impact: "🟡 Medium",
      mitigation: "Engage legal counsel now; partner with a local MSP who already holds data residency certifications.",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50 p-3 text-sm mb-4">
        <p className="font-semibold text-zinc-700 dark:text-zinc-300">APAC Market Entry — Go/No-Go Analysis</p>
        <p className="text-zinc-500 dark:text-zinc-400 mt-0.5">Weighted scorecard across 6 criteria. Threshold for immediate entry: 3.5 / 5.0</p>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Criteria Scorecard</h3>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-700">
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Criteria</th>
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Weight</th>
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Score (1–5)</th>
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Weighted</th>
            </tr>
          </thead>
          <tbody>
            {criteria.map((c, i) => (
              <tr key={i} className="border-b border-zinc-100 dark:border-zinc-800">
                <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{c.label}</td>
                <td className="px-3 py-2 text-zinc-500 dark:text-zinc-400">{c.weight}</td>
                <td className="px-3 py-2">
                  <span className="flex gap-0.5">
                    {Array.from({ length: 5 }).map((_, j) => (
                      <span key={j} className={`inline-block h-2 w-2 rounded-full ${j < c.score ? "bg-violet-500" : "bg-zinc-200 dark:bg-zinc-700"}`} />
                    ))}
                  </span>
                </td>
                <td className="px-3 py-2 font-medium text-zinc-700 dark:text-zinc-300">{c.weighted}</td>
              </tr>
            ))}
            <tr className="bg-zinc-50 dark:bg-zinc-800/50">
              <td colSpan={3} className="px-3 py-2 font-semibold text-zinc-700 dark:text-zinc-300">Total weighted score</td>
              <td className="px-3 py-2">
                <span className="inline-flex items-center rounded-full bg-violet-100 dark:bg-violet-900/40 px-3 py-1 text-sm font-semibold text-violet-700 dark:text-violet-300">
                  2.90 / 5.00
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-violet-200 dark:border-violet-800/50 bg-violet-50 dark:bg-violet-900/20 p-4 text-sm">
        <p className="font-semibold text-violet-800 dark:text-violet-200 mb-1">Recommendation: Conditional Go</p>
        <p className="text-zinc-700 dark:text-zinc-300">
          Enter APAC in <strong>H2 2027, not H1</strong>. Score of 2.90 is below the 3.5 threshold for immediate entry. Key blockers: competitive intensity (Synapse + local players) and headcount gaps. Recommended: hire <strong>2 APAC AEs by Q2 2027</strong> and <strong>sign 2 anchor partners</strong> before committing to full launch.
        </p>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Risk Register</h3>
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-700">
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Risk</th>
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Likelihood</th>
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Impact</th>
              <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Mitigation</th>
            </tr>
          </thead>
          <tbody>
            {risks.map((r, i) => (
              <tr key={i} className="border-b border-zinc-100 dark:border-zinc-800">
                <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{r.risk}</td>
                <td className="px-3 py-2">{r.likelihood}</td>
                <td className="px-3 py-2">{r.impact}</td>
                <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">{r.mitigation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Trigger Conditions for "Full Go"</p>
        <ul className="space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
          <li className="flex items-start gap-2"><span className="text-violet-500 mt-0.5">◆</span><span>2 anchor partners signed with active pipeline commitments</span></li>
          <li className="flex items-start gap-2"><span className="text-violet-500 mt-0.5">◆</span><span>APAC headcount at minimum 4 AEs (2 AU, 1 SG, 1 JP)</span></li>
          <li className="flex items-start gap-2"><span className="text-violet-500 mt-0.5">◆</span><span>3 existing global customers willing to serve as APAC references</span></li>
        </ul>
      </div>
    </div>
  );
}

function Q4Response() {
  const deals = [
    { account: "Cloudworks Inc", arr: "$2.12M", risk: "🔴 High", signal: "PoV not started, champion on vacation", days: 18, action: "Escalate to exec sponsor immediately" },
    { account: "Meridian Systems", arr: "$780K", risk: "🟡 Medium", signal: "Legal review stalled at procurement", days: 18, action: "Assign legal liaison from your team" },
    { account: "Irongate Mfg", arr: "$560K", risk: "🔴 High", signal: "No response in 14 days", days: 18, action: "Re-qualify — consider moving to Q1" },
    { account: "Vantage Analytics", arr: "$420K", risk: "🟢 Low", signal: "Paperwork in progress", days: 18, action: "Standard follow-up cadence" },
    { account: "BlueRidge Capital", arr: "$240K", risk: "🟡 Medium", signal: "New procurement policy introduced", days: 18, action: "Educate on streamlined PO process" },
  ];

  const pipeline = [
    { label: "Likely to close", value: 6.4, max: 14, color: "bg-emerald-500" },
    { label: "At risk", value: 4.1, max: 14, color: "bg-amber-400" },
    { label: "Unlikely", value: 2.8, max: 14, color: "bg-red-400" },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50 p-3 text-sm mb-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-zinc-700 dark:text-zinc-300">
          <span><strong>8 of 23</strong> Q4 deals show slip signals</span>
          <span className="text-red-600 dark:text-red-400 font-medium">Expected revenue at risk: <strong>$4.1M</strong></span>
          <span>18 days to quarter end</span>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">At-Risk Deal Matrix</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-700">
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Account</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">ARR</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Risk</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Primary Signal</th>
                <th className="px-3 py-2 text-left font-semibold text-zinc-600 dark:text-zinc-400">Recommended Action</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d, i) => (
                <tr key={i} className="border-b border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-200">{d.account}</td>
                  <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{d.arr}</td>
                  <td className="px-3 py-2">{d.risk}</td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">{d.signal}</td>
                  <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300">{d.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-2">Q4 Pipeline Health</h3>
        <div className="space-y-2">
          {pipeline.map((p) => (
            <div key={p.label} className="flex items-center gap-3 text-sm">
              <span className="w-32 shrink-0 text-zinc-600 dark:text-zinc-400">{p.label}</span>
              <div className="flex-1 h-4 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${p.color}`}
                  style={{ width: `${(p.value / p.max) * 100}%` }}
                />
              </div>
              <span className="w-14 text-right font-medium text-zinc-700 dark:text-zinc-300">${p.value}M</span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Total Q4 pipeline: $13.3M. Forecast: $8.6M (64% attainment at current trajectory).</p>
      </div>

      <div className="rounded-xl border border-violet-200 dark:border-violet-800/50 bg-violet-50 dark:bg-violet-900/20 p-4 text-sm">
        <p className="font-semibold text-violet-800 dark:text-violet-200 mb-2">Recommended Management Actions</p>
        <ol className="space-y-2 text-zinc-700 dark:text-zinc-300 list-decimal list-inside">
          <li><strong>Immediate deal review for Cloudworks Inc and Irongate Mfg</strong> — both are 🔴 High risk with combined ARR of $2.68M. CRO-level escalation call this week to decide: accelerate or formally move to Q1 forecast.</li>
          <li><strong>Pipeline commit hygiene sweep</strong> — have all AEs update stage, next step, and close date in CRM by EOD Friday. Remove any deal with no activity in 21+ days from Q4 commit; move to best-case.</li>
        </ol>
      </div>
    </div>
  );
}

function MockResponse({ questionId }: { questionId: string }) {
  if (questionId === "q1") return <Q1Response />;
  if (questionId === "q2") return <Q2Response />;
  if (questionId === "q3") return <Q3Response />;
  if (questionId === "q4") return <Q4Response />;
  return <div className="text-zinc-500 italic">No mock response for this question.</div>;
}

export const decisionWorkspaceMode: ModeConfig = {
  id: "decision-workspace",
  name: "Decision Workspace",
  tagline: "Structured trade-off analysis and recommendations",
  description:
    "I help you think through complex decisions — discount approvals, resource allocation, expansion go/no-go — by laying out trade-offs, scoring options, and producing an actionable recommendation.",
  icon: "⚖️",
  badge: "Decisions",
  badgeColor: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300",
  questions: [
    { id: "q1", text: "Should we offer 30% discount to retain Ivybridge Cloudworks?" },
    { id: "q2", text: "Prioritize Q4 pipeline deals for resource allocation" },
    { id: "q3", text: "Build a go/no-go recommendation for APAC expansion" },
    { id: "q4", text: "What deals are at risk of slipping this quarter?" },
  ],
  MockResponse,
};
