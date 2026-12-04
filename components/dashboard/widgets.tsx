import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarClock, Mail, Phone, Plus, Radar, Target, TriangleAlert, Upload, Zap } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { AGENTS, CHIEF } from "@/lib/agent/agents";
import { stageColor } from "@/lib/constants";
import { formatDate, formatEUR, formatTime, relativeDay } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DashboardStats } from "@/lib/stats";

function SectionLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
    >
      {children}
      <ArrowUpRight className="size-3" />
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Hero : salutation, priorités du jour, objectif du mois
// ---------------------------------------------------------------------------

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir";
}

function motto(pct: number | null, overdue: number) {
  if (overdue > 0) return "Commence par les relances en retard : chaque jour qui passe refroidit un prospect.";
  if (pct === null) return "Fixe-toi un objectif de CA dans les paramètres : ce qui se mesure progresse.";
  if (pct >= 100) return "Objectif du mois atteint. On vise plus haut ?";
  if (pct >= 60) return "Tu tiens le bon rythme. Encore quelques signatures et le mois est plié.";
  if (pct > 0) return "C'est lancé. Un appel de plus aujourd'hui, c'est un client de plus demain.";
  return "Nouveau mois, page blanche. Les agents sont prêts, à toi de jouer.";
}

function GoalRing({ pct }: { pct: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 110 110" className="size-28 -rotate-90 sm:size-32" aria-hidden>
      <circle cx="55" cy="55" r={r} fill="none" stroke="white" strokeOpacity={0.25} strokeWidth={10} />
      <circle
        cx="55"
        cy="55"
        r={r}
        fill="none"
        stroke="white"
        strokeWidth={10}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(100, pct) / 100)}
        style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(.2,.7,.2,1)" }}
      />
    </svg>
  );
}

export function HeroCard({
  name,
  stats,
  goal,
  calls,
  drafts,
}: {
  name: string;
  stats: DashboardStats;
  goal: number;
  calls: number;
  drafts: number;
}) {
  const pct = goal > 0 ? Math.round((stats.revenueThisMonth / goal) * 100) : null;
  const chips = [
    { href: "/prospects?appel=1", icon: Phone, label: `${calls} appel${calls > 1 ? "s" : ""} à passer`, show: true },
    { href: "/emails?express=1", icon: Mail, label: `${drafts} email${drafts > 1 ? "s" : ""} à valider`, show: true },
    { href: "/agenda", icon: TriangleAlert, label: `${stats.overdueCount} relance${stats.overdueCount > 1 ? "s" : ""} en retard`, show: stats.overdueCount > 0, alert: true },
    { href: "/agenda", icon: CalendarClock, label: `${stats.callsThisWeek} call${stats.callsThisWeek > 1 ? "s" : ""} cette semaine`, show: true },
  ].filter((c) => c.show);

  return (
    <section className="animate-fade-up relative overflow-hidden rounded-3xl bg-brand p-6 text-white shadow-[0_24px_60px_-24px_oklch(0.7_0.17_50/70%)] sm:p-8">
      <div aria-hidden className="absolute -top-24 -right-16 size-72 rounded-full bg-white/10 blur-2xl" />
      <div aria-hidden className="absolute -bottom-32 left-1/3 size-80 rounded-full bg-amber-200/20 blur-3xl" />
      <svg aria-hidden className="absolute right-0 bottom-0 h-full opacity-[0.12]" viewBox="0 0 200 200">
        <circle cx="200" cy="200" r="80" fill="none" stroke="white" strokeWidth="2" />
        <circle cx="200" cy="200" r="120" fill="none" stroke="white" strokeWidth="2" />
        <circle cx="200" cy="200" r="160" fill="none" stroke="white" strokeWidth="2" />
      </svg>

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-white/80 first-letter:uppercase">{formatDate(stats.today)}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">
            {greeting()} {name} 👋
          </h1>
          <p className="mt-2 text-[15px] text-white/90">{motto(pct, stats.overdueCount)}</p>

          <div className="mt-5 flex flex-wrap gap-2">
            {chips.map((c) => (
              <Link
                key={c.label}
                href={c.href}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold backdrop-blur transition-all hover:-translate-y-0.5",
                  c.alert ? "bg-red-500/90 text-white shadow-sm hover:bg-red-500" : "bg-white/20 hover:bg-white/30",
                )}
              >
                <c.icon className="size-3.5" />
                {c.label}
              </Link>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap gap-2">
            <Link
              href="/agents"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-orange-600 shadow-lg shadow-orange-900/20 transition-transform hover:-translate-y-0.5"
            >
              <Zap className="size-4" />
              Lancer ma journée
            </Link>
            <Link
              href="/prospects/nouveau"
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-semibold ring-1 ring-white/40 transition-colors hover:bg-white/25"
            >
              <Plus className="size-4" />
              Nouveau prospect
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-5 self-start rounded-2xl bg-white/15 p-4 ring-1 ring-white/25 backdrop-blur lg:self-auto">
          <div className="relative grid place-items-center">
            <GoalRing pct={pct ?? 0} />
            <div className="absolute text-center">
              <p className="text-2xl leading-none font-extrabold tabular-nums">{pct === null ? "—" : `${pct}%`}</p>
              <p className="mt-1 text-[10px] font-semibold tracking-wider text-white/80 uppercase">objectif</p>
            </div>
          </div>
          <div className="space-y-2 pr-2">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-white/75 uppercase">CA du mois</p>
              <p className="text-xl font-extrabold tabular-nums">{formatEUR(stats.revenueThisMonth)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-white/75 uppercase">Objectif</p>
              <p className="text-sm font-semibold tabular-nums">{goal > 0 ? formatEUR(goal) : "À définir"}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Indicateurs clés
// ---------------------------------------------------------------------------

const TONES = {
  orange: { tile: "bg-orange-100 text-orange-600 dark:bg-orange-500/20 dark:text-orange-300", bar: "bg-orange-500" },
  violet: { tile: "bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300", bar: "bg-violet-500" },
  sky: { tile: "bg-sky-100 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300", bar: "bg-sky-500" },
  emerald: { tile: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300", bar: "bg-emerald-500" },
} as const;

export function MetricCard({
  label,
  value,
  sub,
  goal,
  icon: Icon,
  tone,
  delay = 0,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  goal?: { current: number; target: number; format: (n: number) => string };
  icon: React.ElementType;
  tone: keyof typeof TONES;
  delay?: number;
}) {
  const t = TONES[tone];
  const pct = goal && goal.target > 0 ? Math.min(100, Math.round((goal.current / goal.target) * 100)) : null;
  return (
    <div className="animate-fade-up lift flex flex-col rounded-2xl border bg-card p-5 shadow-soft" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <span className={cn("grid size-9 place-items-center rounded-xl", t.tile)}>
          <Icon className="size-[18px]" />
        </span>
      </div>
      <p className="mt-2 text-[28px] leading-none font-extrabold tracking-tight tabular-nums">{value}</p>
      <div className="mt-auto pt-4">
        {goal && pct !== null ? (
          <div className="space-y-1.5">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Objectif ${label}`}>
              <div className={cn("h-full rounded-full transition-all duration-1000", t.bar)} style={{ width: `${pct}%` }} />
            </div>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              <span className="font-semibold text-foreground">{pct} %</span> de l&apos;objectif · {goal.format(goal.target)}
            </p>
          </div>
        ) : (
          sub && <p className="text-[11px] text-muted-foreground">{sub}</p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// L'équipe d'agents en un coup d'œil
// ---------------------------------------------------------------------------

export function TeamStrip({ values }: { values: Record<string, { value: number | string; label: string }> }) {
  const team = [CHIEF, ...AGENTS];
  return (
    <section className="animate-fade-up overflow-hidden rounded-2xl border bg-card shadow-soft" style={{ animationDelay: "200ms" }}>
      <div className="flex items-center justify-between border-b px-5 py-3">
        <p className="text-[13px] font-bold">Ton équipe IA</p>
        <SectionLink href="/agents">Centre de commande</SectionLink>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {team.map((a, i) => {
          const v = values[a.key];
          return (
            <Link
              key={a.key}
              href={a.key === "chef" ? "/agents" : a.href}
              className={cn("group flex items-center gap-3 px-5 py-4 transition-colors hover:bg-accent/50", i > 0 && "border-l")}
            >
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-xl transition-transform group-hover:scale-110",
                  a.key === "chef" ? "bg-brand text-white" : cn(a.color.soft, a.color.text),
                )}
              >
                <a.icon className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-bold">{a.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  <span className="font-semibold text-foreground tabular-nums">{v?.value}</span> {v?.label}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Pipeline par étape (entonnoir coloré)
// ---------------------------------------------------------------------------

export function PipelineCard({ stats }: { stats: DashboardStats }) {
  const open = stats.byStage.filter((s) => s.type === "open");
  const won = stats.byStage.find((s) => s.type === "won");
  const lost = stats.byStage.find((s) => s.type === "lost");
  const max = Math.max(1, ...open.map((s) => s.count));

  return (
    <Card className="h-full">
      <CardHeader className="flex items-center justify-between">
        <div>
          <CardTitle>Pipeline</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">{formatEUR(stats.pipelineValue)}</span> en cours ·{" "}
            {stats.active} opportunité{stats.active > 1 ? "s" : ""}
          </p>
        </div>
        <SectionLink href="/pipeline">Kanban</SectionLink>
      </CardHeader>
      <CardContent className="space-y-2.5">
        {open.map((s, i) => {
          const c = stageColor(s.color);
          return (
            <Link key={s.key} href="/pipeline" className="group grid grid-cols-[130px_1fr_auto] items-center gap-3 sm:grid-cols-[160px_1fr_auto]">
              <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
                <span className={cn("size-2 shrink-0 rounded-full", c.dot)} />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="h-7 overflow-hidden rounded-lg bg-muted/70">
                <span
                  className="flex h-full min-w-7 items-center justify-end rounded-lg px-2 text-[11px] font-bold text-white transition-all duration-700 group-hover:brightness-110"
                  style={{
                    width: `${Math.max(s.count ? 8 : 0, (s.count / max) * 100)}%`,
                    background: `linear-gradient(90deg, ${c.hex}aa, ${c.hex})`,
                    transitionDelay: `${i * 60}ms`,
                  }}
                >
                  {s.count > 0 && s.count}
                </span>
              </span>
              <span className="w-20 text-right text-[13px] font-semibold tabular-nums">{formatEUR(s.amount)}</span>
            </Link>
          );
        })}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-4">
          {won && (
            <div className="rounded-xl bg-emerald-50 px-3 py-2.5 dark:bg-emerald-500/10">
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">{won.label}</p>
              <p className="text-lg font-extrabold tabular-nums">
                {won.count} <span className="text-xs font-semibold text-muted-foreground">· {formatEUR(won.amount)}</span>
              </p>
            </div>
          )}
          {lost && (
            <div className="rounded-xl bg-muted/70 px-3 py-2.5">
              <p className="text-[11px] font-semibold text-muted-foreground">{lost.label}</p>
              <p className="text-lg font-extrabold tabular-nums">
                {lost.count} <span className="text-xs font-semibold text-muted-foreground">· {formatEUR(lost.amount)}</span>
              </p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Aujourd'hui (timeline)
// ---------------------------------------------------------------------------

function TimelineItem({
  href,
  dot,
  time,
  title,
  sub,
  late,
}: {
  href: string;
  dot: string;
  time: string;
  title: React.ReactNode;
  sub?: string;
  late?: boolean;
}) {
  return (
    <Link href={href} className="group relative flex gap-3 rounded-xl py-2 pr-2 pl-1 transition-colors hover:bg-accent/60">
      <span className="relative flex w-4 justify-center">
        <span className={cn("mt-1.5 size-2.5 rounded-full ring-4 ring-card", dot)} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold">{title}</p>
        {sub && <p className="truncate text-[11px] text-muted-foreground">{sub}</p>}
      </div>
      <span
        className={cn(
          "h-fit shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
          late ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300" : "bg-muted text-muted-foreground",
        )}
      >
        {time}
      </span>
    </Link>
  );
}

export function TodayCard({ stats }: { stats: DashboardStats }) {
  const empty = stats.followUps.length === 0 && stats.callsToday.length === 0;
  return (
    <Card className="h-full">
      <CardHeader className="flex items-center justify-between">
        <CardTitle>Aujourd&apos;hui</CardTitle>
        <SectionLink href="/agenda">Agenda</SectionLink>
      </CardHeader>
      <CardContent>
        <div className="relative">
          <span aria-hidden className="absolute top-3 bottom-3 left-[12px] w-px bg-border" />
          {stats.callsToday.map((p) => (
            <TimelineItem key={`c-${p.id}`} href={`/prospects/${p.id}`} dot="bg-amber-500" time={formatTime(p.next_call_at!)} title={`Call · ${p.company}`} sub={p.contact_name || undefined} />
          ))}
          {stats.followUps.map((p) => {
            const late = p.next_follow_up! < stats.today;
            return (
              <TimelineItem
                key={`f-${p.id}`}
                href={`/prospects/${p.id}`}
                dot={late ? "bg-red-500" : "bg-orange-500"}
                time={late ? formatDate(p.next_follow_up).split(" ").slice(0, 2).join(" ") : "Auj."}
                title={`Relancer ${p.company}`}
                sub={late ? "En retard" : p.contact_name || undefined}
                late={late}
              />
            );
          })}
          {empty && (
            <div className="relative rounded-xl bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
              Rien d&apos;urgent aujourd&apos;hui. Parfait pour prospecter ✨
            </div>
          )}
        </div>
        {stats.upcoming.length > 0 && (
          <div className="mt-4 border-t pt-3">
            <p className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Cette semaine</p>
            {stats.upcoming.map((p) => (
              <Link key={`u-${p.id}`} href={`/prospects/${p.id}`} className="flex items-center gap-3 rounded-lg px-1 py-1.5 text-[13px] hover:bg-accent/60">
                <span className="w-16 shrink-0 text-xs font-semibold text-primary first-letter:uppercase">{relativeDay(p.next_follow_up!, stats.today)}</span>
                <span className="min-w-0 flex-1 truncate">{p.company}</span>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Derniers prospects
// ---------------------------------------------------------------------------

export function RecentCard({ stats }: { stats: DashboardStats }) {
  return (
    <Card className="h-full gap-0 pb-2">
      <CardHeader className="flex items-center justify-between pb-3">
        <CardTitle>Derniers ajouts</CardTitle>
        <SectionLink href="/prospects">Tout voir</SectionLink>
      </CardHeader>
      <div className="px-2">
        {stats.recent.map((p) => (
          <Link key={p.id} href={`/prospects/${p.id}`} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] transition-colors hover:bg-accent/60">
            <InitialsAvatar name={p.company} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{p.company}</p>
              <p className="truncate text-[11px] text-muted-foreground">{[p.city, formatDate(p.created_at)].filter(Boolean).join(" · ")}</p>
            </div>
            <span className="shrink-0 text-[13px] font-semibold tabular-nums">{formatEUR(p.estimated_amount)}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Écran d'accueil (aucun prospect)
// ---------------------------------------------------------------------------

export function EmptyDashboard() {
  const steps = [
    {
      icon: Radar,
      title: "Laisse Scout trouver tes premiers prospects",
      text: "Choisis une zone et des secteurs : Scout fouille le registre officiel et te propose les PME les plus prometteuses.",
      href: "/recherche",
      cta: "Lancer Scout",
      tone: "bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300",
      primary: true,
    },
    {
      icon: Upload,
      title: "Ou importe ta liste",
      text: "Un fichier CSV / Excel avec tes prospects existants, ou ajoute-les à la main.",
      href: "/prospects",
      cta: "Importer un CSV",
      tone: "bg-sky-100 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300",
    },
    {
      icon: Target,
      title: "Fixe tes objectifs du mois",
      text: "Signatures et CA visés : Atlas s'en sert pour organiser ta journée.",
      href: "/parametres",
      cta: "Définir les objectifs",
      tone: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300",
    },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {steps.map((s, i) => (
        <div key={s.title} className="animate-fade-up lift flex flex-col gap-4 rounded-2xl border bg-card p-6 shadow-soft" style={{ animationDelay: `${i * 80}ms` }}>
          <div className="flex items-center justify-between">
            <span className={cn("grid size-11 place-items-center rounded-2xl", s.tone)}>
              <s.icon className="size-5" />
            </span>
            <span className="text-3xl font-extrabold text-muted-foreground/20 tabular-nums">0{i + 1}</span>
          </div>
          <div>
            <p className="text-[15px] font-bold">{s.title}</p>
            <p className="mt-1 text-[13px] text-muted-foreground">{s.text}</p>
          </div>
          <Link href={s.href} className={cn(buttonVariants({ variant: s.primary ? "brand" : "outline" }), "mt-auto w-fit")}>
            {s.cta}
            <ArrowRight />
          </Link>
        </div>
      ))}
    </div>
  );
}
