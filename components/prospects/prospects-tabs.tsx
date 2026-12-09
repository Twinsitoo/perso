"use client";

import { useState } from "react";
import { List, Phone } from "lucide-react";
import { CallList } from "@/components/agent/call-list";
import { callQueue } from "@/lib/agent/queues";
import type { AppData } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ProspectsTable } from "./prospects-table";
import { TestNowPanel } from "./test-now-panel";

type Tab = "appeler" | "tous";

/** Page Prospects : un seul bloc à la fois (appels du jour OU fichier complet) pour rester rapide. */
export function ProspectsTabs({ data }: { data: AppData }) {
  const toCall = callQueue(data).length;
  const [tab, setTab] = useState<Tab>(() =>
    toCall > 0 || (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("appel")) ? "appeler" : "tous",
  );
  const tabs: { key: Tab; label: string; count: number; icon: typeof Phone }[] = [
    { key: "appeler", label: "À appeler aujourd'hui", count: toCall, icon: Phone },
    { key: "tous", label: "Tous les prospects", count: data.prospects.length, icon: List },
  ];

  return (
    <div className="space-y-4">
      <div role="tablist" className="inline-flex rounded-lg border bg-card p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors",
              tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="size-4" />
            {t.label}
            <span className={cn("rounded px-1.5 text-[11px] tabular-nums", tab === t.key ? "bg-white/20" : "bg-muted")}>{t.count}</span>
          </button>
        ))}
      </div>

      {tab === "appeler" && <TestNowPanel data={data} />}
      {/* toujours monté : il porte le mode appel plein écran (?appel=1) */}
      <CallList data={data} listHidden={tab !== "appeler"} />
      {tab === "appeler" && toCall === 0 && (
        <p className="rounded-lg border border-dashed px-5 py-10 text-center text-sm text-muted-foreground">Personne à appeler pour l&apos;instant : regarde « Tous les prospects ».</p>
      )}
      {tab === "tous" && <ProspectsTable prospects={data.prospects} settings={data.settings} />}
    </div>
  );
}
