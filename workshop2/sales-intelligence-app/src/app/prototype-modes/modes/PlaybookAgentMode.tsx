"use client";
import type { ModeConfig } from "../modeTypes";

function SourceCitation({ text }: { text: string }) {
  return (
    <div className="mb-4 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50 px-3 py-2 text-xs text-zinc-500">
      📄 Sourced from: {text}
    </div>
  );
}

function Step({ n, title, desc }: { n: number; title: string; desc: string }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-xs font-bold text-emerald-700 dark:text-emerald-300">
        {n}
      </span>
      <div className="text-sm leading-relaxed">
        <span className="font-semibold text-zinc-800 dark:text-zinc-100">{title}</span>
        {" — "}
        <span className="text-zinc-600 dark:text-zinc-400">{desc}</span>
      </div>
    </li>
  );
}

function Callout({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
      {children}
    </div>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mt-5 mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
      {children}
    </h3>
  );
}

function Q1() {
  return (
    <div className="space-y-3">
      <SourceCitation text='"Enterprise Deal Rescue Playbook v2.3" (Sales KB)' />
      <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
        EMEA enterprise deals stall for predictable reasons: multi-stakeholder approval chains, budget cycle misalignment, procurement and legal reviews that weren't scoped into the original timeline. The good news is that most stalled deals can be revived with a structured intervention — but speed matters. Every week of inactivity lets the status quo win.
      </p>
      <SectionHeading>Recovery steps</SectionHeading>
      <ol className="space-y-3">
        <Step n={1} title="Re-qualify executive sponsor" desc="Confirm your champion still has budget authority. If your sponsor is director-level or below, escalate to VP/C-level immediately." />
        <Step n={2} title="Run a silent review" desc="Email a 1-page summary to procurement/legal contacts you haven't spoken to. Identify hidden blockers before they surface in a live call." />
        <Step n={3} title="Reset the mutual action plan" desc="Co-create a revised close plan with concrete milestones and shared accountability. Get it signed off by both sides." />
        <Step n={4} title="Involve SE for a technical win" desc="If value hasn't been proven technically, run a focused 2-week POC on the customer's highest-priority use case." />
        <Step n={5} title="Executive alignment call" desc="Schedule a 30-min exec-to-exec alignment call to unblock political issues your champion can't resolve alone." />
        <Step n={6} title="Consider a commercial concession" desc="If the deal is >90 days stalled, offer a time-limited pricing incentive approved through the standard discount process." />
      </ol>
      <SectionHeading>🚩 Warning signs to escalate to management</SectionHeading>
      <ul className="space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
        <li className="flex gap-2"><span className="text-red-500">•</span> Champion goes dark for more than 10 business days with no explanation</li>
        <li className="flex gap-2"><span className="text-red-500">•</span> New procurement or legal stakeholder inserted without introduction — sign of active resistance</li>
        <li className="flex gap-2"><span className="text-red-500">•</span> Customer requests a contract redline but won't schedule a call to discuss it</li>
      </ul>
      <div className="mt-4 rounded-lg border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-900/20 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">
        ⏱ Most stalled EMEA deals can be re-energized in <strong>3–4 weeks</strong> with this approach.
      </div>
    </div>
  );
}

function Q2() {
  const rows = [
    { level: "Up to 10%", size: "Any", approver: "AE self-approve", sla: "Immediate" },
    { level: "11–20%", size: "Any", approver: "Sales Manager", sla: "4 business hours" },
    { level: "21–30%", size: "<$500K", approver: "VP Sales", sla: "1 business day" },
    { level: "21–30%", size: "≥$500K", approver: "VP Sales + Finance", sla: "2 business days" },
    { level: ">30%", size: "Any", approver: "CRO", sla: "3 business days" },
  ];
  return (
    <div className="space-y-4">
      <SourceCitation text='"Discount Authorization Policy v1.8" (Sales KB)' />
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-300 dark:border-zinc-700">
              <th className="px-2 py-1.5 text-left font-semibold text-zinc-700 dark:text-zinc-200">Discount Level</th>
              <th className="px-2 py-1.5 text-left font-semibold text-zinc-700 dark:text-zinc-200">Deal Size</th>
              <th className="px-2 py-1.5 text-left font-semibold text-zinc-700 dark:text-zinc-200">Approver</th>
              <th className="px-2 py-1.5 text-left font-semibold text-zinc-700 dark:text-zinc-200">SLA</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={`border-b border-zinc-200 dark:border-zinc-700 ${i % 2 === 1 ? "bg-zinc-50 dark:bg-zinc-800/30" : ""}`}>
                <td className="px-2 py-1.5 font-medium text-zinc-800 dark:text-zinc-100">{r.level}</td>
                <td className="px-2 py-1.5 text-zinc-600 dark:text-zinc-400">{r.size}</td>
                <td className="px-2 py-1.5 text-zinc-600 dark:text-zinc-400">{r.approver}</td>
                <td className="px-2 py-1.5 text-zinc-600 dark:text-zinc-400">{r.sla}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Callout>
        ⚠️ <strong>Discounts &gt;25% require a written business case.</strong> Attach to the CRM opportunity before submitting for approval.
      </Callout>
      <SectionHeading>Key notes</SectionHeading>
      <ul className="space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
        <li className="flex gap-2"><span className="text-emerald-500">+</span> Multi-year prepay deals earn an additional <strong>+5% discount headroom</strong> above the standard tiers.</li>
        <li className="flex gap-2"><span className="text-emerald-500">+</span> Partner-sourced opportunities receive an extra <strong>+3%</strong> discount allowance.</li>
        <li className="flex gap-2"><span className="text-zinc-400">→</span> Submit requests via <strong>Salesforce approval flow</strong>: Opportunity → Request Discount</li>
      </ul>
    </div>
  );
}

function Q3() {
  const agenda = [
    { item: "Business outcomes review", owner: "AE", time: "15 min" },
    { item: "Product adoption & usage dashboard", owner: "CSM", time: "10 min" },
    { item: "Upcoming roadmap alignment", owner: "SE", time: "10 min" },
    { item: "Mutual success plan for H2", owner: "AE + Customer", time: "15 min" },
  ];
  return (
    <div className="space-y-4">
      <SourceCitation text='"QBR Preparation Guide" + "Cloudworks Account History" (Sales KB + CRM)' />
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">Account snapshot</p>
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div><span className="block text-xs text-zinc-500">Account</span><span className="font-semibold text-zinc-800 dark:text-zinc-100">Cloudworks Inc</span></div>
          <div><span className="block text-xs text-zinc-500">ARR</span><span className="font-semibold text-zinc-800 dark:text-zinc-100">$2.12M</span></div>
          <div><span className="block text-xs text-zinc-500">Health</span><span className="font-semibold text-amber-600 dark:text-amber-400">🟡 At Risk</span></div>
          <div><span className="block text-xs text-zinc-500">Last QBR</span><span className="font-semibold text-zinc-800 dark:text-zinc-100">6 months ago</span></div>
        </div>
      </div>
      <SectionHeading>Recommended agenda</SectionHeading>
      <ol className="space-y-3">
        {agenda.map((a, i) => (
          <li key={i} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {i + 1}
            </span>
            <div className="text-sm leading-relaxed">
              <span className="font-semibold text-zinc-800 dark:text-zinc-100">{a.item}</span>
              <span className="ml-2 text-xs text-zinc-500">({a.owner} · {a.time})</span>
            </div>
          </li>
        ))}
      </ol>
      <SectionHeading>Account-specific talking points</SectionHeading>
      <ul className="space-y-2 text-sm text-zinc-700 dark:text-zinc-300">
        <li className="flex gap-2"><span className="text-amber-500">▲</span> Revenue down 4% YoY — come prepared with ROI evidence and outcome metrics.</li>
        <li className="flex gap-2"><span className="text-amber-500">▲</span> Exec sponsor changed in September — prioritize relationship-building with the new VP before diving into business review.</li>
        <li className="flex gap-2"><span className="text-red-500">⚠</span> 2 open P1 support tickets — have a resolution timeline and escalation owner ready before you walk in.</li>
        <li className="flex gap-2"><span className="text-red-500">⚠</span> Competitor (Synapse) evaluated in October — be prepared to address differentiation; bring a head-to-head comparison.</li>
        <li className="flex gap-2"><span className="text-emerald-500">✓</span> Contract renewal due in 90 days — QBR is the ideal moment to open the renewal conversation and begin scoping expansion.</li>
      </ul>
      <SectionHeading>Risks to manage</SectionHeading>
      <ul className="space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
        <li className="flex gap-2"><span className="text-red-500">•</span> New exec may not be familiar with the original business case — be ready to re-establish value from scratch.</li>
        <li className="flex gap-2"><span className="text-red-500">•</span> Unresolved support issues left unaddressed could derail the renewal conversation and create a churn signal.</li>
      </ul>
    </div>
  );
}

function Q4() {
  const tactics = [
    {
      name: "Proof of Value sprint",
      desc: "Run a focused 2-week technical evaluation against their #1 pain point. Deliver a results report they can share internally — make it easy to build internal consensus for switching.",
    },
    {
      name: "Executive sponsorship swap",
      desc: "Get your exec to call their exec and position this as a strategic partnership, not a vendor switch. Peer-to-peer conversations short-circuit procurement resistance.",
    },
    {
      name: "Migration offer",
      desc: "Offer a free migration package — data export, training, onboarding support — to eliminate the switching cost objection. Quantify the offer in dollar terms.",
    },
    {
      name: "Reference customer",
      desc: "Connect them with a customer who successfully displaced the same competitor. Nothing closes a deal faster than a credible peer reference.",
    },
  ];
  const objections = [
    { obj: '"We\'re locked in until renewal"', resp: "Let's start the technical evaluation now so you're decision-ready at renewal. Zero cost to you to run a parallel assessment." },
    { obj: '"Migration is too risky"', resp: "We provide end-to-end migration support with a dedicated engineer. We've completed 40+ migrations from this vendor with zero data loss." },
    { obj: '"You\'re more expensive"', resp: "Our TCO analysis shows 23% lower 3-year cost when you factor in implementation, support, and renewal discount. Let me share that model." },
  ];
  return (
    <div className="space-y-4">
      <SourceCitation text='"Competitive Displacement Playbook v3.1" + "Synapse Battle Card" (Sales KB)' />
      <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
        Competitive displacement opportunities arise when a prospect or existing customer expresses frustration with their current vendor — through support complaints, pricing dissatisfaction, or unmet product expectations. The goal is to surface that dissatisfaction early, build a compelling switch narrative, and remove every friction point in the migration process.
      </p>
      <SectionHeading>Discovery questions to ask</SectionHeading>
      <ol className="list-decimal pl-5 space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
        <li>What was the original reason you chose your current vendor, and is that still the most important factor today?</li>
        <li>Which capabilities are you using the most, and which ones have been disappointing?</li>
        <li>How would you rate your vendor's support responsiveness over the past 12 months?</li>
        <li>If you could change one thing about your current solution, what would it be?</li>
        <li>When does your current contract expire, and who owns the renewal decision?</li>
      </ol>
      <SectionHeading>Displacement tactics</SectionHeading>
      <ol className="space-y-3">
        {tactics.map((t, i) => (
          <li key={i} className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {i + 1}
            </span>
            <div className="text-sm leading-relaxed">
              <span className="font-semibold text-zinc-800 dark:text-zinc-100">{t.name}</span>
              {" — "}
              <span className="text-zinc-600 dark:text-zinc-400">{t.desc}</span>
            </div>
          </li>
        ))}
      </ol>
      <SectionHeading>Common objections + responses</SectionHeading>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-zinc-300 dark:border-zinc-700">
              <th className="px-2 py-1.5 text-left font-semibold text-zinc-700 dark:text-zinc-200">Objection</th>
              <th className="px-2 py-1.5 text-left font-semibold text-zinc-700 dark:text-zinc-200">Response</th>
            </tr>
          </thead>
          <tbody>
            {objections.map((r, i) => (
              <tr key={i} className={`border-b border-zinc-200 dark:border-zinc-700 ${i % 2 === 1 ? "bg-zinc-50 dark:bg-zinc-800/30" : ""}`}>
                <td className="px-2 py-2 align-top font-medium text-zinc-700 dark:text-zinc-300 w-2/5">{r.obj}</td>
                <td className="px-2 py-2 align-top text-zinc-600 dark:text-zinc-400">{r.resp}</td>
              </tr>
            ))}
          </tbody>
        </table>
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

export const playbookAgentMode: ModeConfig = {
  id: "playbook-agent",
  name: "Playbook Agent",
  tagline: "Step-by-step guidance from the sales knowledge base",
  description:
    "I surface the right playbook for any situation — competitive displacement, deal rescue, QBR prep — drawing on proven tactics from the knowledge base and citing every source.",
  icon: "📋",
  badge: "Playbooks",
  badgeColor: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300",
  questions: [
    { id: "q1", text: "How should I handle a stalled EMEA enterprise deal?" },
    { id: "q2", text: "What's the standard discount approval process?" },
    { id: "q3", text: "How do I prepare for a QBR with Cloudworks?" },
    { id: "q4", text: "Best practices for competitive displacement?" },
  ],
  MockResponse,
};
