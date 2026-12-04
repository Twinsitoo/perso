"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ArrowRight, Bot, Check, Circle, Loader2, Play, RotateCcw, Sparkles, TriangleAlert, Zap } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { AGENTS, CHIEF, YOU, agentProfile, type AgentProfile } from "@/lib/agent/agents";
import { enrichProspects } from "@/lib/agent/client";
import { callQueue, emailQueue, missingContacts } from "@/lib/agent/queues";
import { makePlan, runPlan } from "@/lib/agent/team";
import type { AgentKey, TeamTask } from "@/lib/agent/types";
import { addDaysYMD, formatDate, todayYMD, toYMD } from "@/lib/format";
import { AGENT_SOURCE, agentSettings, runAgendaAgent, updateTask, type AppData } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useAgentStatus } from "./use-agent-status";

/* ---------- Géométrie du hub (viewBox 1000 × 600) ---------- */

const W = 1000;
const H = 620;
const CENTER = { x: 500, y: 270 };
const POSITIONS: Record<string, { x: number; y: number }> = {
  prospection: { x: 165, y: 120 },
  coordonnees: { x: 835, y: 120 },
  emails: { x: 150, y: 430 },
  agenda: { x: 850, y: 430 },
  appels: { x: 500, y: 520 },
};

/** Tentacule : courbe de Bézier du centre vers l'agent, avec une ondulation perpendiculaire. */
function tentacle(to: { x: number; y: number }, wave: number) {
  const dx = to.x - CENTER.x;
  const dy = to.y - CENTER.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const a = 0.18 * len * wave;
  const c1 = { x: CENTER.x + dx * 0.33 + nx * a, y: CENTER.y + dy * 0.33 + ny * a };
  const c2 = { x: CENTER.x + dx * 0.66 - nx * a, y: CENTER.y + dy * 0.66 - ny * a };
  return `M ${CENTER.x} ${CENTER.y} C ${c1.x.toFixed(1)} ${c1.y.toFixed(1)}, ${c2.x.toFixed(1)} ${c2.y.toFixed(1)}, ${to.x} ${to.y}`;
}

function subscribeMotion(cb: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  );
}

/* ---------- Statistiques par agent ---------- */

type AgentState = "idle" | "working" | "done";
type AgentStat = { value: number | string; label: string; state: AgentState; tasks: TeamTask[] };

function computeStats(data: AppData) {
  const today = todayYMD();
  const weekAgo = addDaysYMD(today, -7);
  const weekEnd = addDaysYMD(today, 7);
  const plan = data.plan?.date === today ? data.plan : null;
  const tasksOf = (key: AgentKey) => plan?.tasks.filter((t) => t.agent === key) ?? [];
  const stateOf = (tasks: TeamTask[]): AgentState =>
    tasks.some((t) => t.status === "running") ? "working" : tasks.length && tasks.every((t) => t.status === "done") ? "done" : "idle";

  const build = (key: AgentKey, value: number | string, label: string): AgentStat => {
    const tasks = key === "chef" ? (plan?.tasks ?? []) : tasksOf(key);
    return { value, label, tasks, state: stateOf(tasks) };
  };

  const allTasks = plan?.tasks ?? [];
  const added = data.prospects.filter((p) => p.source === AGENT_SOURCE && toYMD(p.created_at) >= weekAgo).length;
  const followUps = data.prospects.filter((p) => p.next_follow_up && p.next_follow_up >= today && p.next_follow_up <= weekEnd).length;

  const stats: Record<string, AgentStat> = {
    chef: build("chef", plan ? `${allTasks.filter((t) => t.status === "done").length}/${allTasks.length}` : "—", plan ? "tâches du jour faites" : "pas encore de plan"),
    prospection: build("prospection", added, "prospects ajoutés · 7 j"),
    coordonnees: build("coordonnees", missingContacts(data).length, "fiches sans coordonnées"),
    emails: build("emails", data.drafts.filter((d) => d.status === "draft").length, "brouillons à valider"),
    agenda: build("agenda", followUps, "relances dans les 7 j"),
    appels: build("appels", callQueue(data).length, "appels à passer"),
  };
  if (allTasks.some((t) => t.status === "running")) stats.chef.state = "working";
  return { stats, plan, toEmail: emailQueue(data).length };
}

/* ---------- Vue ---------- */

export function AgentsView({ data }: { data: AppData }) {
  const status = useAgentStatus();
  const settings = agentSettings(data.settings);
  const [busy, setBusy] = useState<"plan" | "run" | null>(null);
  const [selected, setSelected] = useState<AgentKey>("chef");

  const { stats, plan } = computeStats(data);
  const lastPlan = data.plan;
  const zoneMissing = !settings.departement && !settings.postal_code;
  const pendingAuto = !!plan && plan.tasks.some((t) => t.auto && t.status !== "done");
  const canLaunch = busy === null && !!status?.ai && !zoneMissing;

  async function launch() {
    setBusy("plan");
    try {
      await makePlan();
      setBusy("run");
      await runPlan();
      toast.success("Journée lancée : les agents ont terminé leurs tâches");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Atlas n'a pas pu établir le plan.");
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

  const team = [...AGENTS, YOU];
  const profile = agentProfile(selected);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Bot}
        eyebrow="Ton équipe IA"
        title="Agents"
        description="Atlas, l'agent mère, coordonne toute l'équipe. Clique sur un agent pour voir ce qu'il fait et le lancer."
        actions={
          <>
            {pendingAuto && !busy && (
              <Button variant="outline" onClick={resume}>
                <RotateCcw />
                Reprendre
              </Button>
            )}
            <Button variant="brand" size="lg" disabled={!canLaunch} onClick={launch}>
              {busy ? <Loader2 className="animate-spin" /> : <Play />}
              {busy === "plan" ? "Atlas prépare le plan…" : busy === "run" ? "Les agents travaillent…" : plan ? "Relancer la journée" : "Lancer ma journée"}
            </Button>
          </>
        }
      />

      {((status && !status.ai) || zoneMissing) && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <p>
            {zoneMissing && (
              <>
                Renseigne ta zone et tes secteurs dans{" "}
                <Link href="/parametres#agent" className="font-semibold underline">
                  Paramètres → Équipe d&apos;agents IA
                </Link>
                .{" "}
              </>
            )}
            {status && !status.ai && <>L&apos;IA n&apos;est pas configurée (variable ANTHROPIC_API_KEY, voir le README).</>}
          </p>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Hub team={team} stats={stats} selected={selected} onSelect={setSelected} busy={busy !== null} />
        <AgentPanel
          key={profile.key}
          profile={profile}
          stat={stats[profile.key]}
          data={data}
          canLaunch={canLaunch}
          busy={busy}
          onLaunch={launch}
        />
      </div>

      <PlanCard plan={lastPlan} isToday={!!plan} />
    </div>
  );
}

/* ---------- Le hub : agent mère + tentacules ---------- */

function Hub({
  team,
  stats,
  selected,
  onSelect,
  busy,
}: {
  team: AgentProfile[];
  stats: Record<string, AgentStat>;
  selected: AgentKey;
  onSelect: (k: AgentKey) => void;
  busy: boolean;
}) {
  const reduced = useReducedMotion();
  const chiefStat = stats.chef;
  const chiefActive = busy || chiefStat.state === "working";

  return (
    <section className="relative overflow-hidden rounded-3xl border bg-card shadow-soft">
      <div className="bg-dots absolute inset-0 opacity-70" aria-hidden />
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(45%_55%_at_50%_45%,oklch(0.9_0.09_60/45%),transparent)] dark:bg-[radial-gradient(45%_55%_at_50%_45%,oklch(0.45_0.12_50/30%),transparent)]"
      />
      <div className="relative flex items-center justify-between px-5 pt-4">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Centre de commande</p>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          <span className="relative flex size-1.5">
            <span className="absolute inset-0 animate-ping rounded-full bg-emerald-500" />
            <span className="relative size-1.5 rounded-full bg-emerald-500" />
          </span>
          {busy ? "Équipe en action" : `${AGENTS.length + 1} agents prêts`}
        </span>
      </div>

      <div className="relative mx-auto aspect-[1000/620] w-full max-w-[1000px]">
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" aria-hidden>
          <defs>
            {team.map((a) => (
              <linearGradient key={a.key} id={`grad-${a.key}`} gradientUnits="userSpaceOnUse" x1={CENTER.x} y1={CENTER.y} x2={POSITIONS[a.key].x} y2={POSITIONS[a.key].y}>
                <stop offset="0%" stopColor={CHIEF.color.hex} />
                <stop offset="100%" stopColor={a.color.hex} />
              </linearGradient>
            ))}
            <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>

          {/* Orbites autour d'Atlas */}
          <g style={{ transformOrigin: `${CENTER.x}px ${CENTER.y}px` }} className="animate-spin-slow">
            <circle cx={CENTER.x} cy={CENTER.y} r={118} fill="none" stroke={CHIEF.color.hex} strokeOpacity={0.25} strokeDasharray="2 10" strokeWidth={2} strokeLinecap="round" />
          </g>
          <circle cx={CENTER.x} cy={CENTER.y} r={160} fill="none" stroke={CHIEF.color.hex} strokeOpacity={0.08} strokeWidth={1} />

          {team.map((a, i) => {
            const pos = POSITIONS[a.key];
            const st = stats[a.key];
            const active = selected === a.key;
            const working = st.state === "working";
            const d1 = tentacle(pos, i % 2 ? 1 : -1);
            const d2 = tentacle(pos, i % 2 ? -0.6 : 0.6);
            const dur = working ? 1.4 : 3 + i * 0.35;
            return (
              <g key={a.key} opacity={active || working ? 1 : 0.8}>
                {/* halo */}
                <path d={d1} fill="none" stroke={a.color.hex} strokeOpacity={active ? 0.35 : 0.12} strokeWidth={active ? 14 : 10} strokeLinecap="round" filter="url(#glow)">
                  {!reduced && <animate attributeName="d" dur={`${5 + i}s`} repeatCount="indefinite" values={`${d1};${d2};${d1}`} />}
                </path>
                {/* corps du tentacule */}
                <path id={`tentacle-${a.key}`} d={d1} fill="none" stroke={`url(#grad-${a.key})`} strokeWidth={active ? 4.5 : 3.5} strokeLinecap="round">
                  {!reduced && <animate attributeName="d" dur={`${5 + i}s`} repeatCount="indefinite" values={`${d1};${d2};${d1}`} />}
                </path>
                {/* flux */}
                <path
                  d={d1}
                  fill="none"
                  stroke="white"
                  strokeOpacity={0.85}
                  strokeWidth={1.5}
                  strokeDasharray="4 20"
                  strokeLinecap="round"
                  className={reduced ? undefined : "animate-dash"}
                  style={{ animationDuration: working ? "0.6s" : "1.6s" }}
                >
                  {!reduced && <animate attributeName="d" dur={`${5 + i}s`} repeatCount="indefinite" values={`${d1};${d2};${d1}`} />}
                </path>
                {/* particules : ordres d'Atlas vers l'agent */}
                {!reduced &&
                  [0, 0.5].map((offset) => (
                    <circle key={offset} r={working ? 5 : 4} fill={a.color.hex}>
                      <animateMotion dur={`${dur}s`} begin={`${offset * dur}s`} repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="linear">
                        <mpath href={`#tentacle-${a.key}`} />
                      </animateMotion>
                      <animate attributeName="opacity" dur={`${dur}s`} begin={`${offset * dur}s`} repeatCount="indefinite" values="0;1;1;0" keyTimes="0;0.15;0.85;1" />
                    </circle>
                  ))}
              </g>
            );
          })}
        </svg>

        {/* Atlas, l'agent mère */}
        <button
          type="button"
          onClick={() => onSelect("chef")}
          className="group absolute -translate-x-1/2 -translate-y-1/2 outline-none"
          style={{ left: `${(CENTER.x / W) * 100}%`, top: `${(CENTER.y / H) * 100}%` }}
          aria-label="Atlas, agent mère"
        >
          <span className="relative grid place-items-center">
            <span className="animate-pulse-ring absolute size-[clamp(64px,13vw,128px)] rounded-full bg-orange-400/40" />
            <span className="animate-pulse-ring absolute size-[clamp(64px,13vw,128px)] rounded-full bg-amber-300/40 [animation-delay:1.2s]" />
            <span
              className={cn(
                "relative grid size-[clamp(64px,13vw,128px)] place-items-center rounded-full bg-brand text-white shadow-[0_18px_40px_-12px_oklch(0.7_0.17_50/75%)] ring-4 ring-white transition-transform group-hover:scale-105 dark:ring-card",
                selected === "chef" && "ring-orange-200 dark:ring-orange-500/40",
              )}
            >
              <span className="flex flex-col items-center">
                <CHIEF.icon className={cn("size-[clamp(20px,3.4vw,34px)]", chiefActive && "animate-bounce")} />
                <span className="mt-0.5 text-[clamp(11px,1.6vw,17px)] leading-none font-extrabold tracking-tight">Atlas</span>
                <span className="mt-1 hidden text-[10px] font-medium opacity-85 sm:block">Agent mère</span>
              </span>
            </span>
          </span>
        </button>

        {/* Les agents autour */}
        {team.map((a, i) => {
          const pos = POSITIONS[a.key];
          const st = stats[a.key];
          const active = selected === a.key;
          const Icon = a.icon;
          return (
            <button
              key={a.key}
              type="button"
              onClick={() => onSelect(a.key)}
              className="group absolute -translate-x-1/2 -translate-y-1/2 outline-none"
              style={{ left: `${(pos.x / W) * 100}%`, top: `${(pos.y / H) * 100}%` }}
              aria-label={`${a.name}, ${a.role}`}
              aria-pressed={active}
            >
              <span className="animate-float flex flex-col items-center gap-1.5" style={{ animationDelay: `${i * 0.6}s` }}>
                <span
                  className={cn(
                    "relative grid size-[clamp(44px,7vw,68px)] place-items-center rounded-2xl bg-card shadow-lift ring-2 transition-all group-hover:scale-110 group-focus-visible:scale-110",
                    a.color.ring,
                    active && "scale-110 ring-4",
                  )}
                >
                  <span className={cn("grid size-[78%] place-items-center rounded-xl", a.color.soft)}>
                    <Icon className={cn("size-[clamp(18px,2.8vw,28px)]", a.color.text)} />
                  </span>
                  {st.state !== "idle" && (
                    <span
                      className={cn(
                        "absolute -top-1 -right-1 grid size-5 place-items-center rounded-full text-white ring-2 ring-card",
                        st.state === "working" ? "bg-sky-500" : "bg-emerald-500",
                      )}
                    >
                      {st.state === "working" ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" strokeWidth={3} />}
                    </span>
                  )}
                </span>
                <span className="rounded-full bg-card/90 px-2.5 py-0.5 text-center shadow-soft backdrop-blur">
                  <span className="block text-[clamp(11px,1.4vw,14px)] font-bold">{a.name}</span>
                </span>
                <span className={cn("hidden rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums sm:block", a.color.soft, a.color.text)}>
                  {st.value} · {a.role}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------- Module de l'agent sélectionné ---------- */

function AgentPanel({
  profile,
  stat,
  data,
  canLaunch,
  busy,
  onLaunch,
}: {
  profile: AgentProfile;
  stat: AgentStat;
  data: AppData;
  canLaunch: boolean;
  busy: "plan" | "run" | null;
  onLaunch: () => void;
}) {
  const [working, setWorking] = useState(false);
  const Icon = profile.icon;
  const missing = missingContacts(data);

  async function runLynx() {
    const list = missing.slice(0, 10);
    if (!list.length) return;
    setWorking(true);
    try {
      const found = await enrichProspects(list, agentSettings(data.settings));
      toast.success(`Lynx a trouvé des coordonnées pour ${found} sur ${list.length}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Lynx n'a pas pu terminer.");
    } finally {
      setWorking(false);
    }
  }

  function runChrono() {
    const { scheduled, cleaned } = runAgendaAgent();
    toast.success(
      scheduled || cleaned
        ? `Chrono : ${scheduled} relance${scheduled > 1 ? "s" : ""} programmée${scheduled > 1 ? "s" : ""}${cleaned ? `, ${cleaned} nettoyée${cleaned > 1 ? "s" : ""}` : ""}`
        : "Chrono : l'agenda est déjà à jour",
    );
  }

  let action: React.ReactNode;
  switch (profile.key) {
    case "chef":
      action = (
        <Button variant="brand" className="w-full" disabled={!canLaunch} onClick={onLaunch}>
          {busy ? <Loader2 className="animate-spin" /> : <Play />}
          {busy ? "Atlas coordonne l'équipe…" : "Lancer ma journée"}
        </Button>
      );
      break;
    case "coordonnees":
      action = (
        <Button className="w-full" disabled={working || !missing.length} onClick={runLynx}>
          {working ? <Loader2 className="animate-spin" /> : <Zap />}
          {missing.length ? `Chercher les coordonnées (${Math.min(10, missing.length)})` : "Toutes les fiches sont complètes"}
        </Button>
      );
      break;
    case "agenda":
      action = (
        <Button className="w-full" onClick={runChrono}>
          <Zap />
          Mettre l&apos;agenda à jour
        </Button>
      );
      break;
    default:
      action = null;
  }

  const openLabel: Record<string, string> = {
    chef: "",
    prospection: "Lancer une recherche",
    coordonnees: "Voir la prospection",
    emails: "Ouvrir la boîte d'envoi",
    agenda: "Ouvrir l'agenda",
    appels: "Ouvrir la liste d'appels",
  };

  return (
    <aside className="animate-fade-up flex flex-col overflow-hidden rounded-3xl border bg-card shadow-soft">
      <div className={cn("relative px-5 pt-5 pb-4", profile.color.soft)}>
        <div className="flex items-center gap-3">
          <span className={cn("grid size-12 place-items-center rounded-2xl text-white shadow-lift", profile.key === "chef" ? "bg-brand" : profile.color.solid)}>
            <Icon className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-lg leading-tight font-extrabold tracking-tight">{profile.name}</p>
            <p className={cn("text-xs font-semibold", profile.color.text)}>{profile.role}</p>
          </div>
          {stat.state !== "idle" && (
            <span
              className={cn(
                "ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                stat.state === "working" ? "bg-sky-500 text-white" : "bg-emerald-500 text-white",
              )}
            >
              {stat.state === "working" ? "En action" : "Terminé"}
            </span>
          )}
        </div>
        <p className="mt-3 text-[13px] font-medium italic text-foreground/80">« {profile.tagline} »</p>
      </div>

      <div className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-end gap-2">
          <span className="text-4xl leading-none font-extrabold tabular-nums">{stat.value}</span>
          <span className="pb-1 text-xs text-muted-foreground">{stat.label}</span>
        </div>

        <p className="text-[13px] leading-relaxed text-muted-foreground">{profile.description}</p>

        <div className="flex flex-wrap gap-1.5">
          {profile.skills.map((s) => (
            <span key={s} className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold", profile.color.soft, profile.color.text)}>
              {s}
            </span>
          ))}
        </div>

        {stat.tasks.length > 0 && profile.key !== "chef" && (
          <div className="space-y-2 rounded-2xl border bg-background/60 p-3">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Mission du jour</p>
            {stat.tasks.map((t) => (
              <div key={t.id} className="text-[12px]">
                <p className="font-semibold">{t.title}</p>
                {t.result && <p className="text-muted-foreground">→ {t.result}</p>}
              </div>
            ))}
          </div>
        )}

        <div className="mt-auto space-y-2 pt-1">
          {action}
          {openLabel[profile.key] && (
            <Link href={profile.href} className={cn(buttonVariants({ variant: "outline" }), "w-full")}>
              {openLabel[profile.key]}
              <ArrowRight />
            </Link>
          )}
        </div>
      </div>
    </aside>
  );
}

/* ---------- Plan du jour d'Atlas ---------- */

const MANUAL_LINKS: Partial<Record<TeamTask["action"], { href: string; label: string }>> = {
  appeler: { href: "/prospects", label: "Liste d'appels" },
  valider_emails: { href: "/emails", label: "Relire" },
  relancer: { href: "/agenda", label: "Relances" },
};

function PlanCard({ plan, isToday }: { plan: AppData["plan"]; isToday: boolean }) {
  const done = plan?.tasks.filter((t) => t.status === "done").length ?? 0;
  const total = plan?.tasks.length ?? 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <section className="overflow-hidden rounded-3xl border bg-card shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-brand text-white">
            <Sparkles className="size-4" />
          </span>
          <div>
            <h2 className="text-[15px] font-bold">Plan du jour d&apos;Atlas</h2>
            <p className="text-xs text-muted-foreground">
              {plan ? (isToday ? "Aujourd'hui" : `Dernier plan : ${formatDate(plan.date)}`) : "Pas encore de plan"}
            </p>
          </div>
        </div>
        {plan && (
          <div className="flex items-center gap-3">
            <div className="h-2 w-36 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-brand transition-all duration-700" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-xs font-semibold tabular-nums">
              {done}/{total}
            </span>
          </div>
        )}
      </div>

      {!plan ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm font-semibold">Atlas attend ton signal</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            Clique sur « Lancer ma journée » : Atlas fait le point sur ton pipeline, puis Scout prospecte, Lynx trouve les coordonnées,
            Plume rédige les emails et Chrono met l&apos;agenda à jour.
          </p>
        </div>
      ) : (
        <>
          <div className="px-5 pt-4">
            <div className={cn("relative rounded-2xl bg-orange-50 px-4 py-3 text-[13px] leading-relaxed dark:bg-orange-500/10", !isToday && "opacity-70")}>
              <span className="mb-1 block text-[11px] font-bold tracking-wider text-orange-600 uppercase dark:text-orange-300">Briefing d&apos;Atlas</span>
              {plan.briefing}
            </div>
          </div>
          <ol className="space-y-2 p-5">
            {plan.tasks.map((t, i) => (
              <TaskRow key={t.id} task={t} index={i} stale={!isToday} />
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

function TaskRow({ task, index, stale }: { task: TeamTask; index: number; stale: boolean }) {
  const a = agentProfile(task.agent);
  const link = MANUAL_LINKS[task.action];
  const AgentIcon = a.icon;
  const StatusIcon = task.status === "running" ? Loader2 : task.status === "done" ? Check : task.status === "error" ? TriangleAlert : Circle;
  return (
    <li
      className={cn(
        "animate-fade-up flex gap-3 rounded-2xl border px-4 py-3 transition-colors",
        task.status === "done" && "bg-emerald-50/50 dark:bg-emerald-500/5",
        task.status === "running" && "border-sky-300 bg-sky-50/60 dark:border-sky-500/40 dark:bg-sky-500/10",
        task.status === "error" && "border-red-200 bg-red-50/50 dark:border-red-500/30 dark:bg-red-500/10",
        stale && "opacity-60",
      )}
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", a.color.soft)}>
        <AgentIcon className={cn("size-4", a.color.text)} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-[13px] font-semibold">{task.title}</p>
          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", a.color.soft, a.color.text)}>{a.name}</span>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{task.detail}</p>
        {task.result && (
          <p className={cn("mt-1 text-xs font-medium", task.status === "error" ? "text-red-600 dark:text-red-400" : "text-foreground")}>→ {task.result}</p>
        )}
      </div>
      <div className="flex shrink-0 items-start gap-1.5">
        {!task.auto && link && (
          <Link href={link.href} className={buttonVariants({ variant: "outline", size: "sm" })}>
            {link.label}
          </Link>
        )}
        {!task.auto ? (
          <Button
            variant={task.status === "done" ? "secondary" : "ghost"}
            size="sm"
            onClick={() => updateTask(task.id, { status: task.status === "done" ? "todo" : "done" })}
          >
            <Check />
            {task.status === "done" ? "Fait" : "Marquer fait"}
          </Button>
        ) : (
          <StatusIcon
            className={cn(
              "mt-1 size-5",
              task.status === "running" && "animate-spin text-sky-500",
              task.status === "done" && "text-emerald-500",
              task.status === "error" && "text-red-500",
              task.status === "todo" && "text-muted-foreground/40",
            )}
          />
        )}
      </div>
    </li>
  );
}
