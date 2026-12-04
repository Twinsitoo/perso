"use client";

import { useEffect } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { todayYMD } from "@/lib/format";
import { useAppData, type AppData } from "@/lib/store";
import { AUTO_AGENTS, startAutopilot, useAutopilot } from "@/lib/agent/autopilot";
import { startSync } from "@/lib/sync";
import { callQueue } from "@/lib/agent/queues";
import { MobileNav } from "./mobile-nav";
import { Sidebar, type NavCounts } from "./sidebar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const data = useAppData();
  const loaded = data !== null;
  // Pilote automatique : les agents démarrent seuls à l'ouverture de l'app
  useEffect(() => {
    if (!loaded) return;
    void startSync().then(() => startAutopilot());
  }, [loaded]);
  const auto = useAutopilot();
  const counts: NavCounts = { overdue: 0, drafts: 0, calls: 0, working: AUTO_AGENTS.filter((k) => auto.workers[k].status === "working").length };
  if (data) {
    const today = todayYMD();
    const open = new Set(data.settings.stages.filter((s) => s.type === "open").map((s) => s.key));
    counts.overdue = data.prospects.filter((p) => open.has(p.stage) && p.next_follow_up && p.next_follow_up < today).length;
    counts.drafts = data.drafts.filter((d) => d.status === "draft").length;
    counts.calls = callQueue(data).length;
  }
  return (
    <div className="flex min-h-screen">
      <Sidebar counts={counts} />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-72 bg-[radial-gradient(60%_100%_at_70%_0%,oklch(0.93_0.07_65/55%),transparent)] dark:bg-[radial-gradient(60%_100%_at_70%_0%,oklch(0.4_0.1_50/25%),transparent)]" />
        <MobileNav counts={counts} />
        <main className="relative mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 md:px-10 md:py-9">{children}</main>
      </div>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Chargement">
      <Skeleton className="h-8 w-56" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-2xl" />
    </div>
  );
}

/** Rend `children(data)` une fois les données chargées depuis le navigateur. */
export function WithData({ children }: { children: (data: AppData) => React.ReactNode }) {
  const data = useAppData();
  if (!data) return <PageSkeleton />;
  return <>{children(data)}</>;
}
