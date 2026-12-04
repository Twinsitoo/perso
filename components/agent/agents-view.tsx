"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Activity, ArrowRight, Bot, Check, Circle, Loader2, Pause, Play, Power, RotateCcw, Sparkles, TriangleAlert, Zap } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/page-header";
import { AGENTS, CHIEF, YOU, agentProfile, type AgentProfile } from "@/lib/agent/agents";
import { enrichProspects } from "@/lib/agent/client";
import { callQueue, emailQueue, missingContacts } from "@/lib/agent/queues";
import { makePlan, runPlan } from "@/lib/agent/team";
import { AUTO_AGENTS, runNow, setAutopilot, togglePause, useAutopilot, type AutoAgent, type AutopilotSnapshot, type WorkerState } from "@/lib/agent/autopilot";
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
  appels: { x: 500, y: 535 },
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

const isAuto = (k: AgentKey): k is AutoAgent => (AUTO_AGENTS as string[]).includes(k);

function computeStats(data: AppData, auto: AutopilotSnapshot) {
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
  // Pilote automatique : l'état en direct de chaque agent prime
  for (const k of AUTO_AGENTS) if (auto.workers[k].status === "working") stats[k].state = "working";
  if (AUTO_AGENTS.some((k) => auto.workers[k].status === "working")) stats.chef.state = "working";
  return { stats, plan, toEmail: emailQueue(data).length };
}

/* ---------- Vue ---------- */

export function AgentsView({ data }: { data: AppData }) {
  const status = useAgentStatus();
  const settings = agentSettings(data.settings);
  const [busy, setBusy] = useState<"plan" | "run" | null>(null);
  const [selected, setSelected] = useState<AgentKey>("chef");

  const auto = useAutopilot();
  const autopilotOn = settings.autopilot;
  const { stats, plan } = computeStats(data, auto);
  const working = AUTO_AGENTS.filter((k) => auto.workers[k].status === "working").length;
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
        description={
          autopilotOn && auto.engine === "cloud"
            ? auto.n8nAlive
              ? "Les agents tournent sur le serveur, pilotés par n8n, même quand l'app est fermée. Toi, tu appelles et tu valides."
              : "Les agents tournent sur le serveur. n8n n'est pas encore branché : en attendant, l'app ouverte les déclenche. Toi, tu appelles et tu valides."
            : autopilotOn
            ? "Pilote automatique : chaque agent travaille seul dès qu'il a du travail, tant que l'app est ouverte. Toi, tu appelles et tu valides."
            : "Atlas, l'agent mère, coordonne toute l'équipe. Clique sur un agent pour voir ce qu'il fait et le lancer."
        }
        actions={
          <>
            <AutopilotSwitch on={autopilotOn} working={working} />
            {autopilotOn ? (
              <Button variant="brand" size="lg" disabled={!status?.ai || zoneMissing} onClick={() => runNow()}>
                <Zap />
                Tout relancer maintenant
              </Button>
            ) : (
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
            )}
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
        <Hub team={team} stats={stats} workers={autopilotOn ? auto.workers : null} selected={selected} onSelect={setSelected} busy={busy !== null || working > 0} autoLabel={autopilotOn ? (working ? `Pilote auto · ${working} au travail` : "Pilote auto · en veille") : null} />
        <AgentPanel
          key={profile.key}
          profile={profile}
          stat={stats[profile.key]}
          data={data}
          canLaunch={canLaunch}
          busy={busy}
          onLaunch={launch}
          autopilotOn={autopilotOn}
          worker={isAuto(profile.key) ? auto.workers[profile.key] : null}
          paused={settings.autopilot_paused.includes(profile.key)}
        />
      </div>

      {!auto.owner && auto.running && autopilotOn && auto.engine === "browser" && (
        <p className="rounded-2xl border border-dashed px-4 py-3 text-[13px] text-muted-foreground">
          Le pilote automatique tourne déjà dans un autre onglet de RonyIA : ici tu vois les résultats, les agents ne travaillent pas en double.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <PlanCard plan={lastPlan} isToday={!!plan} />
        <ActivityFeed log={auto.log} />
      </div>
    </div>
  );
}

/* ---------- Avatar d'agent : sphère lumineuse à sa couleur ---------- */

export function AgentOrb({ profile, size, className }: { profile: AgentProfile; size: number | string; className?: string }) {
  const Icon = profile.icon;
  const hex = profile.color.hex;
  return (
    <span
      className={cn("relative grid shrink-0 place-items-center rounded-full text-white", className)}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 32% 26%, color-mix(in oklab, ${hex} 40%, white) 0%, ${hex} 48%, color-mix(in oklab, ${hex} 62%, black) 100%)`,
        boxShadow: `0 8px 22px -8px ${hex}, inset 0 1px 1px rgb(255 255 255 / 45%), inset 0 -3px 8px rgb(0 0 0 / 18%)`,
      }}
    >
      <span aria-hidden className="absolute inset-x-[20%] top-[7%] h-[32%] rounded-full bg-gradient-to-b from-white/45 to-white/0" />
      <Icon className="relative size-[46%] drop-shadow-[0_1px_1px_rgb(0_0_0/25%)]" strokeWidth={2.2} />
    </span>
  );
}

/* ---------- Le hub : salle de commande, Atlas au centre ---------- */

type NodeTone = { dot: string; label: string; ping?: boolean };

function nodeTone(key: AgentKey, st: AgentStat, worker: WorkerState | null): NodeTone {
  if (st.state === "working" || worker?.status === "working") return { dot: "bg-sky-400", label: "Au travail", ping: true };
  if (key === "appels") return Number(st.value) > 0 ? { dot: "bg-amber-400", label: "À toi de jouer", ping: true } : { dot: "bg-white/40", label: "Rien à faire" };
  if (worker) {
    if (worker.status === "blocked") return { dot: "bg-amber-400", label: "Bloqué" };
    if (worker.status === "error") return { dot: "bg-red-400", label: "Erreur" };
    if (worker.status === "paused" || worker.status === "off") return { dot: "bg-white/40", label: worker.status === "paused" ? "En pause" : "Coupé" };
    return { dot: "bg-emerald-400", label: "En veille" };
  }
  if (st.state === "done") return { dot: "bg-emerald-400", label: "Terminé" };
  return { dot: "bg-white/40", label: "Prêt" };
}

function NodeCard({ a, st, tone, active }: { a: AgentProfile; st: AgentStat; tone: NodeTone; active: boolean }) {
  return (
    <span
      className={cn(
        "relative flex flex-col gap-3 rounded-2xl border p-3.5 pt-4 text-left backdrop-blur-md transition-all duration-300",
        "group-hover:-translate-y-0.5 group-hover:bg-white/[0.11] group-focus-visible:ring-2 group-focus-visible:ring-white/60",
        active ? "bg-white/[0.12]" : "border-white/10 bg-white/[0.06]",
      )}
      style={
        active
          ? { borderColor: `${a.color.hex}aa`, boxShadow: `0 0 0 1px ${a.color.hex}55, 0 20px 50px -14px ${a.color.hex}` }
          : { boxShadow: "0 16px 40px -18px rgb(0 0 0 / 80%)" }
      }
    >
      <span aria-hidden className="absolute inset-x-5 -top-px h-px" style={{ background: `linear-gradient(90deg, transparent, ${a.color.hex}, transparent)` }} />
      <span className="flex items-center gap-2.5">
        <AgentOrb profile={a} size={38} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-tight font-bold text-white">{a.name}</span>
          <span className="block truncate text-[11px] text-white/60">{a.role}</span>
        </span>
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className="text-[24px] leading-none font-extrabold text-white tabular-nums">{st.value}</span>
        <span className="min-w-0 truncate text-[11px] text-white/55">{st.label}</span>
      </span>
      <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[oklch(0.2_0.03_270)] px-2 py-0.5 text-[9px] font-semibold tracking-wide text-white/80 uppercase shadow-sm">
        <span className="relative flex size-1.5">
          {tone.ping && <span className={cn("absolute inset-0 animate-ping rounded-full", tone.dot)} />}
          <span className={cn("relative size-1.5 rounded-full", tone.dot)} />
        </span>
        {tone.label}
      </span>
    </span>
  );
}

function AtlasCore({ stat, active, selected }: { stat: AgentStat; active: boolean; selected: boolean }) {
  const ring = "clamp(118px, 24cqw, 196px)";
  const orb = "clamp(84px, 16cqw, 132px)";
  return (
    <span className="flex flex-col items-center gap-2.5">
      <span className="relative grid place-items-center" style={{ width: ring, height: ring }}>
        <span className="animate-pulse-ring absolute rounded-full bg-orange-400/30" style={{ width: orb, height: orb }} />
        <span className="animate-pulse-ring absolute rounded-full bg-amber-300/25 [animation-delay:1.2s]" style={{ width: orb, height: orb }} />
        {/* anneau arc-en-ciel : une teinte par agent */}
        <span
          aria-hidden
          className="animate-spin-slower absolute inset-0 rounded-full opacity-80"
          style={{
            background: "conic-gradient(from 0deg, #fb923c00, #fb923c, #8b5cf6, #0ea5e9, #10b981, #f43f5e, #f59e0b, #fb923c00)",
            WebkitMask: "radial-gradient(farthest-side, transparent calc(100% - 2px), black calc(100% - 2px))",
            mask: "radial-gradient(farthest-side, transparent calc(100% - 2px), black calc(100% - 2px))",
          }}
        />
        <span aria-hidden className="absolute inset-[9%] rounded-full border border-dashed border-white/15" />
        <span
          className={cn("relative grid place-items-center rounded-full text-white transition-transform duration-300 group-hover:scale-105", selected && "scale-105")}
          style={{
            width: orb,
            height: orb,
            background: "radial-gradient(circle at 32% 24%, #fed7aa 0%, #fb923c 42%, #ea580c 78%, #9a3412 100%)",
            boxShadow: `0 0 0 ${selected ? 4 : 0}px rgb(251 146 60 / 35%), 0 0 60px -6px rgb(251 146 60 / 75%), inset 0 2px 2px rgb(255 255 255 / 45%), inset 0 -10px 24px rgb(124 45 18 / 45%)`,
          }}
        >
          <span aria-hidden className="absolute inset-x-[22%] top-[7%] h-[30%] rounded-full bg-gradient-to-b from-white/50 to-white/0" />
          <span className="relative flex flex-col items-center">
            <CHIEF.icon className={cn("size-[clamp(20px,4cqw,32px)] drop-shadow", active && "animate-bounce")} />
            <span className="mt-0.5 text-[clamp(13px,2.2cqw,18px)] leading-none font-extrabold tracking-tight drop-shadow">Atlas</span>
          </span>
        </span>
      </span>
      <span className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1 text-[11px] whitespace-nowrap text-white/75 backdrop-blur-md">
        <span className="font-semibold text-orange-300">Agent mère</span>
        <span className="text-white/30">·</span>
        <span className="tabular-nums">
          {stat.value} {stat.label}
        </span>
      </span>
    </span>
  );
}

function Hub({
  team,
  stats,
  workers,
  selected,
  onSelect,
  busy,
  autoLabel,
}: {
  team: AgentProfile[];
  stats: Record<string, AgentStat>;
  workers: Record<AutoAgent, WorkerState> | null;
  selected: AgentKey;
  onSelect: (k: AgentKey) => void;
  busy: boolean;
  autoLabel: string | null;
}) {
  const reduced = useReducedMotion();
  const chiefStat = stats.chef;
  const chiefActive = busy || chiefStat.state === "working";
  const workerOf = (k: AgentKey) => (workers && isAuto(k) ? workers[k] : null);

  return (
    <section className="scene-night relative isolate overflow-hidden rounded-3xl border border-white/10 text-white shadow-lift [container-type:inline-size]">
      {/* Décor : aurores aux couleurs des agents, étoiles, sol quadrillé */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        {team.map((a, i) => {
          const pos = POSITIONS[a.key];
          return (
            <span
              key={a.key}
              className="animate-aurora absolute size-[42%] rounded-full opacity-[0.28] mix-blend-screen blur-3xl"
              style={{ left: `${(pos.x / W) * 100 - 21}%`, top: `${(pos.y / H) * 100 - 30}%`, background: a.color.hex, animationDelay: `${-i * 3}s` }}
            />
          );
        })}
        <span className="animate-aurora absolute top-[10%] left-[30%] size-[40%] rounded-full bg-orange-500 opacity-30 mix-blend-screen blur-3xl [animation-delay:-7s]" />
        <div className="scene-stars animate-twinkle absolute inset-0" />
        <div className="scene-stars animate-twinkle absolute inset-0 rotate-180 [animation-delay:-3s]" />
        <div className="absolute inset-x-[-25%] bottom-0 h-[55%]">
          <div className="scene-floor size-full" />
        </div>
        <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_45%,transparent,oklch(0.12_0.03_270/70%))]" />
      </div>

      <div className="relative flex items-center justify-between px-5 pt-4">
        <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.18em] text-white/60 uppercase">
          <span className="h-px w-5 bg-gradient-to-r from-transparent to-orange-400" />
          Centre de commande
        </p>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 backdrop-blur-md">
          <span className="relative flex size-1.5">
            <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400" />
            <span className="relative size-1.5 rounded-full bg-emerald-400" />
          </span>
          {autoLabel ?? (busy ? "Équipe en action" : `${AGENTS.length + 1} agents prêts`)}
        </span>
      </div>

      {/* Grand écran : constellation */}
      <div className="relative mx-auto hidden aspect-[1000/620] w-full max-w-[1100px] md:block">
        <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" aria-hidden>
          <defs>
            {team.map((a) => (
              <linearGradient key={a.key} id={`grad-${a.key}`} gradientUnits="userSpaceOnUse" x1={CENTER.x} y1={CENTER.y} x2={POSITIONS[a.key].x} y2={POSITIONS[a.key].y}>
                <stop offset="0%" stopColor={CHIEF.color.hex} />
                <stop offset="100%" stopColor={a.color.hex} />
              </linearGradient>
            ))}
            <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="5" />
            </filter>
          </defs>

          <circle cx={CENTER.x} cy={CENTER.y} r={175} fill="none" stroke="white" strokeOpacity={0.06} strokeWidth={1} />
          <circle cx={CENTER.x} cy={CENTER.y} r={250} fill="none" stroke="white" strokeOpacity={0.035} strokeWidth={1} />

          {team.map((a, i) => {
            const pos = POSITIONS[a.key];
            const st = stats[a.key];
            const active = selected === a.key;
            const working = st.state === "working";
            const d1 = tentacle(pos, i % 2 ? 1 : -1);
            const d2 = tentacle(pos, i % 2 ? -0.6 : 0.6);
            const dur = working ? 1.4 : 3 + i * 0.35;
            return (
              <g key={a.key} opacity={active || working ? 1 : 0.75}>
                <path d={d1} fill="none" stroke={a.color.hex} strokeOpacity={active ? 0.55 : 0.3} strokeWidth={active ? 16 : 10} strokeLinecap="round" filter="url(#glow)">
                  {!reduced && <animate attributeName="d" dur={`${5 + i}s`} repeatCount="indefinite" values={`${d1};${d2};${d1}`} />}
                </path>
                <path id={`tentacle-${a.key}`} d={d1} fill="none" stroke={`url(#grad-${a.key})`} strokeWidth={active ? 3.5 : 2.5} strokeLinecap="round">
                  {!reduced && <animate attributeName="d" dur={`${5 + i}s`} repeatCount="indefinite" values={`${d1};${d2};${d1}`} />}
                </path>
                <path
                  d={d1}
                  fill="none"
                  stroke="white"
                  strokeOpacity={0.9}
                  strokeWidth={1.25}
                  strokeDasharray="4 20"
                  strokeLinecap="round"
                  className={reduced ? undefined : "animate-dash"}
                  style={{ animationDuration: working ? "0.6s" : "1.6s" }}
                >
                  {!reduced && <animate attributeName="d" dur={`${5 + i}s`} repeatCount="indefinite" values={`${d1};${d2};${d1}`} />}
                </path>
                {!reduced &&
                  [0, 0.5].map((offset) => (
                    <circle key={offset} r={working ? 5 : 3.5} fill="white" style={{ filter: `drop-shadow(0 0 6px ${a.color.hex})` }}>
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

        <button
          type="button"
          onClick={() => onSelect("chef")}
          className="group absolute -translate-x-1/2 -translate-y-1/2 outline-none"
          style={{ left: `${(CENTER.x / W) * 100}%`, top: `${(CENTER.y / H) * 100}%` }}
          aria-label="Atlas, agent mère"
          aria-pressed={selected === "chef"}
        >
          <AtlasCore stat={chiefStat} active={chiefActive} selected={selected === "chef"} />
        </button>

        {team.map((a, i) => {
          const pos = POSITIONS[a.key];
          const st = stats[a.key];
          return (
            <button
              key={a.key}
              type="button"
              onClick={() => onSelect(a.key)}
              className="group absolute -translate-x-1/2 -translate-y-1/2 outline-none"
              style={{ left: `${(pos.x / W) * 100}%`, top: `${(pos.y / H) * 100}%`, width: "clamp(132px, 24cqw, 200px)" }}
              aria-label={`${a.name}, ${a.role}`}
              aria-pressed={selected === a.key}
            >
              <span className="animate-float block" style={{ animationDelay: `${i * 0.6}s` }}>
                <NodeCard a={a} st={st} tone={nodeTone(a.key, st, workerOf(a.key))} active={selected === a.key} />
              </span>
            </button>
          );
        })}
      </div>

      {/* Petit écran : Atlas puis l'équipe en grille */}
      <div className="relative space-y-4 p-4 md:hidden">
        <button type="button" onClick={() => onSelect("chef")} className="group flex w-full justify-center outline-none [container-type:inline-size]" aria-label="Atlas, agent mère">
          <AtlasCore stat={chiefStat} active={chiefActive} selected={selected === "chef"} />
        </button>
        <div className="grid grid-cols-2 gap-3">
          {team.map((a, i) => (
            <button key={a.key} type="button" onClick={() => onSelect(a.key)} className={cn("group outline-none", team.length % 2 === 1 && i === team.length - 1 && "col-span-2")} aria-pressed={selected === a.key}>
              <NodeCard a={a} st={stats[a.key]} tone={nodeTone(a.key, stats[a.key], workerOf(a.key))} active={selected === a.key} />
            </button>
          ))}
        </div>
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
  autopilotOn,
  worker,
  paused,
}: {
  profile: AgentProfile;
  stat: AgentStat;
  data: AppData;
  canLaunch: boolean;
  busy: "plan" | "run" | null;
  onLaunch: () => void;
  autopilotOn: boolean;
  worker: WorkerState | null;
  paused: boolean;
}) {
  const [working, setWorking] = useState(false);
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
  if (autopilotOn && worker) {
    const key = profile.key as AutoAgent;
    action = (
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Button className="w-full" disabled={paused || worker.status === "working"} onClick={() => runNow(key)}>
          {worker.status === "working" ? <Loader2 className="animate-spin" /> : <Zap />}
          {worker.status === "working" ? "Au travail…" : "Lancer maintenant"}
        </Button>
        <Button variant="outline" onClick={() => togglePause(key)} aria-label={paused ? "Reprendre" : "Mettre en pause"}>
          {paused ? <Play /> : <Pause />}
          {paused ? "Reprendre" : "Pause"}
        </Button>
      </div>
    );
  } else switch (profile.key) {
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
      <div className="scene-night relative isolate overflow-hidden px-5 pt-5 pb-4 text-white">
        <span
          aria-hidden
          className="animate-aurora absolute -top-1/2 -right-1/4 -z-10 size-[110%] rounded-full opacity-40 mix-blend-screen blur-3xl"
          style={{ background: profile.color.hex }}
        />
        <div aria-hidden className="scene-stars animate-twinkle absolute inset-0 -z-10" />
        <div className="flex items-center gap-3.5">
          <AgentOrb profile={profile} size={56} />
          <div className="min-w-0">
            <p className="text-xl leading-tight font-extrabold tracking-tight">{profile.name}</p>
            <p className="text-xs font-semibold" style={{ color: `color-mix(in oklab, ${profile.color.hex} 55%, white)` }}>
              {profile.role}
            </p>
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
        <p className="mt-3.5 text-[13px] font-medium text-white/75 italic">« {profile.tagline} »</p>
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

        {autopilotOn && worker && <WorkerLive worker={worker} />}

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
            Avec le pilote auto, Atlas établit le plan tout seul dès que ta zone et ta clé IA sont prêtes. Scout, Lynx, Plume et Chrono
            travaillent ensuite chacun de leur côté, sans attendre.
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

/* ---------- Pilote automatique : interrupteur, état en direct, journal ---------- */

function AutopilotSwitch({ on, working }: { on: boolean; working: number }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Pilote automatique"
      onClick={() => setAutopilot(!on)}
      className={cn(
        "group inline-flex h-11 items-center gap-3 rounded-xl border px-3 text-sm font-semibold transition-all",
        on ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200" : "bg-card text-muted-foreground",
      )}
    >
      <span className={cn("relative h-6 w-11 rounded-full transition-colors", on ? "bg-emerald-500" : "bg-muted-foreground/30")}>
        <span className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform", on && "translate-x-5")} />
      </span>
      <span className="flex items-center gap-1.5">
        <Power className="size-4" />
        Pilote auto
        {on && working > 0 && <Loader2 className="size-3.5 animate-spin" />}
      </span>
    </button>
  );
}

const WORKER_LABEL: Record<WorkerState["status"], { label: string; cls: string }> = {
  working: { label: "Au travail", cls: "bg-sky-500 text-white" },
  idle: { label: "En veille", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300" },
  paused: { label: "En pause", cls: "bg-muted text-muted-foreground" },
  off: { label: "Coupé", cls: "bg-muted text-muted-foreground" },
  blocked: { label: "Bloqué", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200" },
  error: { label: "Erreur", cls: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300" },
};

function WorkerLive({ worker }: { worker: WorkerState }) {
  const s = WORKER_LABEL[worker.status];
  return (
    <div className="space-y-1.5 rounded-2xl border bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">En direct</p>
        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", s.cls)}>{s.label}</span>
      </div>
      <p className="text-[13px] font-medium">{worker.message}</p>
      {worker.lastRun && <p className="text-[11px] text-muted-foreground">Dernier passage à {timeOf(worker.lastRun)}</p>}
    </div>
  );
}

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

function ActivityFeed({ log }: { log: AutopilotSnapshot["log"] }) {
  return (
    <section className="flex max-h-[560px] flex-col overflow-hidden rounded-3xl border bg-card shadow-soft">
      <div className="flex items-center gap-3 border-b px-5 py-4">
        <span className="grid size-9 place-items-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300">
          <Activity className="size-4" />
        </span>
        <div>
          <h2 className="text-[15px] font-bold">Activité en direct</h2>
          <p className="text-xs text-muted-foreground">Ce que tes agents ont fait aujourd&apos;hui</p>
        </div>
      </div>
      <ol className="flex-1 space-y-1 overflow-y-auto p-3">
        {log.length === 0 && <li className="px-2 py-8 text-center text-[13px] text-muted-foreground">Rien pour l&apos;instant. Les agents notent ici chaque action.</li>}
        {log.map((e) => {
          const a = agentProfile(e.agent);
          return (
            <li key={e.id} className="animate-fade-up flex gap-3 rounded-xl px-2 py-2 hover:bg-muted/50">
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", a.color.soft)}>
                <a.icon className={cn("size-4", a.color.text)} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[12px]">
                  <span className="font-bold">{a.name}</span> <span className="text-muted-foreground">· {timeOf(e.at)}</span>
                </p>
                <p className={cn("text-[13px]", e.tone === "error" && "text-red-600 dark:text-red-400")}>{e.text}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
