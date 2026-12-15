"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { ZONES, parseDeps, zoneLabel, zoneOf } from "@/lib/core/zones";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  Database,
  Download,
  Eraser,
  HardDrive,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_OFFER } from "@/lib/agent/types";
import { PROSPECT_SECTORS, SIZES, normalizeSizes } from "@/lib/agent/sectors";
import { NativeSelect } from "@/components/ui/native-select";
import { DEFAULT_SOURCES, DEFAULT_STAGES, STAGE_COLORS, stageColor } from "@/lib/constants";
import {
  clearDemoData,
  clearProspects,
  exportBackup,
  loadDemoData,
  resetAll,
  recoverSyncBackup,
  restoreBackup,
  syncBackupMissing,
  agentSettings,
  saveAgentSettings,
  saveGoals,
  saveScoring,
  saveCallScripts,
  saveSources,
  saveStages,
} from "@/lib/store";
import { useSync } from "@/lib/sync";
import { resetAgentCounters } from "@/lib/agent/autopilot";
import { cn } from "@/lib/utils";
import type { ScoringWeights, Settings, Stage } from "@/types/database";
import { DEFAULT_WEIGHTS, WEIGHT_LABELS, weightsOf } from "@/lib/core/score";
import { DEFAULT_OBJECTIONS, DEFAULT_SCRIPTS, SCRIPT_KEYS, objectionsOf, scriptsOf } from "@/lib/core/scripts";

function slugify(label: string, existing: string[]) {
  const base =
    label
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 30) || "etape";
  let key = base;
  let i = 2;
  while (existing.includes(key)) key = `${base}-${i++}`;
  return key;
}

type RunResult = { ok: boolean; error?: string; message?: string };

function useAction() {
  const [pending, start] = useTransition();
  function run(fn: () => RunResult | Promise<RunResult>, success: string) {
    start(async () => {
      const res = await fn();
      if (res.ok) toast.success(res.message ?? success);
      else toast.error(res.error ?? "Erreur");
    });
  }
  return { pending, run };
}

export function StagesEditor({ initial, counts }: { initial: Stage[]; counts: Record<string, number> }) {
  const [stages, setStages] = useState(initial);
  const [newLabel, setNewLabel] = useState("");
  const { pending, run } = useAction();
  const dirty = JSON.stringify(stages) !== JSON.stringify(initial);

  const update = (key: string, patch: Partial<Stage>) => setStages((l) => l.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const move = (index: number, dir: -1 | 1) =>
    setStages((l) => {
      const next = [...l];
      const j = index + dir;
      if (j < 0 || j >= next.length || next[j].type !== "open") return l;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });

  function add() {
    const label = newLabel.trim();
    if (!label) return;
    setStages((l) => {
      const open = l.filter((s) => s.type === "open");
      const closed = l.filter((s) => s.type !== "open");
      return [...open, { key: slugify(label, l.map((s) => s.key)), label, color: "violet", type: "open" }, ...closed];
    });
    setNewLabel("");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Étapes du pipeline</CardTitle>
        <CardDescription>
          Renomme, réordonne, colore ou ajoute des étapes. « Signé » et « Perdu » restent toujours en fin de pipeline.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="space-y-2">
          {stages.map((s, i) => {
            const isOpen = s.type === "open";
            return (
              <li key={s.key} className="flex flex-wrap items-center gap-2 rounded-lg border bg-background/50 p-2 sm:flex-nowrap">
                <span className={cn("ml-1 size-2.5 shrink-0 rounded-full", stageColor(s.color).dot)} />
                <Input
                  value={s.label}
                  onChange={(e) => update(s.key, { label: e.target.value })}
                  className="min-w-0 flex-1"
                  aria-label="Nom de l'étape"
                />
                <NativeSelect
                  value={s.color}
                  onChange={(e) => update(s.key, { color: e.target.value })}
                  className="w-32"
                  aria-label="Couleur"
                >
                  {Object.entries(STAGE_COLORS).map(([k, c]) => (
                    <option key={k} value={k}>
                      {c.label}
                    </option>
                  ))}
                </NativeSelect>
                <span className="w-20 shrink-0 text-center text-xs text-muted-foreground">
                  {isOpen ? `${counts[s.key] ?? 0} prosp.` : s.type === "won" ? "Gagné" : "Perdu"}
                </span>
                <div className="flex shrink-0 items-center">
                  <Button variant="ghost" size="icon-sm" disabled={!isOpen || i === 0} onClick={() => move(i, -1)} aria-label="Monter">
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!isOpen || stages[i + 1]?.type !== "open"}
                    onClick={() => move(i, 1)}
                    aria-label="Descendre"
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!isOpen || stages.filter((x) => x.type === "open").length <= 1}
                    onClick={() => setStages((l) => l.filter((x) => x.key !== s.key))}
                    aria-label="Supprimer l'étape"
                    className="hover:text-destructive"
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="flex gap-2">
          <Input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
            placeholder="Nouvelle étape (ex : Relance devis)"
          />
          <Button variant="outline" onClick={add} disabled={!newLabel.trim()}>
            <Plus />
            Ajouter
          </Button>
        </div>

        <div className="flex flex-wrap justify-between gap-2 border-t pt-3">
          <Button variant="ghost" onClick={() => setStages(DEFAULT_STAGES)}>
            <RotateCcw />
            Étapes par défaut
          </Button>
          <div className="flex gap-2">
            {dirty && (
              <Button variant="outline" onClick={() => setStages(initial)}>
                Annuler
              </Button>
            )}
            <Button disabled={!dirty || pending} onClick={() => run(() => saveStages(stages), "Étapes enregistrées")}>
              {pending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Si tu supprimes une étape qui contient des prospects, ils sont replacés dans la première étape.
        </p>
      </CardContent>
    </Card>
  );
}

export function SourcesEditor({ initial }: { initial: string[] }) {
  const [sources, setSources] = useState(initial);
  const [value, setValue] = useState("");
  const { pending, run } = useAction();
  const dirty = JSON.stringify(sources) !== JSON.stringify(initial);

  function add() {
    const v = value.trim();
    if (v && !sources.includes(v)) setSources([...sources, v]);
    setValue("");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sources de prospects</CardTitle>
        <CardDescription>D&apos;où viennent tes prospects : utilisées dans les fiches et les filtres.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {sources.map((s) => (
            <span key={s} className="inline-flex items-center gap-1 rounded-full border bg-background py-1 pr-1 pl-3 text-sm">
              {s}
              <button
                type="button"
                onClick={() => setSources(sources.filter((x) => x !== s))}
                className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={`Retirer ${s}`}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
            placeholder="Nouvelle source (ex : Malt, Webinar…)"
          />
          <Button variant="outline" onClick={add} disabled={!value.trim()}>
            <Plus />
            Ajouter
          </Button>
        </div>
        <div className="flex flex-wrap justify-between gap-2 border-t pt-3">
          <Button variant="ghost" onClick={() => setSources(DEFAULT_SOURCES)}>
            <RotateCcw />
            Sources par défaut
          </Button>
          <Button disabled={!dirty || pending} onClick={() => run(() => saveSources(sources), "Sources enregistrées")}>
            {pending && <Loader2 className="animate-spin" />}
            Enregistrer
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function GoalsForm({ settings }: { settings: Settings }) {
  const [deals, setDeals] = useState(String(settings.monthly_goal_deals));
  const [revenue, setRevenue] = useState(String(settings.monthly_goal_revenue));
  const { pending, run } = useAction();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Objectifs mensuels</CardTitle>
        <CardDescription>Affichés en barres de progression sur le dashboard.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveGoals({ deals: Number(deals), revenue: Number(revenue.replace(/\s/g, "").replace(",", ".")) }), "Objectifs enregistrés");
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="goal-deals">Signatures par mois</Label>
              <Input id="goal-deals" type="number" min={0} value={deals} onChange={(e) => setDeals(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="goal-revenue">CA signé par mois (€ HT)</Label>
              <Input id="goal-revenue" inputMode="decimal" value={revenue} onChange={(e) => setRevenue(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function AgentSettingsCard({ settings }: { settings: Settings }) {
  const initial = agentSettings(settings);
  const [offer, setOffer] = useState(initial.offer);
  const [code, setCode] = useState(initial.access_code);
  const [sectors, setSectors] = useState<string[]>(initial.sectors);
  const [sizes, setSizes] = useState<string[]>(initial.sizes);
  const [deps, setDeps] = useState(parseDeps(initial.departement).join(", "));
  const zone = zoneOf(parseDeps(deps));
  const [dailyLeads, setDailyLeads] = useState(String(initial.daily_leads));
  const [senderName, setSenderName] = useState(initial.sender_name);
  const [signature, setSignature] = useState(initial.signature);
  const { pending, run } = useAction();
  return (
    <Card id="agent" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>Équipe d&apos;agents IA</CardTitle>
        <CardDescription>Zone et secteurs de Scout, rythme de prospection et identité des emails.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => {
              const leads = Math.round(Number(dailyLeads));
              if (!Number.isFinite(leads) || leads < 1 || leads > 25) return { ok: false, error: "Prospects par jour : entre 1 et 25." };
              return saveAgentSettings({
                // zone de Scout : liste de départements (vide = toute la France)
                departement: parseDeps(deps).join(","),
                postal_code: "",
                offer: offer.trim() || DEFAULT_OFFER,
                access_code: code.trim(),
                sectors,
                sizes: normalizeSizes(sizes),
                daily_leads: leads,
                sender_name: senderName.trim(),
                signature: signature.trim(),
              });
            }, "Réglages de l'agent enregistrés");
          }}
        >
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Zone de prospection</p>
            <div className="flex flex-wrap gap-1.5">
              {ZONES.map((z) => {
                const on = zone?.key === z.key;
                return (
                  <button
                    key={z.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setDeps(z.deps.join(", "))}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs transition-colors",
                      on ? "border-foreground/40 bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60",
                    )}
                  >
                    {z.label}
                  </button>
                );
              })}
            </div>
            <Input
              id="agent-deps"
              aria-label="Départements"
              placeholder="Départements, ex. 69, 01, 38 (vide = toute la France)"
              value={deps}
              onChange={(e) => setDeps(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Scout cherche : <span className="font-medium text-foreground">{zoneLabel(deps)}</span>
              {zone || !parseDeps(deps).length ? "" : " (zone sur mesure)"}. Tu peux ajouter ou retirer des départements à la main.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Taille des entreprises (salariés)</p>
            <div className="flex flex-wrap gap-1.5">
              {SIZES.map((sz) => {
                const on = sizes.includes(sz.key);
                return (
                  <button
                    key={sz.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSizes((cur) => (cur.includes(sz.key) ? cur.filter((k) => k !== sz.key) : [...cur, sz.key]))}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs transition-colors",
                      on ? "border-foreground/40 bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60",
                    )}
                  >
                    {sz.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Aucune ou toutes cochées = toutes les tailles. Pour les garages et revendeurs, ton choix remplace leurs tailles par défaut. L&apos;intérim
              n&apos;est pas filtré (son effectif compte les intérimaires).
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Secteurs ciblés par le chef d&apos;équipe</p>
            <div className="flex flex-wrap gap-1.5">
              {PROSPECT_SECTORS.map((sec) => {
                const on = sectors.includes(sec.key);
                return (
                  <button
                    key={sec.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSectors(on ? sectors.filter((k) => k !== sec.key) : [...sectors, sec.key])}
                    className={cn(
                      "rounded-md border px-2 py-1 text-xs transition-colors",
                      on ? "border-foreground/40 bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60",
                    )}
                  >
                    {sec.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">Aucun sélectionné = tous les secteurs.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="agent-leads">Nouveaux prospects par jour</Label>
              <Input id="agent-leads" type="number" min={1} max={25} value={dailyLeads} onChange={(e) => setDailyLeads(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="agent-sender">Nom de l&apos;expéditeur</Label>
              <Input id="agent-sender" placeholder="ex. Rony · TwinIA" value={senderName} onChange={(e) => setSenderName(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-signature">Signature des emails</Label>
            <Textarea
              id="agent-signature"
              rows={3}
              placeholder={"Cordialement,\nRony — TwinIA, infrastructures IA pour PME\n06 …"}
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-offer">Ce que tu vends</Label>
            <Textarea id="agent-offer" rows={4} value={offer} onChange={(e) => setOffer(e.target.value)} />
            <p className="text-xs text-muted-foreground">L&apos;IA s&apos;en sert pour noter les entreprises et personnaliser les accroches.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-code">Code d&apos;accès IA</Label>
            <Input id="agent-code" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              Le même que la variable AGENT_ACCESS_CODE sur Vercel. Il empêche les visiteurs de l&apos;app publique d&apos;utiliser ta clé IA.
            </p>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function DemoDataCard({ demoCount }: { demoCount: number }) {
  const { pending, run } = useAction();
  return (
    <Card id="demo" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Database className="size-4 text-primary" />
          Données de démo
        </CardTitle>
        <CardDescription>
          20 prospects fictifs (PME de secteurs variés) avec historique, relances et signatures, pour tester l&apos;app ou faire une
          démo client. Ils sont marqués « démo » et se suppriment en un clic.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <Button disabled={pending || demoCount > 0} onClick={() => run(loadDemoData, "Données de démo chargées")}>
          {pending && <Loader2 className="animate-spin" />}
          Charger les données de démo
        </Button>
        <Button
          variant="outline"
          disabled={pending || demoCount === 0}
          onClick={() => run(clearDemoData, "Données de démo supprimées")}
          className="hover:text-destructive"
        >
          <Trash2 />
          Supprimer les données de démo
        </Button>
        <span className="text-xs text-muted-foreground">
          {demoCount > 0 ? `${demoCount} prospects de démo présents` : "Aucune donnée de démo"}
        </span>
      </CardContent>
    </Card>
  );
}

export function BackupCard({ total }: { total: number }) {
  const { pending, run } = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const cloud = useSync().mode === "cloud";
  // recalculé quand le nombre de prospects change (après une récupération par exemple)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const lost = useMemo(() => (typeof window === "undefined" ? 0 : syncBackupMissing()), [total]);

  return (
    <Card id="sauvegarde" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive className="size-4 text-primary" />
          Sauvegarde des données
        </CardTitle>
        <CardDescription>
          {cloud
            ? `Tes données (${total} prospects) sont dans ta base Supabase, avec une copie dans ce navigateur. Une sauvegarde reste utile avant un gros changement : attention, restaurer ou tout effacer s’applique aussi à la base.`
            : `Tes données sont enregistrées dans ce navigateur, sur cet appareil (${total} prospects). Télécharge une sauvegarde régulièrement : elle te permet de les restaurer ou de les transférer sur un autre ordinateur.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <Button onClick={() => exportBackup()}>
          <Download />
          Télécharger une sauvegarde
        </Button>
        <Button variant="outline" disabled={pending} onClick={() => fileRef.current?.click()}>
          {pending ? <Loader2 className="animate-spin" /> : <Upload />}
          Restaurer
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) run(() => restoreBackup(file), "Sauvegarde restaurée");
            e.target.value = "";
          }}
        />
        {lost > 0 && (
          <Button variant="brand" disabled={pending} onClick={() => run(recoverSyncBackup, "Prospects récupérés")}>
            <RotateCcw />
            Récupérer {lost} prospect{lost > 1 ? "s" : ""} (copie de secours)
          </Button>
        )}
        <Button variant="outline" className="hover:text-destructive" disabled={pending || total === 0} onClick={() => setClearOpen(true)}>
          <Eraser />
          Vider les prospects
        </Button>
        <Button variant="ghost" className="hover:text-destructive" onClick={() => setResetOpen(true)}>
          <RotateCcw />
          Tout effacer
        </Button>
      </CardContent>

      <Dialog open={clearOpen} onOpenChange={(o) => setClearOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Vider les {total} prospects ?</DialogTitle>
            <DialogDescription>
              Tous les prospects, leur historique, les brouillons d&apos;emails et le plan du jour sont supprimés{cloud ? ", ici et dans ta base" : ""}. Tes
              réglages restent : code d&apos;accès, secteurs, scripts, objectifs et liste « ne plus appeler ». Les compteurs des agents repartent à
              zéro : Scout peut de nouveau chercher, sans retomber sur les mêmes entreprises. Télécharge une sauvegarde avant si tu veux pouvoir
              revenir en arrière.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClearOpen(false)}>
              Annuler
            </Button>
            <Button
              className="bg-destructive text-white hover:bg-destructive/90"
              disabled={pending}
              onClick={() => {
                setClearOpen(false);
                run(async () => {
                  const res = clearProspects();
                  const agentsOk = await resetAgentCounters();
                  if (!agentsOk && res.ok) return { ...res, message: `${res.message}. Agents : compteurs non remis à zéro, réessaie plus tard.` };
                  return res.ok ? { ...res, message: `${res.message}, agents prêts à repartir` } : res;
                }, "Prospects vidés");
              }}
            >
              Vider les prospects
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resetOpen} onOpenChange={(o) => setResetOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Tout effacer ?</DialogTitle>
            <DialogDescription>
              Tous les prospects, interactions et réglages de ce navigateur seront supprimés. Télécharge une sauvegarde avant si
              tu veux pouvoir revenir en arrière.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetOpen(false)}>
              Annuler
            </Button>
            <Button
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                resetAll(false);
                setResetOpen(false);
                toast.success("Données effacées");
              }}
            >
              Effacer définitivement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** Poids du score de priorité (0–100) : modifiables, appliqués immédiatement à toutes les files d'appel. */
export function ScoringCard({ settings }: { settings: Settings }) {
  const [w, setW] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(weightsOf(settings)).map(([k, v]) => [k, String(v)])));
  const { pending, run } = useAction();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Score de priorité</CardTitle>
        <CardDescription>Points ajoutés (ou retirés pour les malus) au score de chaque fiche, plafonné entre 0 et 100. La liste d&apos;appels est triée par ce score.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const out: Partial<ScoringWeights> = {};
            for (const { key } of WEIGHT_LABELS) {
              const n = Number((w[key] ?? "").replace(",", "."));
              if (Number.isFinite(n)) out[key] = Math.max(0, Math.min(100, Math.round(n)));
            }
            run(() => saveScoring(out), "Score mis à jour");
          }}
        >
          <div className="divide-y rounded-md border">
            {WEIGHT_LABELS.map((x) => (
              <label key={x.key} className="flex items-center justify-between gap-4 px-3 py-2">
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium">{x.label}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{x.hint}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-muted-foreground">
                  {x.malus ? "−" : x.key === "base" || x.key === "infra_threshold" ? "" : "+"}
                  <Input
                    className="h-8 w-16 text-right tabular-nums"
                    inputMode="numeric"
                    value={w[x.key] ?? ""}
                    onChange={(e) => setW({ ...w, [x.key]: e.target.value })}
                  />
                </span>
              </label>
            ))}
          </div>
          <div className="flex justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setW(Object.fromEntries(Object.entries(DEFAULT_WEIGHTS).map(([k, v]) => [k, String(v)])))}
            >
              Valeurs par défaut
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Enregistrer
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** Liste « ne plus appeler » : lecture seule (une inscription est définitive). */
export function DoNotCallCard({ settings }: { settings: Settings }) {
  const list = [...(settings.do_not_call ?? [])].reverse();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Ne plus appeler</CardTitle>
        <CardDescription>
          {list.length} entreprise{list.length > 1 ? "s" : ""}. Exclues de toutes les files et refusées à l&apos;import (même numéro ou même nom).
        </CardDescription>
      </CardHeader>
      {list.length > 0 && (
        <CardContent>
          <ul className="max-h-64 divide-y overflow-y-auto rounded-md border text-[13px]">
            {list.map((e) => (
              <li key={`${e.company}-${e.at}`} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="truncate font-medium">{e.company}</span>
                <span className="shrink-0 font-mono text-[12px] text-muted-foreground tabular-nums">{e.phone ?? "—"}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{e.at.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}

/** Scripts d'appel par secteur et réponses aux objections, affichés en mode appel. */
export function CallScriptsCard({ settings }: { settings: Settings }) {
  const [scripts, setScripts] = useState(() => scriptsOf(settings));
  const [tab, setTab] = useState<(typeof SCRIPT_KEYS)[number]["key"]>("dentaire");
  const [objections, setObjections] = useState(() => objectionsOf(settings));
  const { pending, run } = useAction();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Scripts d&apos;appel et objections</CardTitle>
        <CardDescription>
          Affichés en mode appel. Variables : [nom du dirigeant], [jour], [heure]. Un paragraphe commençant par « [Si test raté :] » ne s&apos;affiche que si le test appel a raté. Une ligne vide sépare les étapes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1 rounded-md border p-0.5">
            {SCRIPT_KEYS.map((k) => (
              <button
                key={k.key}
                type="button"
                onClick={() => setTab(k.key)}
                className={cn("rounded-[5px] px-3 py-1 text-[13px] font-medium", tab === k.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {k.label}
              </button>
            ))}
          </div>
          <Textarea rows={12} value={scripts[tab]} onChange={(e) => setScripts({ ...scripts, [tab]: e.target.value })} className="text-[13px] leading-relaxed" />
          <button type="button" className="text-[12px] text-muted-foreground hover:text-foreground" onClick={() => setScripts({ ...scripts, [tab]: DEFAULT_SCRIPTS[tab] })}>
            Revenir au script par défaut
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Objections</p>
          {objections.map((o, i) => (
            <div key={i} className="space-y-1.5 rounded-md border p-2.5">
              <div className="flex gap-2">
                <Input value={o.label} placeholder="Objection" onChange={(e) => setObjections(objections.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <Button type="button" variant="ghost" size="icon" aria-label="Supprimer l'objection" onClick={() => setObjections(objections.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </div>
              <Textarea rows={2} value={o.answer} placeholder="Réponse" onChange={(e) => setObjections(objections.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))} className="text-[13px]" />
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setObjections([...objections, { label: "", answer: "" }])}>
              <Plus />
              Ajouter une objection
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setObjections(DEFAULT_OBJECTIONS)}>
              Objections par défaut
            </Button>
          </div>
        </div>

        <div className="flex justify-end">
          <Button disabled={pending} onClick={() => run(() => saveCallScripts(scripts, objections), "Scripts enregistrés")}>
            {pending && <Loader2 className="animate-spin" />}
            Enregistrer
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
