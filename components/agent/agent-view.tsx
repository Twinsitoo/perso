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
  Search,
  Sparkles,
  UserRound,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { LinkedinIcon } from "@/components/ui/linkedin-icon";
import { PageHeader } from "@/components/layout/page-header";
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

async function postJSON<T>(url: string, body: unknown, code: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-agent-code": code },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Erreur inattendue.");
  return json as T;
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
    // 2 recherches en parallèle maximum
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
    await Promise.all([worker(), worker()]);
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
        title="Agent de prospection"
        description="Trouve les PME de ta zone par secteur, laisse l'IA les qualifier et récupérer leurs coordonnées, puis ajoute les meilleures au pipeline."
        actions={
          <Link href="/parametres#agent" className={buttonVariants({ variant: "outline" })}>
            Réglages de l&apos;agent
          </Link>
        }
      />

      {/* Critères */}
      <form
        className="grid gap-4 rounded-lg border bg-card p-5 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_0.6fr_0.7fr]"
        onSubmit={(e) => {
          e.preventDefault();
          search(1);
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="ag-sector">Secteur</Label>
          <NativeSelect id="ag-sector" value={query.secteur} onChange={(e) => setQuery({ ...query, secteur: e.target.value })}>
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
          <Input id="ag-q" placeholder="ex. plombier, pizzeria…" value={query.q} onChange={(e) => setQuery({ ...query, q: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="ag-dep">Département</Label>
          <Input
            id="ag-dep"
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
                      "rounded-md border px-2.5 py-1 text-xs transition-colors",
                      on ? "border-foreground/40 bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60",
                    )}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>
          <Button type="submit" disabled={searching}>
            {searching ? <Loader2 className="animate-spin" /> : <Search />}
            Rechercher
          </Button>
        </div>
      </form>

      {result && (
        <>
          {/* Barre d'actions */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
              <input
                type="checkbox"
                aria-label="Tout sélectionner"
                className="size-4 accent-primary"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(companies.map((c) => c.siren)))}
              />
              <span>
                <span className="font-medium text-foreground tabular-nums">{result.total.toLocaleString("fr-FR")}</span> entreprises · page{" "}
                {result.page}/{Math.max(1, result.total_pages)}
                {result.excluded > 0 && <> · {result.excluded} exclue{result.excluded > 1 ? "s" : ""} (opposition à la prospection)</>}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" disabled={!result.ai_enabled || analysing || !companies.length} onClick={analyse}>
                {analysing ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {analysed ? "Ré-analyser" : "Analyser avec l'IA"}
              </Button>
              <Button
                variant="outline"
                disabled={!result.ai_enabled || !chosen.length || enriching.size > 0}
                onClick={() => enrich(chosen)}
              >
                {enriching.size > 0 ? <Loader2 className="animate-spin" /> : <Phone />}
                Trouver les coordonnées{chosen.length ? ` (${Math.min(10, chosen.length)})` : ""}
              </Button>
              <Button disabled={!chosen.length} onClick={() => addToPipeline(chosen)}>
                <Plus />
                Ajouter au pipeline{chosen.length ? ` (${chosen.length})` : ""}
              </Button>
            </div>
          </div>

          {!result.ai_enabled && (
            <p className="rounded-lg border border-dashed px-4 py-3 text-[13px] text-muted-foreground">
              L&apos;IA n&apos;est pas encore branchée : la recherche fonctionne, mais l&apos;analyse et la recherche de coordonnées
              demandent une clé API Claude (variable <code className="text-foreground">ANTHROPIC_API_KEY</code>, voir le README).
            </p>
          )}

          {/* Résultats */}
          <div className="overflow-hidden rounded-lg border bg-card">
            {companies.length === 0 && (
              <p className="px-5 py-10 text-center text-[13px] text-muted-foreground">Aucune entreprise sur cette page.</p>
            )}
            {companies.map((c, i) => (
              <CompanyRow
                key={c.siren}
                company={c}
                first={i === 0}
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

          {result.total_pages > 1 && (
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" disabled={searching || result.page <= 1} onClick={() => search(result.page - 1)}>
                <ChevronLeft />
                Précédente
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={searching || result.page >= result.total_pages}
                onClick={() => search(result.page + 1)}
              >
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

function ScorePill({ score }: { score: number }) {
  return (
    <span
      title="Potentiel estimé par l'IA"
      className={cn(
        "inline-flex h-6 min-w-10 items-center justify-center rounded-md border px-1.5 text-xs font-semibold tabular-nums",
        score >= 75 ? "border-primary/40 text-primary" : score >= 45 ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {score}
    </span>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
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

function ContactLink({ href, icon: Icon, children }: { href: string; icon: React.ElementType; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel="noreferrer"
      className="inline-flex max-w-full items-center gap-1.5 truncate text-xs hover:text-primary"
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">{children}</span>
    </a>
  );
}

function CompanyRow({
  company: c,
  first,
  checked,
  inPipeline,
  enriching,
  aiEnabled,
  onToggle,
  onEnrich,
  onAdd,
}: {
  company: Company;
  first: boolean;
  checked: boolean;
  inPipeline: boolean;
  enriching: boolean;
  aiEnabled: boolean;
  onToggle: () => void;
  onEnrich: () => void;
  onAdd: () => void;
}) {
  const facts = [c.activity, c.city, c.headcount, c.revenue ? `CA ${c.revenue_year} ${formatEUR(c.revenue)}` : null].filter(Boolean);
  const linkedinSearch = `https://www.linkedin.com/search/results/all/?keywords=${encodeURIComponent(
    c.leader ? `${c.leader.name} ${c.name}` : c.name,
  )}`;
  const hasContacts = c.website || c.phone || c.email || c.linkedin_url;

  return (
    <div className={cn("flex gap-3 px-5 py-4", !first && "border-t", checked && "bg-accent/40")}>
      <input
        type="checkbox"
        aria-label={`Sélectionner ${c.name}`}
        className="mt-1 size-4 shrink-0 accent-primary"
        checked={checked}
        onChange={onToggle}
      />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {c.score != null && <ScorePill score={c.score} />}
              <p className="text-sm font-medium">{c.name}</p>
              {inPipeline && <span className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">Dans le pipeline</span>}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{facts.join(" · ")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {aiEnabled && !hasContacts && (
              <Button variant="ghost" size="sm" disabled={enriching} onClick={onEnrich}>
                {enriching ? <Loader2 className="animate-spin" /> : <Phone />}
                {enriching ? "Recherche…" : "Coordonnées"}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={inPipeline} onClick={onAdd}>
              <Plus />
              Ajouter
            </Button>
          </div>
        </div>

        {(c.reason || c.idea) && (
          <div className="space-y-1 text-[13px]">
            {c.reason && <p className="text-muted-foreground">{c.reason}</p>}
            {c.idea && (
              <p>
                <span className="text-muted-foreground">Idée : </span>
                {c.idea}
              </p>
            )}
          </div>
        )}

        {c.hook && (
          <div className="rounded-md border bg-background px-3 py-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">Accroche proposée</span>
              <CopyButton text={c.hook} />
            </div>
            <p className="text-[13px]">{c.hook}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {c.leader && (
            <span className="inline-flex items-center gap-1.5 text-xs">
              <UserRound className="size-3.5 text-muted-foreground" />
              {c.leader.name}
              {c.leader.role && <span className="text-muted-foreground">· {c.leader.role}</span>}
            </span>
          )}
          {c.phone && (
            <ContactLink href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} icon={Phone}>
              {c.phone}
            </ContactLink>
          )}
          {c.email && (
            <ContactLink href={`mailto:${c.email}`} icon={Mail}>
              {c.email}
            </ContactLink>
          )}
          {c.website && (
            <ContactLink href={c.website} icon={Globe}>
              {c.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
            </ContactLink>
          )}
          <ContactLink href={c.linkedin_url ?? linkedinSearch} icon={LinkedinIcon}>
            {c.linkedin_url ? "Page LinkedIn" : "Chercher sur LinkedIn"}
          </ContactLink>
          <ContactLink href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${c.siren}`} icon={Building2}>
            Fiche officielle
          </ContactLink>
          {!c.website && (
            <ContactLink href={`https://www.google.com/search?q=${encodeURIComponent(`${c.name} ${c.city ?? ""}`)}`} icon={ExternalLink}>
              Google
            </ContactLink>
          )}
        </div>
        {c.summary && <p className="text-xs text-muted-foreground">{c.summary}</p>}
      </div>
    </div>
  );
}
