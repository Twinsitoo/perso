"use client";

import { Euro, Handshake, Percent, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { WithData } from "@/components/layout/app-shell";
import { RevenueChart } from "@/components/dashboard/charts";
import { EmptyDashboard, HeroCard, MetricCard, PipelineCard, RecentCard, TeamStrip, TodayCard } from "@/components/dashboard/widgets";
import { callQueue, missingContacts } from "@/lib/agent/queues";
import { addDaysYMD, formatEUR, monthLabel, toYMD } from "@/lib/format";
import { computeStats } from "@/lib/stats";
import { AGENT_SOURCE, agentSettings } from "@/lib/store";

export function DashboardView() {
  return (
    <WithData>
      {(data) => {
        const { prospects, settings } = data;
        const stats = computeStats(prospects, settings);
        const month = monthLabel(stats.today.slice(0, 7), true);
        const empty = prospects.length === 0;
        const agent = agentSettings(settings);
        const firstName = (agent.sender_name || "Rony").trim().split(/\s+/)[0];
        const calls = callQueue(data).length;
        const drafts = data.drafts.filter((d) => d.status === "draft").length;
        const weekAgo = addDaysYMD(stats.today, -7);
        const plan = data.plan?.date === stats.today ? data.plan : null;

        const team = {
          chef: plan
            ? { value: `${plan.tasks.filter((t) => t.status === "done").length}/${plan.tasks.length}`, label: "tâches faites" }
            : { value: "—", label: "pas de plan" },
          prospection: { value: prospects.filter((p) => p.source === AGENT_SOURCE && toYMD(p.created_at) >= weekAgo).length, label: "trouvés · 7 j" },
          coordonnees: { value: missingContacts(data).length, label: "à compléter" },
          emails: { value: drafts, label: "à valider" },
          agenda: { value: stats.upcoming.length + stats.followUps.length, label: "relances" },
        };

        return (
          <div className="space-y-6">
            <HeroCard name={firstName} stats={stats} goal={settings.monthly_goal_revenue} calls={calls} drafts={drafts} />

            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                icon={Euro}
                tone="orange"
                label={`CA signé · ${month}`}
                value={formatEUR(stats.revenueThisMonth)}
                goal={{ current: stats.revenueThisMonth, target: settings.monthly_goal_revenue, format: formatEUR }}
              />
              <MetricCard
                icon={Handshake}
                tone="violet"
                delay={60}
                label={`Signatures · ${month}`}
                value={stats.dealsThisMonth}
                goal={{ current: stats.dealsThisMonth, target: settings.monthly_goal_deals, format: (n) => String(n) }}
              />
              <MetricCard
                icon={Wallet}
                tone="sky"
                delay={120}
                label="CA potentiel"
                value={formatEUR(stats.pipelineValue)}
                sub={`${stats.active} opportunité${stats.active > 1 ? "s" : ""} en cours · ${stats.total} prospects au total`}
              />
              <MetricCard
                icon={Percent}
                tone="emerald"
                delay={180}
                label="Taux de conversion"
                value={stats.conversionRate === null ? "—" : `${Math.round(stats.conversionRate * 100)} %`}
                sub={
                  stats.conversionRate === null
                    ? "Calculé dès le premier deal signé ou perdu"
                    : `${stats.wonCount} signé${stats.wonCount > 1 ? "s" : ""} sur ${stats.wonCount + stats.lostCount} clos`
                }
              />
            </section>

            <TeamStrip values={team} />

            {empty ? (
              <EmptyDashboard />
            ) : (
              <>
                <section className="grid gap-6 lg:grid-cols-3">
                  <div className="lg:col-span-2">
                    <PipelineCard stats={stats} />
                  </div>
                  <TodayCard stats={stats} />
                </section>

                <section className="grid gap-6 lg:grid-cols-3">
                  <Card className="lg:col-span-2">
                    <CardHeader className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <CardTitle>CA signé · 12 derniers mois</CardTitle>
                        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          <span className="font-semibold text-foreground">{formatEUR(stats.revenue12m)}</span> · {stats.deals12m} signature
                          {stats.deals12m > 1 ? "s" : ""}
                          {stats.avgDeal !== null && <> · panier moyen {formatEUR(stats.avgDeal)}</>}
                        </p>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <RevenueChart data={stats.months} />
                    </CardContent>
                  </Card>
                  <RecentCard stats={stats} />
                </section>
              </>
            )}
          </div>
        );
      }}
    </WithData>
  );
}
