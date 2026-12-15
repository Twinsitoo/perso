"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ArrowUpDown, Bell, Download, Globe, Loader2, Mail, Phone, Plus, Search, Upload, X } from "lucide-react";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { LinkedinIcon } from "@/components/ui/linkedin-icon";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PRIORITIES, stageColor } from "@/lib/constants";
import { exportProspectsCSV, parseProspectsCSV } from "@/lib/csv";
import { formatDate, formatEUR, todayYMD } from "@/lib/format";
import { importProspects, setAsideDead } from "@/lib/store";
import { REACH_FILTERS, isDead, isMobile, reachOf, reachScore, type ReachFilter } from "@/lib/core/reach";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SECTOR_SHORT, TARGET_SECTORS, targetSectorOf } from "@/lib/core/score";
import { cn } from "@/lib/utils";
import type { Prospect, Settings } from "@/types/database";
import { PriorityBadge, StageBadge } from "./badges";
import { VerifyManagersButton } from "./verify-managers";

const PAGE_SIZE = 50;

/** Catégorie du prospect : un des secteurs ciblés (BTP, Garage…) ou « autre ». */
function categoryOf(p: Prospect): string {
  return targetSectorOf(p.sector) ?? "autre";
}

function categoryLabel(p: Prospect): string {
  const k = targetSectorOf(p.sector);
  return k ? SECTOR_SHORT[k] : p.sector || "—";
}

type SortKey = "reach" | "company" | "city" | "category" | "stage" | "estimated_amount" | "priority" | "next_follow_up" | "created_at";
const PRIORITY_RANK = { haute: 0, moyenne: 1, basse: 2 } as const;
type SortState = { key: SortKey; dir: "asc" | "desc" };

function SortHeader({
  k,
  sort,
  onSort,
  children,
  className,
}: {
  k: SortKey;
  sort: SortState;
  onSort: (k: SortKey) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = sort.key !== k ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={cn("px-3 py-3 text-left font-semibold", className)}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn("inline-flex items-center gap-1 hover:text-foreground", sort.key === k && "text-foreground")}
      >
        {children}
        <Icon className="size-3 opacity-60" />
      </button>
    </th>
  );
}

export function ProspectsTable({ prospects, settings }: { prospects: Prospect[]; settings: Settings }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  const [priority, setPriority] = useState("");
  const [source, setSource] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  // par défaut : seulement les fiches appelables (un numéro ET le nom du gérant)
  const [reach, setReach] = useState<ReachFilter>("ready");
  const [confirmDead, setConfirmDead] = useState(false);
  // par défaut : les portables (06/07) en premier, puis les fiches les plus complètes
  const [sort, setSort] = useState<SortState>({ key: "reach", dir: "desc" });
  const [importing, startImport] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const today = todayYMD();

  const stageIndex = useMemo(() => new Map(settings.stages.map((s, i) => [s.key, i])), [settings.stages]);
  // « Tous » masque les leads perdus (ils restent dans l'onglet de leur étape).
  const lostKeys = useMemo(() => new Set(settings.stages.filter((s) => s.type === "lost").map((s) => s.key)), [settings.stages]);
  const cities = useMemo(
    () => [...new Set(prospects.map((p) => p.city).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "fr")),
    [prospects],
  );
  const sources = useMemo(
    () => [...new Set([...settings.sources, ...(prospects.map((p) => p.source).filter(Boolean) as string[])])],
    [prospects, settings.sources],
  );

  // la frappe reste fluide : le filtrage suit juste derrière
  const dq = useDeferredValue(q);
  const reachTest = REACH_FILTERS.find((r) => r.key === reach)!.test;
  const rows = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    const filtered = prospects.filter((p) => {
      if (stage ? p.stage !== stage : lostKeys.has(p.stage)) return false;
      if (priority && p.priority !== priority) return false;
      if (source && p.source !== source) return false;
      if (city && p.city !== city) return false;
      if (category && categoryOf(p) !== category) return false;
      if (!reachTest(p)) return false;
      if (!needle) return true;
      return [p.company, p.contact_name, p.email, p.city, p.sector, p.needs]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle));
    });
    const dir = sort.dir === "asc" ? 1 : -1;
    return filtered.sort((a, b) => {
      let av: string | number, bv: string | number;
      switch (sort.key) {
        case "reach":
          av = reachScore(a);
          bv = reachScore(b);
          break;
        case "estimated_amount":
          av = a.estimated_amount;
          bv = b.estimated_amount;
          break;
        case "priority":
          av = PRIORITY_RANK[a.priority];
          bv = PRIORITY_RANK[b.priority];
          break;
        case "category":
          av = categoryLabel(a).toLowerCase();
          bv = categoryLabel(b).toLowerCase();
          break;
        case "stage":
          av = stageIndex.get(a.stage) ?? 99;
          bv = stageIndex.get(b.stage) ?? 99;
          break;
        case "next_follow_up":
          // Les prospects sans relance vont toujours à la fin.
          if (!a.next_follow_up && !b.next_follow_up) return 0;
          if (!a.next_follow_up) return 1;
          if (!b.next_follow_up) return -1;
          av = a.next_follow_up;
          bv = b.next_follow_up;
          break;
        default:
          av = String(a[sort.key] ?? "").toLowerCase();
          bv = String(b[sort.key] ?? "").toLowerCase();
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    });
  }, [prospects, dq, stage, priority, source, city, category, sort, stageIndex, lostKeys, reachTest]);
  const categoryCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of prospects) if (!lostKeys.has(p.stage)) m.set(categoryOf(p), (m.get(categoryOf(p)) ?? 0) + 1);
    return m;
  }, [prospects, lostKeys]);
  const reachCounts = useMemo(() => {
    const open = prospects.filter((p) => !lostKeys.has(p.stage));
    return new Map(REACH_FILTERS.map((r) => [r.key, open.filter(r.test).length]));
  }, [prospects, lostKeys]);
  const deadCount = useMemo(() => prospects.filter((p) => settings.stages.find((st) => st.key === p.stage)?.type === "open" && isDead(p)).length, [prospects, settings.stages]);

  // Pagination : 50 lignes à la fois ; on revient page 1 dès qu'un filtre ou le tri change
  const sig = JSON.stringify([q, stage, priority, source, city, category, sort, reach]);
  const [pageState, setPageState] = useState({ sig, page: 0 });
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = pageState.sig === sig ? Math.min(pageState.page, pages - 1) : 0;
  const visible = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const goTo = (n: number) => setPageState({ sig, page: Math.max(0, Math.min(pages - 1, n)) });

  const hasFilters = q || stage || priority || source || city || category || reach !== "ready";
  const stageCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of prospects) m.set(p.stage, (m.get(p.stage) ?? 0) + 1);
    return m;
  }, [prospects]);
  const total = rows.reduce((s, p) => s + p.estimated_amount, 0);

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "company" || key === "city" ? "asc" : "desc" }));
  }

  function onFile(file: File | undefined) {
    if (!file) return;
    startImport(async () => {
      try {
        const parsed = await parseProspectsCSV(file, settings.stages);
        const res = importProspects(parsed);
        if (res.ok) {
          const { count, skipped } = res.value;
          toast.success(`${count} prospect(s) importé(s)${skipped ? `, ${skipped} ligne(s) ignorée(s)` : ""}`);
        } else toast.error(res.error);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Import impossible");
      } finally {
        if (fileRef.current) fileRef.current.value = "";
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher une entreprise, un contact, un besoin…"
            className="pl-8"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <VerifyManagersButton prospects={prospects.filter((p) => settings.stages.find((st) => st.key === p.stage)?.type === "open")} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={importing}>
            {importing ? <Loader2 className="animate-spin" /> : <Upload />}
            Importer CSV
          </Button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          <Button variant="outline" onClick={() => exportProspectsCSV(rows, settings.stages)} disabled={rows.length === 0}>
            <Download />
            Exporter
          </Button>
          <Link href="/prospects/nouveau" className={buttonVariants()}>
            <Plus />
            Nouveau prospect
          </Link>
        </div>
      </div>

      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Filtrer par étape">
        <button
          type="button"
          role="tab"
          aria-selected={!stage}
          onClick={() => setStage("")}
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all",
            !stage ? "bg-foreground text-background" : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
          )}
        >
          Tous
          <span className="tabular-nums opacity-70">{prospects.filter((p) => !lostKeys.has(p.stage)).length}</span>
        </button>
        {settings.stages.map((s) => {
          const c = stageColor(s.color);
          const n = stageCounts.get(s.key) ?? 0;
          const on = stage === s.key;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setStage(on ? "" : s.key)}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all",
                on ? cn(c.badge, "ring-2 ring-current/30") : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
              )}
            >
              <span className={cn("size-2 rounded-full", c.dot)} />
              {s.label}
              <span className="tabular-nums opacity-70">{n}</span>
            </button>
          );
        })}
      </div>

      {deadCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-[13px]">
          <span>
            <span className="font-semibold text-red-500">{deadCount} fiche{deadCount > 1 ? "s" : ""} morte{deadCount > 1 ? "s" : ""}</span> en cours : sans numéro ou sans nom du gérant. Elles ne
            sortent jamais dans tes appels.
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setReach("dead")}>
              Les voir
            </Button>
            <Button variant="outline" size="sm" className="border-red-500/40 text-red-500 hover:bg-red-500/10" onClick={() => setConfirmDead(true)}>
              Les écarter
            </Button>
          </div>
        </div>
      )}
      <AlertDialog open={confirmDead} onOpenChange={setConfirmDead}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Écarter {deadCount} fiche{deadCount > 1 ? "s" : ""} morte{deadCount > 1 ? "s" : ""} ?</AlertDialogTitle>
            <AlertDialogDescription>
              Elles passent en « Perdu » avec le motif « Pas de téléphone » ou « Pas de nom du gérant ». Rien n&apos;est supprimé : tu les retrouves dans l&apos;étape Perdu et tu peux les
              remettre en cours si tu trouves le numéro.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const res = setAsideDead();
                if (res.ok) toast.success(`${res.value.count} fiche${res.value.count > 1 ? "s" : ""} écartée${res.value.count > 1 ? "s" : ""}`);
                else toast.error(res.error);
                setReach("ready");
              }}
            >
              Écarter
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <NativeSelect value={reach} onChange={(e) => setReach(e.target.value as ReachFilter)} className="col-span-2 sm:w-64" aria-label="Filtrer par moyens de contact">
          {REACH_FILTERS.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label} ({reachCounts.get(r.key) ?? 0})
            </option>
          ))}
        </NativeSelect>
        <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)} className="sm:w-48" aria-label="Filtrer par catégorie">
          <option value="">Toutes les catégories</option>
          {[...TARGET_SECTORS, "autre"].map((k) => (
            <option key={k} value={k}>
              {k === "autre" ? "Autres" : SECTOR_SHORT[k as keyof typeof SECTOR_SHORT]} ({categoryCounts.get(k) ?? 0})
            </option>
          ))}
        </NativeSelect>
        <NativeSelect value={priority} onChange={(e) => setPriority(e.target.value)} className="sm:w-40" aria-label="Filtrer par priorité">
          <option value="">Toutes priorités</option>
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect value={source} onChange={(e) => setSource(e.target.value)} className="sm:w-44" aria-label="Filtrer par source">
          <option value="">Toutes les sources</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect value={city} onChange={(e) => setCity(e.target.value)} className="sm:w-40" aria-label="Filtrer par ville">
          <option value="">Toutes les villes</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
        {hasFilters && (
          <Button
            variant="ghost"
            onClick={() => {
              setQ("");
              setStage("");
              setPriority("");
              setSource("");
              setCity("");
              setCategory("");
              setReach("ready");
            }}
          >
            <X />
            Réinitialiser
          </Button>
        )}
        <p className="col-span-2 text-xs text-muted-foreground sm:ml-auto">
          <span className="font-semibold text-foreground">{rows.length}</span> prospect{rows.length > 1 ? "s" : ""} ·{" "}
          <span className="font-semibold text-foreground">{formatEUR(total)}</span>
        </p>
      </div>

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="border-b bg-accent/50 text-[11px] tracking-wide text-muted-foreground uppercase">
              <tr>
                <SortHeader sort={sort} onSort={toggleSort} k="company" className="pl-5">Entreprise</SortHeader>
                <SortHeader sort={sort} onSort={toggleSort} k="reach">Joignable</SortHeader>
                <SortHeader sort={sort} onSort={toggleSort} k="category">Catégorie</SortHeader>
                <SortHeader sort={sort} onSort={toggleSort} k="city">Ville</SortHeader>
                <SortHeader sort={sort} onSort={toggleSort} k="stage">Étape</SortHeader>
                <SortHeader sort={sort} onSort={toggleSort} k="estimated_amount" className="text-right">Montant</SortHeader>
                <SortHeader sort={sort} onSort={toggleSort} k="priority">Priorité</SortHeader>
                <SortHeader sort={sort} onSort={toggleSort} k="next_follow_up">Relance</SortHeader>
                <th className="px-3 py-3 text-left font-semibold">Source</th>
                <SortHeader sort={sort} onSort={toggleSort} k="created_at">Ajouté</SortHeader>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => {
                const type = settings.stages.find((s) => s.key === p.stage)?.type ?? "open";
                const overdue = type === "open" && p.next_follow_up && p.next_follow_up < today;
                const dueToday = type === "open" && p.next_follow_up === today;
                return (
                  <tr
                    key={p.id}
                    onClick={() => router.push(`/prospects/${p.id}`)}
                    className="group cursor-pointer border-b transition-colors last:border-0 hover:bg-accent/40"
                  >
                    <td className="py-3 pr-3 pl-5">
                      <div className="flex min-w-[240px] items-center gap-3">
                        <InitialsAvatar name={p.company} />
                        <div className="min-w-0">
                          <Link href={`/prospects/${p.id}`} className="font-semibold group-hover:text-primary" onClick={(e) => e.stopPropagation()}>
                            {p.company}
                          </Link>
                          <p className="truncate text-xs text-muted-foreground">{[p.contact_name, p.sector].filter(Boolean).join(" · ") || "—"}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <ReachChips prospect={p} />
                      <div className="mt-1.5 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <ContactIcon href={p.phone ? `tel:${p.phone.replace(/\s/g, "")}` : null} label={p.phone} tone="bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          <Phone className="size-3.5" />
                        </ContactIcon>
                        <ContactIcon href={p.email ? `mailto:${p.email}` : null} label={p.email} tone="bg-primary/10 text-primary">
                          <Mail className="size-3.5" />
                        </ContactIcon>
                        <ContactIcon href={p.linkedin_url} label="LinkedIn" tone="bg-primary/10 text-primary" external>
                          <LinkedinIcon className="size-3.5" />
                        </ContactIcon>
                        <ContactIcon href={p.website} label={p.website} tone="bg-primary/10 text-primary" external>
                          <Globe className="size-3.5" />
                        </ContactIcon>
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{categoryLabel(p)}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{p.city ?? "—"}</td>
                    <td className="px-3 py-3">
                      <StageBadge stage={p.stage} stages={settings.stages} />
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatEUR(p.estimated_amount)}</td>
                    <td className="px-3 py-3">
                      <PriorityBadge priority={p.priority} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      {p.next_follow_up ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            overdue
                              ? "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300"
                              : dueToday
                                ? "bg-primary/10 text-primary"
                                : "text-muted-foreground",
                          )}
                        >
                          {(overdue || dueToday) && <Bell className="size-3" />}
                          {formatDate(p.next_follow_up)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{p.source ?? "—"}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{formatDate(p.created_at)}</td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-16 text-center text-muted-foreground">
                    {prospects.length === 0 ? (
                      <>
                        Aucun prospect pour l&apos;instant.{" "}
                        <Link href="/prospects/nouveau" className="text-primary hover:underline">
                          Ajoute le premier
                        </Link>{" "}
                        ou charge les données de démo dans les Paramètres.
                      </>
                    ) : (
                      "Aucun résultat avec ces filtres."
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t px-5 py-3 text-[13px]">
            <span className="text-muted-foreground tabular-nums">
              {page * PAGE_SIZE + 1}–{Math.min(rows.length, (page + 1) * PAGE_SIZE)} sur {rows.length}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => goTo(page - 1)}>
                Précédent
              </Button>
              <span className="tabular-nums text-muted-foreground">
                Page {page + 1} / {pages}
              </span>
              <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => goTo(page + 1)}>
                Suivant
              </Button>
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Import CSV : colonnes reconnues : Entreprise (obligatoire), Contact, Poste, Email, Téléphone, LinkedIn, Site web, Ville, Secteur,
        Source, Étape, Montant estimé, Priorité, Prochaine relance, Besoins. Séparateur « , » ou « ; ».
      </p>
    </div>
  );
}

/** Les 4 moyens de joindre le gérant, en un coup d'œil : vert = on l'a, rouge = bloquant, gris = bonus manquant. */
function ReachChips({ prospect }: { prospect: Prospect }) {
  const r = reachOf(prospect);
  const chip = (ok: boolean, label: string, blocking: boolean) => (
    <span
      className={cn(
        "rounded px-1.5 py-0.5 text-[10px] font-semibold",
        ok ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : blocking ? "bg-red-500/10 text-red-500 line-through" : "bg-muted text-muted-foreground/60",
      )}
    >
      {label}
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-1">
      {isMobile(prospect.phone) ? (
        <span className="rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white" title="Portable : le gérant en direct">
          06
        </span>
      ) : (
        chip(r.phone, "Tél", true)
      )}
      {chip(r.manager, "Gérant", true)}
      {chip(r.email, "Email", false)}
      {chip(r.linkedin, "LinkedIn", false)}
    </div>
  );
}

function ContactIcon({
  href,
  label,
  tone,
  external,
  children,
}: {
  href: string | null;
  label: string | null;
  tone: string;
  external?: boolean;
  children: React.ReactNode;
}) {
  if (!href) return <span className="grid size-7 place-items-center rounded-lg bg-muted/60 text-muted-foreground/30">{children}</span>;
  return (
    <a
      href={href}
      title={label ?? undefined}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
      className={cn("grid size-7 place-items-center rounded-lg transition-transform", tone)}
    >
      {children}
    </a>
  );
}
