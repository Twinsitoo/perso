"use client";

import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { agentProfile } from "@/lib/agent/agents";
import type { AgentKey } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

type CostLine = { usd: number; calls: number };
type MonthCosts = { month: string; days: Record<string, Partial<Record<AgentKey, CostLine>>> };

const AGENT_ORDER: AgentKey[] = ["coordonnees", "prospection", "emails", "chef"];
const usd = (n: number) => `${n < 10 ? n.toFixed(2) : n.toFixed(0)} $`.replace(".", ",");
const parisDay = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());

/** Ce que l'IA a coûté ce mois-ci, par agent, d'après la facturation réelle de chaque appel. */
export function CostCard({ code }: { code: string }) {
  const [data, setData] = useState<MonthCosts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/couts", { headers: { "x-agent-code": code }, cache: "no-store" });
        const json = await res.json();
        if (!alive) return;
        if (!res.ok) setError(json.error ?? "Coûts indisponibles.");
        else {
          setData(json as MonthCosts);
          setError(null);
        }
      } catch {
        if (alive) setError("Coûts indisponibles.");
      }
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [code]);

  const today = parisDay();
  const byAgent = new Map<AgentKey, CostLine>();
  let month = 0;
  let day = 0;
  for (const [d, lines] of Object.entries(data?.days ?? {})) {
    for (const [k, l] of Object.entries(lines) as [AgentKey, CostLine][]) {
      const cur = byAgent.get(k) ?? { usd: 0, calls: 0 };
      byAgent.set(k, { usd: cur.usd + l.usd, calls: cur.calls + l.calls });
      month += l.usd;
      if (d === today) day += l.usd;
    }
  }
  const [y, m, dd] = today.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const projection = dd > 0 ? (month / dd) * daysInMonth : 0;
  const max = Math.max(...[...byAgent.values()].map((l) => l.usd), 0.0001);

  return (
    <section className="overflow-hidden rounded-3xl border bg-card shadow-soft">
      <div className="flex items-center gap-3 border-b px-5 py-4">
        <span className="grid size-9 place-items-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
          <Wallet className="size-4" />
        </span>
        <div>
          <h2 className="text-[15px] font-bold">Coût de l&apos;IA</h2>
          <p className="text-xs text-muted-foreground">Ce que Claude a facturé ce mois-ci</p>
        </div>
      </div>

      {error ? (
        <p className="px-5 py-6 text-[13px] text-muted-foreground">{error}</p>
      ) : (
        <div className="space-y-4 p-5">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Ce mois" value={usd(month)} strong />
            <Stat label="Aujourd'hui" value={usd(day)} />
            <Stat label="Fin de mois ≈" value={usd(projection)} />
          </div>

          <ul className="space-y-2.5">
            {AGENT_ORDER.map((k) => {
              const a = agentProfile(k);
              const l = byAgent.get(k) ?? { usd: 0, calls: 0 };
              const Icon = a.icon;
              return (
                <li key={k} className="space-y-1">
                  <div className="flex items-center gap-2 text-[13px]">
                    <span className={cn("grid size-6 place-items-center rounded-lg", a.color.soft)}>
                      <Icon className={cn("size-3.5", a.color.text)} />
                    </span>
                    <span className="font-semibold">{a.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {l.calls} appel{l.calls > 1 ? "s" : ""}
                      {l.calls ? ` · ${usd(l.usd / l.calls)} l'appel` : ""}
                    </span>
                    <span className="ml-auto font-semibold tabular-nums">{usd(l.usd)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(l.usd / max) * 100}%`, background: a.color.hex }} />
                  </div>
                </li>
              );
            })}
          </ul>

          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Calculé à chaque appel à partir des tokens et recherches web facturés (en dollars). Le relevé officiel est sur console.anthropic.com → Usage.
          </p>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-2xl bg-muted/50 px-3 py-2.5">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className={cn("tabular-nums", strong ? "text-xl font-extrabold" : "text-base font-bold")}>{value}</p>
    </div>
  );
}
