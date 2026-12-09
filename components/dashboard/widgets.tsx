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

function GoalBar({ pct }: { pct: number }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${Math.min(100, pct)}%` }} />
    </div>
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
  const items = [
    { href: "/prospects?appel=1", icon: Phone, value: calls, label: `appel${calls > 1 ? "s" : ""} à passer` },
    { href: "/emails?express=1", icon: Mail, value: drafts, label: `email${drafts > 1 ? "s" : ""} à valider` },
    { href: "/agenda", icon: CalendarClock, value: stats.callsThisWeek, label: `call${stats.callsThisWeek > 1 ? "s" : ""} cette semaine` },
    { href: "/agenda", icon: TriangleAlert, value: stats.overdueCount, label: `relance${stats.overdueCount > 1 ? "s" : ""} en retard`, alert: stats.overdueCount > 0 },
  ];

  return (
    <section className="rounded-lg border bg-card">
      <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">{formatDate(stats.today)}</p>
          <h1 className="mt-1.5 text-[26px] font-semibold tracking-tight">
            {greeting()}, {name}
          </h1>
          <p className="mt-1 text-[13px] text-muted-foreground">{motto(pct, stats.overdueCount)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/agents" className={cn(buttonVariants({ variant: "default" }), "gap-2")}>
            <Zap className="size-4" />
            Lancer ma journée
          </Link>
          <Link href="/prospects/nouveau" className={cn(buttonVariants({ variant: "outline" }), "gap-2")}>
            <Plus className="size-4" />
            Nouveau prospect
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 border-t lg:grid-cols-5">
        {items.map((c, i) => (
          <Link
            key={c.label}
            href={c.href}
            className={cn("group flex flex-col gap-1 px-6 py-4 transition-colors hover:bg-accent/40", i > 0 && "border-l", i === 2 && "max-lg:border-l-0 max-lg:border-t", i === 3 && "max-lg:border-t")}
          >
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
              <c.icon className={cn("size-3.5", c.alert && "text-red-500")} strokeWidth={1.75} />
              {c.label}
            </span>
            <span className={cn("text-2xl font-semibold tabular-nums", c.alert && "text-red-500")}>{c.value}</span>
          </Link>
        ))}
        <div className="col-span-2 flex flex-col justify-center gap-2 border-t px-6 py-4 lg:col-span-1 lg:border-t-0 lg:border-l">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">CA du mois</span>
            <span className="text-[11px] text-muted-foreground tabular-nums">{pct === null ? "objectif à définir" : `${pct} % de ${formatEUR(goal)}`}</span>
          </div>
          <span className="text-2xl font-semibold tabular-nums">{formatEUR(stats.revenueThisMonth)}</span>
          <GoalBar pct={pct ?? 0} />
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Indicateurs clés
// ---------------------------------------------------------------------------

const TONES = {
  orange: { tile: "text-muted-foreground", bar: "bg-primary" },
  violet: { tile: "text-muted-foreground", bar: "bg-primary" },
  sky: { tile: "text-muted-foreground", bar: "bg-primary" },
  emerald: { tile: "text-muted-foreground", bar: "bg-emerald-500" },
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
    <div className="flex flex-col rounded-lg border bg-card p-5" data-delay={delay}>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <span className={cn("grid size-6 place-items-center", t.tile)}>
          <Icon className="size-4" strokeWidth={1.75} />
        </span>
      </div>
      <p className="mt-2 text-[28px] leading-none font-semibold tracking-tight tabular-nums">{value}</p>
      <div className="mt-auto pt-4">
        {goal && pct !== null ? (
          <div className="space-y-1.5">
            <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Objectif ${label}`}>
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
    <section className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center justify-between border-b px-5 py-3">
        <p className="text-[13px] font-semibold">Équipe IA</p>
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
                  "grid size-8 shrink-0 place-items-center rounded-md border bg-background text-muted-foreground transition-colors group-hover:text-primary",
                )}
              >
                <a.icon className="size-4" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold">{a.name}</p>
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
            <Link key={s.key} href="/pipeline" className="group grid grid-cols-[130px_1fr_auto] items-center gap-4 py-0.5 sm:grid-cols-[160px_1fr_auto]">
              <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
                <span className={cn("size-2 shrink-0 rounded-full", c.dot)} />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="flex items-center gap-2.5">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary transition-[width] duration-700 group-hover:bg-primary/80"
                    style={{ width: `${Math.max(s.count ? 4 : 0, (s.count / max) * 100)}%`, transitionDelay: `${i * 60}ms` }}
                  />
                </span>
                <span className="w-5 text-right text-[12px] text-muted-foreground tabular-nums">{s.count}</span>
              </span>
              <span className="w-20 text-right text-[13px] font-semibold tabular-nums">{formatEUR(s.amount)}</span>
            </Link>
          );
        })}
        <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-4">
          {won && (
            <div className="rounded-md border px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"><span className="size-1.5 rounded-full bg-emerald-500" />{won.label}</p>
              <p className="text-lg font-semibold tabular-nums">
                {won.count} <span className="text-xs font-semibold text-muted-foreground">· {formatEUR(won.amount)}</span>
              </p>
            </div>
          )}
          {lost && (
            <div className="rounded-md border px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"><span className="size-1.5 rounded-full bg-muted-foreground/50" />{lost.label}</p>
              <p className="text-lg font-semibold tabular-nums">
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
    <Link href={href} className="group relative flex gap-3 rounded-lg py-2 pr-2 pl-1 transition-colors hover:bg-accent/60">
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

/** Lignes max dans « Aujourd'hui » : le reste est dans l'agenda. */
const TODAY_MAX = 8;

export function TodayCard({ stats }: { stats: DashboardStats }) {
  const empty = stats.followUps.length === 0 && stats.callsToday.length === 0;
  const calls = stats.callsToday.slice(0, TODAY_MAX);
  const follows = stats.followUps.slice(0, Math.max(0, TODAY_MAX - calls.length));
  const hidden = stats.callsToday.length + stats.followUps.length - calls.length - follows.length;
  return (
    <Card className="h-full">
      <CardHeader className="flex items-center justify-between">
        <CardTitle>Aujourd&apos;hui</CardTitle>
        <SectionLink href="/agenda">Agenda</SectionLink>
      </CardHeader>
      <CardContent>
        <div className="relative">
          <span aria-hidden className="absolute top-3 bottom-3 left-[12px] w-px bg-border" />
          {calls.map((p) => (
            <TimelineItem key={`c-${p.id}`} href={`/prospects/${p.id}`} dot="bg-amber-500" time={formatTime(p.next_call_at!)} title={`Call · ${p.company}`} sub={p.contact_name || undefined} />
          ))}
          {follows.map((p) => {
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
          {hidden > 0 && (
            <Link href="/agenda" className="relative ml-8 block py-1.5 text-[12px] font-medium text-primary hover:underline">
              + {hidden} autre{hidden > 1 ? "s" : ""} dans l&apos;agenda
            </Link>
          )}
          {empty && (
            <div className="relative rounded-lg bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
              Rien d&apos;urgent aujourd&apos;hui. Parfait pour prospecter ✨
            </div>
          )}
        </div>
        {stats.upcoming.length > 0 && (
          <div className="mt-4 border-t pt-3">
            <p className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Cette semaine</p>
            {stats.upcoming.slice(0, 6).map((p) => (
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
          <Link key={p.id} href={`/prospects/${p.id}`} className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13px] transition-colors hover:bg-accent/60">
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
      text: "Choisis tes secteurs : Scout fouille le registre officiel et te propose les PME les plus prometteuses.",
      href: "/recherche",
      cta: "Lancer Scout",
      tone: "bg-primary/10 text-primary",
      primary: true,
    },
    {
      icon: Upload,
      title: "Ou importe ta liste",
      text: "Un fichier CSV / Excel avec tes prospects existants, ou ajoute-les à la main.",
      href: "/prospects",
      cta: "Importer un CSV",
      tone: "bg-primary/10 text-primary",
    },
    {
      icon: Target,
      title: "Fixe tes objectifs du mois",
      text: "Signatures et CA visés : Atlas s'en sert pour organiser ta journée.",
      href: "/parametres",
      cta: "Définir les objectifs",
      tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {steps.map((s, i) => (
        <div key={s.title} className=" flex flex-col gap-4 rounded-lg border bg-card p-6" style={{ animationDelay: `${i * 80}ms` }}>
          <div className="flex items-center justify-between">
            <span className={cn("grid size-11 place-items-center rounded-lg", s.tone)}>
              <s.icon className="size-5" />
            </span>
            <span className="text-3xl font-semibold text-muted-foreground/20 tabular-nums">0{i + 1}</span>
          </div>
          <div>
            <p className="text-[15px] font-semibold">{s.title}</p>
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
