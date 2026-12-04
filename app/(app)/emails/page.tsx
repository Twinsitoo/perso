import type { Metadata } from "next";
import { EmailsPageView } from "@/components/views/simple-views";

export const metadata: Metadata = { title: "Emails" };

export default function EmailsPage() {
  return <EmailsPageView />;
}
