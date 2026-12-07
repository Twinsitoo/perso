"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, CalendarDays, Cloud, CloudOff, Columns3, LayoutDashboard, Mail, Radar, Settings, Users } from "lucide-react";
import { useSync } from "@/lib/sync";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";

export type NavCounts = { overdue: number; drafts: number; calls: number; working: number };

type Item = { href: string; label: string; icon: React.ElementType; badge?: keyof NavCounts };

export const NAV_GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Pilotage",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/agents", label: "Agents", icon: Bot, badge: "working" },
    ],
  },
  {
    title: "Ventes",
    items: [
      { href: "/pipeline", label: "Pipeline", icon: Columns3 },
      { href: "/prospects", label: "Prospects", icon: Users, badge: "calls" },
      { href: "/agenda", label: "Agenda", icon: CalendarDays, badge: "overdue" },
    ],
  },
  {
    title: "Agents IA",
    items: [
      { href: "/recherche", label: "Prospection", icon: Radar },
      { href: "/emails", label: "Emails", icon: Mail, badge: "drafts" },
    ],
  },
];

const BADGE_STYLE: Record<keyof NavCounts, { cls: string; title: string }> = {
  overdue: { cls: "bg-red-500 text-white", title: "Relances en retard" },
  drafts: { cls: "bg-secondary text-secondary-foreground", title: "Brouillons à valider" },
  calls: { cls: "bg-primary/15 text-primary", title: "Appels à passer" },
  working: { cls: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400", title: "Agents au travail" },
};

function NavItem({ item, active, count, onNavigate }: { item: Item; active: boolean; count: number; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={cn(
        "group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:-left-3.5 before:w-0.5 before:rounded-full before:bg-primary"
          : "text-sidebar-foreground/60 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
      )}
    >
      <Icon className={cn("size-4", active ? "text-primary" : "text-sidebar-foreground/45 group-hover:text-sidebar-foreground/80")} strokeWidth={1.75} />
      {item.label}
      {item.badge === "working" && count > 0 && (
        <span className="relative ml-auto flex size-1.5" title="Agents au travail">
          
          <span className="relative size-1.5 rounded-full bg-emerald-500" />
        </span>
      )}
      {item.badge && item.badge !== "working" && count > 0 && (
        <span
          className={cn(
            "ml-auto grid h-[18px] min-w-[18px] place-items-center rounded px-1 text-[10px] font-semibold tabular-nums",
            BADGE_STYLE[item.badge].cls,
          )}
          title={BADGE_STYLE[item.badge].title}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

export function NavLinks({ onNavigate, counts }: { onNavigate?: () => void; counts: NavCounts }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-6">
      {NAV_GROUPS.map((g) => (
        <div key={g.title} className="flex flex-col gap-1">
          <p className="px-2.5 pb-1 text-[10px] font-medium tracking-[0.12em] text-muted-foreground/70 uppercase">{g.title}</p>
          {g.items.map((item) => (
            <NavItem
              key={item.href}
              item={item}
              active={item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)}
              count={item.badge ? counts[item.badge] : 0}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

export function SidebarFooter({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const sync = useSync();
  const cloud = sync.mode === "cloud";
  const trouble = cloud && (sync.status === "error" || sync.status === "locked");
  return (
    <div className="space-y-3">
      <NavItem item={{ href: "/parametres", label: "Paramètres", icon: Settings }} active={pathname.startsWith("/parametres")} count={0} onNavigate={onNavigate} />
      <ThemeToggle />
      <Link
        href={cloud ? "/parametres#cloud" : "/parametres#sauvegarde"}
        onClick={onNavigate}
        className={cn("flex items-center gap-1.5 truncate px-2.5 text-[11px] text-muted-foreground hover:text-foreground", trouble && "text-amber-500")}
        title={cloud ? "Données dans ta base Supabase, partagées entre tes appareils et les agents." : "Données enregistrées dans ce navigateur. Sauvegarde dans Paramètres."}
      >
        {cloud ? (
          <>
            {trouble ? <CloudOff className="size-3" /> : <Cloud className="size-3" />}
            {trouble ? "Synchro en pause" : "Base partagée · Supabase"}
          </>
        ) : (
          "Données locales · Sauvegarde"
        )}
      </Link>
    </div>
  );
}

export function Sidebar({ counts }: { counts: NavCounts }) {
  return (
    <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col gap-8 border-r border-sidebar-border bg-sidebar px-3.5 py-5 text-sidebar-foreground md:flex">
      <Logo className="px-1.5" />
      <NavLinks counts={counts} />
      <div className="mt-auto">
        <SidebarFooter />
      </div>
    </aside>
  );
}
