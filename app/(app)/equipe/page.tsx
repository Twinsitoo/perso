import type { Metadata } from "next";
import { TeamPageView } from "@/components/views/simple-views";

export const metadata: Metadata = { title: "Équipe" };

export default function EquipePage() {
  return <TeamPageView />;
}
