import type { Metadata } from "next";
import { AgentsPageView } from "@/components/views/simple-views";

export const metadata: Metadata = { title: "Agents" };

export default function AgentsPage() {
  return <AgentsPageView />;
}
