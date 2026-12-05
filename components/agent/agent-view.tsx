"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  Phone,
  Plus,
  Lightbulb,
  Radar,
  ScanSearch,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserRound,
} from "lucide-react";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { LinkedinIcon } from "@/components/ui/linkedin-icon";
import { PageHeader } from "@/components/layout/page-header";
import { postJSON } from "@/lib/agent/client";
import { SECTORS, SIZES } from "@/lib/agent/sectors";
import type { Company, SearchResponse } from "@/lib/agent/types";
import { formatEUR } from "@/lib/format";
import { addCompaniesAsProspects, agentSettings, saveAgentSettings } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Prospect, Settings } from "@/types/database";

const SESSION_KEY = "ronyia:agent:last";

type Query = { secteur: string; q: string; departement: string; code_postal: string; tailles: string[] };
type Saved = { query: Query; result: SearchResponse };

function readSaved(): Saved | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

function writeSaved(s: Saved) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    // stockage indisponible : les résultats restent affichés jusqu'au changement de page
  }
}

export function AgentView({ settings, prospects }: { settings: Settings; prospects: Prospect[] }) {
  const agent = agentSettings(settings);
  const [saved] = useState(readSaved);

  const [query, setQuery] = useState<Query>(
    saved?.query ?? {
      secteur: agent.sectors[0] ?? SECTORS[0].key,
      q: "",
      departement: agent.departement,
      code_postal: agent.postal_code,
      tailles: agent.sizes,
    },
  );
  const [result, setResult] = useState<SearchResponse | null>(saved?.result ?? null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [enriching, setEnriching] = useState<Set<string>>(new Set());
  const [sortByScore, setSortByScore] = useState(true);

  const known = useMemo(() => {
    const sirens = new Set(prospects.map((p) => p.siren).filter(Boolean) as string[]);
    const names = new Set(prospects.map((p) => p.company.trim().toLowerCase()));
    return (c: Company) => sirens.has(c.siren) || names.has(c.name.trim().toLowerCase());
  }, [prospects]);

  const companies = useMemo(() => {
    const list = result?.companies ?? [];
    if (!sortByScore || !list.some((c) => c.score != null)) return list;
    return [...list].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }, [result, sortByScore]);

  function setCompanies(fn: (list: Company[]) => Company[]) {
    setResult((r) => {
      if (!r) return r;
      const next = { ...r, companies: fn(r.companies) };
      writeSaved({ query, result: next });
      return next;
    });
  }

  async function search(page = 1) {
    const dep = query.departement.trim().toUpperCase();
    const cp = query.code_postal.trim();
    if (!dep && !cp) {
      toast.error("Indique un département ou un code postal.");
      return;
    }
    setSearching(true);
    try {
      const params = new URLSearchParams({
        secteur: query.secteur,
        q: query.q,
        departement: dep,
        code_postal: cp,
        tailles: query.tailles.join(","),
        page: String(page),
      });
      const res = await fetch(`/api/entreprises?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Recherche impossible.");
      const data = json as SearchResponse;
      setResult(data);
      setSelected(new Set());
      writeSaved({ query, result: data });
      // Mémorise la zone pour la prochaine fois
      if (dep !== agent.departement || cp !== agent.postal_code) saveAgentSettings({ departement: dep, postal_code: cp });
      if (data.companies.length === 0) toast.info("Aucune entreprise trouvée avec ces critères.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Recherche impossible.");
    } finally {
      setSearching(false);
    }
  }

  async function analyse() {
    if (!result?.companies.length) return;
    setAnalysing(true);
    try {
      const { analyses } = await postJSON<{ analyses: { siren: string; score: number; reason: string; idea: string; hook: string }[] }>(
        "/api/agent/analyser",
        { companies: result.companies, offer: agent.offer },
        agent.access_code,
      );
      const bySiren = new Map(analyses.map((a) => [a.siren, a]));
      setCompanies((list) => list.map((c) => ({ ...c, ...(bySiren.get(c.siren) ?? {}) })));
      setSortByScore(true);
      toast.success(`${analyses.length} entreprises analysées`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Analyse impossible.");
    } finally {
      setAnalysing(false);
    }
  }

  async function enrich(list: Company[]) {
    const todo = list.filter((c) => !c.website && !c.phone && !enriching.has(c.siren)).slice(0, 10);
    if (!todo.length) return;
    setEnriching((s) => new Set([...s, ...todo.map((c) => c.siren)]));
    let found = 0;
    // 5 recherches en parallèle
    const queue = [...todo];
    async function worker() {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const company = c;
        try {
          const { enrichment } = await postJSON<{ enrichment: Partial<Company> }>("/api/agent/enrichir", { company }, agent.access_code);
          setCompanies((all) => all.map((x) => (x.siren === company.siren ? { ...x, ...enrichment } : x)));
          if (enrichment.website || enrichment.phone || enrichment.email) found++;
        } catch (e) {
          toast.error(`${company.name} : ${e instanceof Error ? e.message : "échec"}`);
        } finally {
          setEnriching((s) => {
            const n = new Set(s);
            n.delete(company.siren);
            return n;
          });
        }
      }
    }
    await Promise.all(Array.from({ length: 5 }, () => worker()));
    if (todo.length > 1) toast.success(`Coordonnées trouvées pour ${found} entreprise${found > 1 ? "s" : ""} sur ${todo.length}`);
  }

  function addToPipeline(list: Company[]) {
    const res = addCompaniesAsProspects(list);
    if (!res.ok) return toast.error(res.error);
    const { count, duplicates } = res.value;
    toast.success(
      `${count} prospect${count > 1 ? "s" : ""} ajouté${count > 1 ? "s" : ""} au pipeline${duplicates ? ` · ${duplicates} déjà présent${duplicates > 1 ? "s" : ""}` : ""}`,
    );
    setSelected(new Set());
  }

  const chosen = companies.filter((c) => selected.has(c.siren));
  const allSelected = companies.length > 0 && companies.every((c) => selected.has(c.siren));
  const analysed = companies.some((c) => c.score != null);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Radar}
        eyebrow="Scout · Prospection"
        title="Trouve tes prochains clients"
        description="Scout fouille le registre officiel des PME de ta zone, les note selon ton offre et écrit l'accroche. Lynx va chercher leurs coordonnées."
        actions={
          <Link href="/parametres#agent" className={buttonVariants({ variant: "outline" })}>
            <SlidersHorizontal />
            Réglages des agents
          </Link>
        }
      />

      {/* Critères */}
      <form
        className="animate-fade-up relative overflow-hidden rounded-3xl border bg-card p-5 shadow-soft sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          search(1);
        }}
      >
        <div aria-hidden className="absolute -top-20 -right-20 size-64 rounded-full bg-violet-200/40 blur-3xl dark:bg-violet-500/15" />
        <div aria-hidden className="absolute -bottom-24 left-10 size-56 rounded-full bg-orange-200/40 blur-3xl dark:bg-orange-500/10" />
        <div className="relative grid gap-4 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_0.6fr_0.7fr]">
          <div className="space-y-1.5">
            <Label htmlFor="ag-sector">Secteur</Label>
            <NativeSelect id="ag-sector" className="h-11" value={query.secteur} onChange={(e) => setQuery({ ...query, secteur: e.target.value })}>
              {SECTORS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
              <option value="">Tous secteurs (mot-clé obligatoire)</option>
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-q">Mot-clé (facultatif)</Label>
            <Input id="ag-q" className="h-11" placeholder="ex. plombier, pizzeria…" value={query.q} onChange={(e) => setQuery({ ...query, q: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-dep">Département</Label>
            <Input
              id="ag-dep"
              className="h-11"
              placeholder="ex. 69"
              maxLength={3}
              value={query.departement}
              onChange={(e) => setQuery({ ...query, departement: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-cp">Code postal</Label>
            <Input
              id="ag-cp"
              className="h-11"
              placeholder="facultatif"
              inputMode="numeric"
              maxLength={5}
              value={query.code_postal}
              onChange={(e) => setQuery({ ...query, code_postal: e.target.value })}
            />
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3 md:col-span-2 xl:col-span-4">
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Taille</p>
              <div className="flex flex-wrap gap-1.5">
                {SIZES.map((s) => {
                  const on = query.tailles.includes(s.key);
                  return (
                    <button
                      key={s.key}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setQuery({ ...query, tailles: on ? query.tailles.filter((t) => t !== s.key) : [...query.tailles, s.key] })
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all",
                        on
                          ? "bg-violet-500 text-white shadow-[0_6px_14px_-6px_rgb(139_92_246/70%)]"
                          : "bg-muted text-muted-foreground hover:bg-violet-100 hover:text-violet-700 dark:hover:bg-violet-500/20 dark:hover:text-violet-200",
                      )}
                    >
                      {on && <Check className="size-3" strokeWidth={3} />}
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <Button type="submit" variant="brand" size="lg" disabled={searching} className="min-w-44">
              {searching ? <Loader2 className="animate-spin" /> : <Search />}
              {searching ? "Scout fouille…" : "Lancer Scout"}
            </Button>
          </div>
        </div>
      </form>

      {!result && !searching && <ScoutIdle />}
      {searching && !result && <ScoutIdle searching />}

      {result && (
        <>
          {/* Barre d'actions */}
          <div className="sticky top-14 z-30 flex flex-col gap-3 rounded-2xl border bg-card/90 px-4 py-3 shadow-soft backdrop-blur md:top-3 lg:flex-row lg:items-center lg:justify-between">
            <label className="flex items-center gap-3 text-[13px] text-muted-foreground">
              <input
                type="checkbox"
                aria-label="Tout sélectionner"
                className="size-4 accent-primary"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(companies.map((c) => c.siren)))}
              />
              <span>
                <span className="font-bold text-foreground tabular-nums">{result.total.toLocaleString("fr-FR")}</span> entreprises · page{" "}
                {result.page}/{Math.max(1, result.total_pages)}
                {result.excluded > 0 && <> · {result.excluded} exclue{result.excluded > 1 ? "s" : ""} (opposition à la prospection)</>}
                {chosen.length > 0 && (
                  <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                    {chosen.length} sélectionnée{chosen.length > 1 ? "s" : ""}
                  </span>
                )}
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="border-violet-200 text-violet-700 hover:bg-violet-50 dark:border-violet-500/30 dark:text-violet-200 dark:hover:bg-violet-500/10"
                disabled={!result.ai_enabled || analysing || !companies.length}
                onClick={analyse}
              >
                {analysing ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {analysing ? "Scout analyse…" : analysed ? "Ré-analyser" : "Scout : noter les entreprises"}
              </Button>
              <Button
                variant="outline"
                className="border-sky-200 text-sky-700 hover:bg-sky-50 dark:border-sky-500/30 dark:text-sky-200 dark:hover:bg-sky-500/10"
                disabled={!result.ai_enabled || !chosen.length || enriching.size > 0}
                onClick={() => enrich(chosen)}
              >
                {enriching.size > 0 ? <Loader2 className="animate-spin" /> : <ScanSearch />}
                Lynx : coordonnées{chosen.length ? ` (${Math.min(10, chosen.length)})` : ""}
              </Button>
              <Button variant="brand" disabled={!chosen.length} onClick={() => addToPipeline(chosen)}>
                <Plus />
                Ajouter au pipeline{chosen.length ? ` (${chosen.length})` : ""}
              </Button>
            </div>
          </div>

          {!result.ai_enabled && (
            <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
              L&apos;IA n&apos;est pas encore branchée : la recherche fonctionne, mais Scout et Lynx demandent une clé API Claude (variable{" "}
              <code className="font-semibold">ANTHROPIC_API_KEY</code>, voir le README).
            </p>
          )}

          {/* Résultats */}
          {companies.length === 0 ? (
            <p className="rounded-2xl border bg-card px-5 py-10 text-center text-[13px] text-muted-foreground">Aucune entreprise sur cette page.</p>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {companies.map((c, i) => (
                <CompanyCard
                  key={c.siren}
                  company={c}
                  index={i}
                  checked={selected.has(c.siren)}
                  inPipeline={known(c)}
                  enriching={enriching.has(c.siren)}
                  aiEnabled={result.ai_enabled}
                  onToggle={() =>
                    setSelected((s) => {
                      const n = new Set(s);
                      if (n.has(c.siren)) n.delete(c.siren);
                      else n.add(c.siren);
                      return n;
                    })
                  }
                  onEnrich={() => enrich([c])}
                  onAdd={() => addToPipeline([c])}
                />
              ))}
            </div>
          )}

          {result.total_pages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <Button variant="outline" disabled={searching || result.page <= 1} onClick={() => search(result.page - 1)}>
                <ChevronLeft />
                Précédente
              </Button>
              <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold tabular-nums">
                {result.page} / {result.total_pages}
              </span>
              <Button variant="outline" disabled={searching || result.page >= result.total_pages} onClick={() => search(result.page + 1)}>
                Suivante
                <ChevronRight />
              </Button>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            Source : registre officiel SIRENE (API Recherche d&apos;entreprises, data.gouv.fr). Les entreprises ayant refusé la
            prospection commerciale sont écartées. Coordonnées : uniquement des informations professionnelles publiques. Pense à proposer
            un moyen de se désinscrire dans tes messages (RGPD).
          </p>
        </>
      )}
    </div>
  );
}

/** État d'attente : le radar de Scout. */
function ScoutIdle({ searching = false }: { searching?: boolean }) {
  return (
    <div className="animate-fade-up grid place-items-center gap-5 rounded-3xl border border-dashed bg-card/60 px-6 py-14 text-center">
      <div className="relative grid size-32 place-items-center">
        <span className="animate-pulse-ring absolute inset-0 rounded-full bg-violet-400/30" />
        <span className="animate-pulse-ring absolute inset-0 rounded-full bg-orange-300/30 [animation-delay:1.2s]" />
        <span className="absolute inset-3 rounded-full border-2 border-dashed border-violet-300/60 dark:border-violet-500/40" />
        <span className={cn("absolute inset-3 rounded-full", searching ? "animate-spin" : "animate-spin-slow")}>
          <span className="absolute top-0 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-violet-500" />
        </span>
        <span className="grid size-16 place-items-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lift">
          <Radar className="size-8" />
        </span>
      </div>
      <div>
        <p className="text-base font-bold">{searching ? "Scout fouille le registre…" : "Scout est prêt à partir en chasse"}</p>
        <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
          {searching
            ? "Il récupère les PME actives de ta zone, avec leurs dirigeants et leurs chiffres."
            : "Choisis un secteur et ta zone, puis lance Scout. Il te ramène les PME actives, les note de 0 à 100 et te propose l'accroche parfaite."}
        </p>
      </div>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  const color = score >= 75 ? "#10b981" : score >= 55 ? "#f97316" : score >= 35 ? "#f59e0b" : "#94a3b8";
  return (
    <span className="relative grid size-12 shrink-0 place-items-center" title="Potentiel estimé par Scout">
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="currentColor" className="text-muted" strokeWidth={4} />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
          style={{ transition: "stroke-dashoffset 1s cubic-bezier(.2,.7,.2,1)" }}
        />
      </svg>
      <span className="text-[13px] font-extrabold tabular-nums">{score}</span>
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-violet-700 hover:bg-white dark:bg-white/10 dark:text-violet-200"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error("Copie impossible");
        }
      }}
    >
      {done ? <Check className="size-3" /> : <Copy className="size-3" />}
      {done ? "Copié" : "Copier"}
    </button>
  );
}

function ContactChip({ href, icon: Icon, tone, children }: { href: string; icon: React.ElementType; tone: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel="noreferrer"
      className={cn("inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2.5 py-1 text-[11px] font-semibold transition-transform hover:-translate-y-0.5", tone)}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">{children}</span>
    </a>
  );
}

function CompanyCard({
  company: c,
  index,
  checked,
  inPipeline,
  enriching,
  aiEnabled,
  onToggle,
  onEnrich,
  onAdd,
}: {
  company: Company;
  index: number;
  checked: boolean;
  inPipeline: boolean;
  enriching: boolean;
  aiEnabled: boolean;
  onToggle: () => void;
  onEnrich: () => void;
  onAdd: () => void;
}) {
  const facts = [c.activity, c.city, c.headcount, c.revenue ? `CA ${c.revenue_year} ${formatEUR(c.revenue)}` : null].filter(Boolean) as string[];
  const linkedinSearch = `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(
    c.leader ? `${c.leader.name} ${c.name}` : c.name,
  )}`;
  const hasContacts = c.website || c.phone || c.email || c.linkedin_url;

  return (
    <article
      className={cn(
        "animate-fade-up flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-soft transition-all hover:shadow-lift sm:p-5",
        checked && "ring-2 ring-primary/60",
        inPipeline && "opacity-70",
      )}
      style={{ animationDelay: `${Math.min(index, 10) * 40}ms` }}
    >
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          aria-label={`Sélectionner ${c.name}`}
          className="mt-1 size-4 shrink-0 accent-primary"
          checked={checked}
          onChange={onToggle}
        />
        {c.score != null ? <ScoreRing score={c.score} /> : <InitialsAvatar name={c.name} className="size-12 rounded-2xl text-sm" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[15px] leading-tight font-bold">{c.name}</p>
            {inPipeline && (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                Dans le pipeline
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {facts.map((f) => (
              <span key={f} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                {f}
              </span>
            ))}
          </div>
        </div>
      </div>

      {c.reason && <p className="text-[13px] text-muted-foreground">{c.reason}</p>}

      {c.idea && (
        <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-950 dark:bg-amber-500/10 dark:text-amber-100">
          <Lightbulb className="mt-0.5 size-4 shrink-0 text-amber-500" />
          <p>{c.idea}</p>
        </div>
      )}

      {c.hook && (
        <div className="rounded-xl bg-violet-50 px-3 py-2.5 dark:bg-violet-500/10">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-wide text-violet-700 uppercase dark:text-violet-300">Accroche de Scout</span>
            <CopyButton text={c.hook} />
          </div>
          <p className="text-[13px] text-violet-950 dark:text-violet-100">{c.hook}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {c.leader && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold">
            <UserRound className="size-3.5 text-muted-foreground" />
            {c.leader.name}
            {c.leader.role && <span className="font-normal text-muted-foreground">· {c.leader.role}</span>}
          </span>
        )}
        {c.phone && (
          <ContactChip href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} icon={Phone} tone="bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
            {c.phone}
          </ContactChip>
        )}
        {c.email && (
          <ContactChip href={`mailto:${c.email}`} icon={Mail} tone="bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-200">
            {c.email}
          </ContactChip>
        )}
        {c.website && (
          <ContactChip href={c.website} icon={Globe} tone="bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200">
            {c.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
          </ContactChip>
        )}
        <ContactChip href={c.linkedin_url ?? linkedinSearch} icon={LinkedinIcon} tone="bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">
          {c.linkedin_url ? "LinkedIn" : "Chercher sur LinkedIn"}
        </ContactChip>
        <ContactChip href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${c.siren}`} icon={Building2} tone="bg-muted text-muted-foreground">
          Fiche officielle
        </ContactChip>
        {!c.website && (
          <ContactChip href={`https://www.google.com/search?q=${encodeURIComponent(`${c.name} ${c.city ?? ""}`)}`} icon={ExternalLink} tone="bg-muted text-muted-foreground">
            Google
          </ContactChip>
        )}
      </div>
      {c.summary && <p className="text-xs text-muted-foreground">{c.summary}</p>}

      <div className="mt-auto flex items-center justify-end gap-2 border-t pt-3">
        {aiEnabled && !hasContacts && (
          <Button variant="ghost" size="sm" className="text-sky-700 dark:text-sky-300" disabled={enriching} onClick={onEnrich}>
            {enriching ? <Loader2 className="animate-spin" /> : <ScanSearch />}
            {enriching ? "Lynx cherche…" : "Lynx : coordonnées"}
          </Button>
        )}
        <Button size="sm" variant={inPipeline ? "secondary" : "default"} disabled={inPipeline} onClick={onAdd}>
          {inPipeline ? <Check /> : <Plus />}
          {inPipeline ? "Ajouté" : "Ajouter"}
        </Button>
      </div>
    </article>
  );
}
