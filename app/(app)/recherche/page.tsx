import type { Metadata } from "next";
import { AgentPageView } from "@/components/views/simple-views";

export const metadata: Metadata = { title: "Agent de prospection" };

export default function RecherchePage() {
  return <AgentPageView />;
}
