import type { Metadata } from "next";
import DecisionWorkspace from "@/components/DecisionWorkspace";

export const metadata: Metadata = { title: "Decision Workspace · Sales Intelligence" };

export default function DecisionPage() {
  return <DecisionWorkspace />;
}
