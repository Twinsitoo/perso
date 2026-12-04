"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, CalendarDays, Columns3, LayoutDashboard, Mail, Radar, Settings, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";

export type NavCounts = { overdue: number; drafts: number; calls: number };

type Item = { href: string; label: string; icon: React.ElementType; badge?: keyof NavCounts };

export const NAV_GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Pilotage",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/agents", label: "Agents", icon: Bot },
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
  drafts: { cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200", title: "Brouillons à valider" },
  calls: { cls: "bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-200", title: "Appels à passer" },
};

function NavItem({ item, active, count, onNavigate }: { item: Item; active: boolean; count: number; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={cn(
        "group relative flex h-9 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-all",
        active
          ? "bg-brand text-white shadow-[0_6px_16px_-6px_oklch(0.66_0.21_38/70%)]"
          : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon className={cn("size-[17px] transition-transform group-hover:scale-110", !active && "text-sidebar-foreground/50 group-hover:text-primary")} strokeWidth={2} />
      {item.label}
      {item.badge && count > 0 && (
        <span
          className={cn(
            "ml-auto grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10px] font-bold tabular-nums",
            active ? "bg-white/25 text-white" : BADGE_STYLE[item.badge].cls,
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
    <nav className="flex flex-col gap-5">
      {NAV_GROUPS.map((g) => (
        <div key={g.title} className="flex flex-col gap-1">
          <p className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground/80 uppercase">{g.title}</p>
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
  return (
    <div className="space-y-3">
      <NavItem item={{ href: "/parametres", label: "Paramètres", icon: Settings }} active={pathname.startsWith("/parametres")} count={0} onNavigate={onNavigate} />
      <div className="flex items-center justify-between gap-2 rounded-xl bg-sidebar-accent/60 px-3 py-2">
        <Link
          href="/parametres#sauvegarde"
          onClick={onNavigate}
          className="truncate text-[11px] text-muted-foreground hover:text-foreground"
          title="Données enregistrées dans ce navigateur. Sauvegarde dans Paramètres."
        >
          Données locales · Sauvegarde
        </Link>
        <ThemeToggle />
      </div>
    </div>
  );
}

export function Sidebar({ counts }: { counts: NavCounts }) {
  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-7 border-r border-sidebar-border bg-sidebar px-3.5 py-5 text-sidebar-foreground md:flex">
      <Logo className="px-1.5" />
      <NavLinks counts={counts} />
      <div className="mt-auto">
        <SidebarFooter />
      </div>
    </aside>
  );
}
