"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import {
  ArrowUpRight,
  CalendarCheck,
  Check,
  Circle,
  Crown,
  Loader2,
  Mail,
  Phone,
  Play,
  RotateCcw,
  Search,
  TriangleAlert,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { callQueue, emailQueue, missingContacts } from "@/lib/agent/queues";
import { makePlan, runPlan } from "@/lib/agent/team";
import type { AgentKey, TeamTask } from "@/lib/agent/types";
import { addDaysYMD, formatDate, todayYMD } from "@/lib/format";
import { agentSettings, updateTask, type AppData } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useAgentStatus } from "./use-agent-status";

const AGENTS: Record<AgentKey, { name: string; icon: React.ElementType; href: string }> = {
  chef: { name: "Chef d'équipe", icon: Crown, href: "/equipe" },
  prospection: { name: "Agent Prospection", icon: Search, href: "/recherche" },
  emails: { name: "Agent Emails", icon: Mail, href: "/emails" },
  appels: { name: "Toi · Appels", icon: Phone, href: "/prospects" },
  agenda: { name: "Agent Agenda", icon: CalendarCheck, href: "/agenda" },
};

const MANUAL_LINKS: Partial<Record<TeamTask["action"], { href: string; label: string }>> = {
  appeler: { href: "/prospects", label: "Ouvrir la liste d'appels" },
  valider_emails: { href: "/emails", label: "Relire les brouillons" },
  relancer: { href: "/agenda", label: "Voir les relances" },
};

export function TeamView({ data }: { data: AppData }) {
  const status = useAgentStatus();
  const agent = agentSettings(data.settings);
  const [busy, setBusy] = useState<"plan" | "run" | null>(null);

  const today = todayYMD();
  const plan = data.plan;
  const planIsToday = plan?.date === today;
  const toCall = callQueue(data).length;
  const toEmail = emailQueue(data).length;
  const missing = missingContacts(data).length;
  const draftsWaiting = data.drafts.filter((d) => d.status === "draft").length;
  const weekEnd = addDaysYMD(today, 7);
  const followUps = data.prospects.filter((p) => p.next_follow_up && p.next_follow_up >= today && p.next_follow_up <= weekEnd).length;
  const zoneMissing = !agent.departement && !agent.postal_code;

  async function launch() {
    setBusy("plan");
    try {
      await makePlan();
      setBusy("run");
      await runPlan();
      toast.success("Journée lancée : les agents ont terminé leurs tâches");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Le chef d'équipe n'a pas pu établir le plan.");
    } finally {
      setBusy(null);
    }
  }

  async function resume() {
    setBusy("run");
    try {
      await runPlan();
    } finally {
      setBusy(null);
    }
  }

  const pendingAuto = planIsToday && plan!.tasks.some((t) => t.auto && t.status !== "done");

  const cards: { key: AgentKey; stat: string; sub: string }[] = [
    { key: "prospection", stat: `${toCall + toEmail + missing}`, sub: `prospects à contacter · ${missing} sans coordonnées` },
    { key: "emails", stat: `${draftsWaiting}`, sub: `brouillon${draftsWaiting > 1 ? "s" : ""} à valider · ${toEmail} à rédiger` },
    { key: "appels", stat: `${toCall}`, sub: `appel${toCall > 1 ? "s" : ""} à passer aujourd'hui` },
    { key: "agenda", stat: `${followUps}`, sub: `relance${followUps > 1 ? "s" : ""} dans les 7 jours` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Équipe"
        description="Le chef d'équipe analyse ton pipeline, répartit le travail entre les agents et te laisse ce qui demande un humain : appeler et valider."
        actions={
          <>
            {pendingAuto && !busy && (
              <Button variant="outline" onClick={resume}>
                <RotateCcw />
                Reprendre
              </Button>
            )}
            <Button disabled={busy !== null || !status?.ai || zoneMissing} onClick={launch}>
              {busy ? <Loader2 className="animate-spin" /> : <Play />}
              {busy === "plan" ? "Le chef prépare le plan…" : busy === "run" ? "Les agents travaillent…" : planIsToday ? "Refaire le plan du jour" : "Lancer ma journée"}
            </Button>
          </>
        }
      />

      {(status && !status.ai) || zoneMissing ? (
        <div className="flex items-start gap-2 rounded-lg border border-dashed px-4 py-3 text-[13px] text-muted-foreground">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p>
            {zoneMissing && (
              <>
                Renseigne ta zone de prospection et tes secteurs dans{" "}
                <Link href="/parametres#agent" className="text-foreground underline">
                  Paramètres → Agent de prospection
                </Link>
                .{" "}
              </>
            )}
            {status && !status.ai && <>L&apos;IA n&apos;est pas configurée (variable ANTHROPIC_API_KEY, voir le README).</>}
          </p>
        </div>
      ) : null}

      {/* Les agents */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ key, stat, sub }) => {
          const a = AGENTS[key];
          return (
            <Link key={key} href={a.href} className="group flex flex-col rounded-lg border bg-card p-5 transition-colors hover:border-foreground/25">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <a.icon className="size-3.5" />
                  {a.name}
                </span>
                <ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
              </div>
              <p className="mt-3 text-[28px] leading-none font-semibold tabular-nums">{stat}</p>
              <p className="mt-2 text-[11px] text-muted-foreground">{sub}</p>
            </Link>
          );
        })}
      </section>

      {/* Plan du chef */}
      <section className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
            <Crown className="size-4 text-primary" />
            Plan du chef d&apos;équipe
          </h2>
          {plan && (
            <span className="text-xs text-muted-foreground">
              {planIsToday ? "Aujourd'hui" : `Dernier plan : ${formatDate(plan.date)}`}
            </span>
          )}
        </div>

        {!plan ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-medium">Pas encore de plan</p>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
              Clique sur « Lancer ma journée » : le chef fait le point sur ton pipeline et tes objectifs, puis les agents prospectent,
              cherchent les coordonnées, préparent les emails et mettent l&apos;agenda à jour.
            </p>
          </div>
        ) : (
          <>
            <p className={cn("px-5 py-4 text-[13px] leading-relaxed", !planIsToday && "text-muted-foreground")}>{plan.briefing}</p>
            <ol className="border-t">
              {plan.tasks.map((t, i) => (
                <TaskRow key={t.id} task={t} index={i + 1} stale={!planIsToday} />
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}

function TaskRow({ task, index, stale }: { task: TeamTask; index: number; stale: boolean }) {
  const a = AGENTS[task.agent];
  const link = MANUAL_LINKS[task.action];
  const Icon =
    task.status === "running" ? Loader2 : task.status === "done" ? Check : task.status === "error" ? TriangleAlert : Circle;
  return (
    <li className={cn("flex gap-3 px-5 py-3.5", index > 1 && "border-t", stale && "opacity-60")}>
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          task.status === "running" && "animate-spin",
          task.status === "done" && "text-emerald-500",
          task.status === "error" && "text-primary",
          task.status === "todo" && "text-muted-foreground/50",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-[13px] font-medium">{task.title}</p>
          <span className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">
            <a.icon className="size-3" />
            {a.name}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{task.detail}</p>
        {task.result && (
          <p className={cn("mt-1 text-xs", task.status === "error" ? "text-primary" : "text-foreground")}>→ {task.result}</p>
        )}
      </div>
      {!task.auto && (
        <div className="flex shrink-0 items-start gap-1.5">
          {link && (
            <Link href={link.href} className={buttonVariants({ variant: "outline", size: "sm" })}>
              {link.label}
            </Link>
          )}
          <Button
            variant={task.status === "done" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => updateTask(task.id, { status: task.status === "done" ? "todo" : "done" })}
          >
            <Check />
            {task.status === "done" ? "Fait" : "Marquer fait"}
          </Button>
        </div>
      )}
    </li>
  );
}
