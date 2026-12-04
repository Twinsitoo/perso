"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_SOURCES, DEFAULT_STAGES } from "@/lib/constants";
import { buildDemoData } from "@/lib/demo-data";
import { prospectSchema, type ProspectInput } from "@/lib/validation";
import { DEFAULT_AGENT_SETTINGS, type AgentSettings, type Company, type EmailDraft, type TeamPlan, type TeamTask } from "@/lib/agent/types";
import { addBusinessDaysYMD, todayYMD } from "@/lib/format";
import type { Interaction, InteractionType, Prospect, Settings, Stage } from "@/types/database";

/**
 * Données de l'app, enregistrées dans le navigateur (localStorage).
 * Aucune connexion ni serveur : tout reste sur l'appareil. Sauvegarde / restauration en JSON dans Paramètres.
 */
export type AppData = {
  version: number;
  prospects: Prospect[];
  interactions: Interaction[];
  settings: Settings;
  /** Brouillons d'emails préparés par l'agent Emails. */
  drafts: EmailDraft[];
  /** Plan du jour du chef d'équipe. */
  plan: TeamPlan | null;
};

const STORAGE_KEY = "ronyia:data:v1";

function defaultSettings(): Settings {
  return {
    user_id: "local",
    stages: DEFAULT_STAGES,
    sources: DEFAULT_SOURCES,
    monthly_goal_deals: 4,
    monthly_goal_revenue: 15000,
    updated_at: new Date().toISOString(),
  };
}

function freshData(withDemo: boolean): AppData {
  const demo = withDemo ? buildDemoData() : { prospects: [], interactions: [] };
  return { version: DATA_VERSION, ...demo, settings: defaultSettings(), drafts: [], plan: null };
}

/**
 * v2 : l'app démarre vide ; les données de démo chargées automatiquement en v1 sont retirées.
 * v3 : brouillons d'emails et plan du chef d'équipe.
 */
const DATA_VERSION = 3;

function migrate(data: AppData): AppData {
  if (data.version >= DATA_VERSION && Array.isArray(data.drafts)) return data;
  let d = data;
  if (d.version < 2) {
    const demoIds = new Set(d.prospects.filter((p) => p.is_demo).map((p) => p.id));
    d = {
      ...d,
      prospects: d.prospects.filter((p) => !p.is_demo),
      interactions: d.interactions.filter((i) => !demoIds.has(i.prospect_id)),
    };
  }
  return { ...d, version: DATA_VERSION, drafts: Array.isArray(d.drafts) ? d.drafts : [], plan: d.plan ?? null };
}

function isAppData(v: unknown): v is AppData {
  const d = v as AppData;
  return Boolean(d && Array.isArray(d.prospects) && Array.isArray(d.interactions) && d.settings && Array.isArray(d.settings.stages));
}

// ---------------------------------------------------------------------------
// Store externe (compatible useSyncExternalStore)
// ---------------------------------------------------------------------------

let state: AppData | null = null;
const listeners = new Set<() => void>();

function load(): AppData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isAppData(parsed)) {
        const migrated = migrate(parsed);
        if (migrated !== parsed) persist(migrated);
        return migrated;
      }
    }
  } catch {
    // stockage indisponible ou corrompu : on repart des données de démo
  }
  const data = freshData(false);
  persist(data);
  return data;
}

function persist(data: AppData) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // navigation privée / quota : les données restent en mémoire pour la session
  }
}

function getSnapshot() {
  if (state === null && typeof window !== "undefined") state = load();
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Synchronise les onglets ouverts en même temps
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    state = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function update(fn: (d: AppData) => AppData) {
  const current = getSnapshot();
  if (!current) return;
  state = fn(current);
  persist(state);
  listeners.forEach((l) => l());
}

/** Lecture ponctuelle des données (pour les agents qui enchaînent plusieurs actions). */
export function getData(): AppData | null {
  return getSnapshot();
}

/** Données courantes ; null pendant le rendu serveur / avant le chargement dans le navigateur. */
export function useAppData(): AppData | null {
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

// ---------------------------------------------------------------------------
// Règles métier
// ---------------------------------------------------------------------------

const nowISO = () => new Date().toISOString();

function stageType(stages: Stage[], key: string) {
  return stages.find((s) => s.key === key)?.type ?? (key === "signe" ? "won" : key === "perdu" ? "lost" : "open");
}

/** Même logique que le trigger SQL : date de signature et raison de perte gérées automatiquement. */
function applyStageRules(p: Prospect, stages: Stage[]): Prospect {
  const t = stageType(stages, p.stage);
  return {
    ...p,
    signed_at: t === "won" ? (p.signed_at ?? nowISO()) : null,
    lost_reason: t === "lost" ? p.lost_reason : null,
  };
}

export type Result<T = void> = { ok: true; value: T; message?: string } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Actions : prospects
// ---------------------------------------------------------------------------

export function saveProspect(input: ProspectInput, id?: string): string {
  const newId = id ?? crypto.randomUUID();
  update((d) => {
    const now = nowISO();
    if (id) {
      return {
        ...d,
        prospects: d.prospects.map((p) =>
          p.id === id ? applyStageRules({ ...p, ...input, updated_at: now }, d.settings.stages) : p,
        ),
      };
    }
    const p: Prospect = applyStageRules(
      {
        id: newId,
        user_id: "local",
        ...input,
        lost_reason: null,
        signed_at: null,
        is_demo: false,
        created_at: now,
        updated_at: now,
      },
      d.settings.stages,
    );
    return { ...d, prospects: [p, ...d.prospects] };
  });
  return newId;
}

export function updateStage(id: string, stage: string, lostReason?: string) {
  update((d) => ({
    ...d,
    prospects: d.prospects.map((p) =>
      p.id === id
        ? applyStageRules(
            { ...p, stage, lost_reason: lostReason !== undefined ? lostReason || null : p.lost_reason, updated_at: nowISO() },
            d.settings.stages,
          )
        : p,
    ),
  }));
}

export function deleteProspect(id: string) {
  update((d) => ({
    ...d,
    prospects: d.prospects.filter((p) => p.id !== id),
    interactions: d.interactions.filter((i) => i.prospect_id !== id),
    drafts: d.drafts.filter((x) => x.prospect_id !== id),
  }));
}

export function importProspects(rows: Record<string, unknown>[]): Result<{ count: number; skipped: number }> {
  if (!Array.isArray(rows) || rows.length === 0) return { ok: false, error: "Le fichier est vide." };
  if (rows.length > 5000) return { ok: false, error: "5000 lignes maximum par import." };
  const valid: ProspectInput[] = [];
  let skipped = 0;
  for (const row of rows) {
    const parsed = prospectSchema.safeParse({
      ...row,
      stage: row.stage || "nouveau",
      priority: row.priority || "moyenne",
      next_call_at: "",
    });
    if (parsed.success) valid.push(parsed.data);
    else skipped++;
  }
  if (valid.length === 0) return { ok: false, error: "Aucune ligne valide (la colonne « Entreprise » est obligatoire)." };
  update((d) => {
    const now = nowISO();
    const created = valid.map((input) =>
      applyStageRules(
        {
          id: crypto.randomUUID(),
          user_id: "local",
          ...input,
          stage: d.settings.stages.some((s) => s.key === input.stage) ? input.stage : d.settings.stages[0].key,
          lost_reason: null,
          signed_at: null,
          is_demo: false,
          created_at: now,
          updated_at: now,
        },
        d.settings.stages,
      ),
    );
    return { ...d, prospects: [...created, ...d.prospects] };
  });
  return { ok: true, value: { count: valid.length, skipped } };
}

// ---------------------------------------------------------------------------
// Actions : interactions
// ---------------------------------------------------------------------------

export function addInteraction(input: {
  prospect_id: string;
  type: InteractionType;
  occurred_at: string;
  notes: string | null;
  next_follow_up?: string | null;
}) {
  update((d) => {
    const now = nowISO();
    const interaction: Interaction = {
      id: crypto.randomUUID(),
      user_id: "local",
      prospect_id: input.prospect_id,
      type: input.type,
      occurred_at: input.occurred_at,
      notes: input.notes,
      created_at: now,
    };
    return {
      ...d,
      interactions: [interaction, ...d.interactions],
      prospects: input.next_follow_up
        ? d.prospects.map((p) =>
            p.id === input.prospect_id ? { ...p, next_follow_up: input.next_follow_up ?? null, updated_at: now } : p,
          )
        : d.prospects,
    };
  });
}

export function deleteInteraction(id: string) {
  update((d) => ({ ...d, interactions: d.interactions.filter((i) => i.id !== id) }));
}

// ---------------------------------------------------------------------------
// Actions : paramètres
// ---------------------------------------------------------------------------

export function saveStages(list: Stage[]): Result<number> {
  const cleaned = list.map((s) => ({ ...s, label: s.label.trim() }));
  if (cleaned.some((s) => !s.label)) return { ok: false, error: "Chaque étape doit avoir un nom." };
  if (new Set(cleaned.map((s) => s.key)).size !== cleaned.length) return { ok: false, error: "Deux étapes ont le même identifiant." };
  if (cleaned.filter((s) => s.type === "won").length !== 1 || cleaned.filter((s) => s.type === "lost").length !== 1) {
    return { ok: false, error: "Il faut exactement une étape « gagnée » et une étape « perdue »." };
  }
  if (!cleaned.some((s) => s.type === "open")) return { ok: false, error: "Il faut au moins une étape en cours." };

  const ordered = [
    ...cleaned.filter((s) => s.type === "open"),
    ...cleaned.filter((s) => s.type === "won"),
    ...cleaned.filter((s) => s.type === "lost"),
  ];
  const keys = new Set(ordered.map((s) => s.key));
  let moved = 0;
  update((d) => ({
    ...d,
    settings: { ...d.settings, stages: ordered, updated_at: nowISO() },
    prospects: d.prospects.map((p) => {
      if (keys.has(p.stage)) return p;
      moved++;
      return { ...p, stage: ordered[0].key };
    }),
  }));
  return {
    ok: true,
    value: moved,
    message: moved ? `${moved} prospect(s) déplacé(s) vers « ${ordered[0].label} »` : undefined,
  };
}

export function saveSources(sources: string[]): Result {
  const clean = [...new Set(sources.map((s) => s.trim()).filter(Boolean))].slice(0, 30);
  if (clean.length === 0) return { ok: false, error: "Garde au moins une source." };
  update((d) => ({ ...d, settings: { ...d.settings, sources: clean, updated_at: nowISO() } }));
  return { ok: true, value: undefined };
}

export function saveGoals(goals: { deals: number; revenue: number }): Result {
  const deals = Math.max(0, Math.round(Number(goals.deals) || 0));
  const revenue = Math.max(0, Number(goals.revenue) || 0);
  update((d) => ({
    ...d,
    settings: { ...d.settings, monthly_goal_deals: deals, monthly_goal_revenue: revenue, updated_at: nowISO() },
  }));
  return { ok: true, value: undefined };
}

// ---------------------------------------------------------------------------
// Actions : agent de prospection
// ---------------------------------------------------------------------------

export function agentSettings(settings: Settings): AgentSettings {
  return { ...DEFAULT_AGENT_SETTINGS, ...settings.agent };
}

export function saveAgentSettings(patch: Partial<AgentSettings>): Result {
  update((d) => ({
    ...d,
    settings: { ...d.settings, agent: { ...agentSettings(d.settings), ...patch }, updated_at: nowISO() },
  }));
  return { ok: true, value: undefined };
}

export const AGENT_SOURCE = "Agent IA";

/** Ajoute au pipeline (étape « Nouveau ») les entreprises choisies, sans doublon (SIREN ou nom + ville). */
export function addCompaniesAsProspects(companies: Company[]): Result<{ count: number; duplicates: number }> {
  let count = 0;
  let duplicates = 0;
  update((d) => {
    const key = (name: string, city: string | null) => `${name.trim().toLowerCase()}|${(city ?? "").trim().toLowerCase()}`;
    const sirens = new Set(d.prospects.map((p) => p.siren).filter(Boolean));
    const names = new Set(d.prospects.map((p) => key(p.company, p.city)));
    const now = nowISO();
    const firstStage = d.settings.stages.find((s) => s.type === "open")?.key ?? d.settings.stages[0].key;
    const created: Prospect[] = [];
    for (const c of companies) {
      if (sirens.has(c.siren) || names.has(key(c.name, c.city))) {
        duplicates++;
        continue;
      }
      const notes = [
        c.score != null ? `Score IA : ${c.score}/100 — ${c.reason ?? ""}` : null,
        c.idea ? `Idée d'automatisation : ${c.idea}` : null,
        c.hook ? `Accroche : ${c.hook}` : null,
        c.summary ? `Activité : ${c.summary}` : null,
        [c.headcount, c.revenue ? `CA ${c.revenue_year} : ${Math.round(c.revenue / 1000)} k€` : null, `SIREN ${c.siren}`]
          .filter(Boolean)
          .join(" · "),
        c.address,
      ].filter(Boolean);
      created.push({
        id: crypto.randomUUID(),
        user_id: "local",
        company: c.name,
        contact_name: c.leader?.name ?? null,
        job_title: c.leader?.role ?? null,
        email: c.email ?? null,
        phone: c.phone ?? null,
        linkedin_url: c.linkedin_url ?? null,
        website: c.website ?? null,
        city: c.city,
        sector: c.activity,
        source: AGENT_SOURCE,
        stage: firstStage,
        estimated_amount: 0,
        priority: c.score == null ? "moyenne" : c.score >= 75 ? "haute" : c.score >= 45 ? "moyenne" : "basse",
        next_follow_up: null,
        next_call_at: null,
        needs: notes.join("\n"),
        lost_reason: null,
        signed_at: null,
        is_demo: false,
        siren: c.siren,
        created_at: now,
        updated_at: now,
      });
      sirens.add(c.siren);
      names.add(key(c.name, c.city));
      count++;
    }
    const sources = d.settings.sources.includes(AGENT_SOURCE) ? d.settings.sources : [...d.settings.sources, AGENT_SOURCE];
    return { ...d, prospects: [...created, ...d.prospects], settings: { ...d.settings, sources } };
  });
  return { ok: true, value: { count, duplicates } };
}

// ---------------------------------------------------------------------------
// Équipe d'agents : emails, appels, agenda, plan du chef
// ---------------------------------------------------------------------------

function openStages(stages: Stage[]) {
  return stages.filter((s) => s.type === "open");
}

/** Étape suivante après un premier contact (« Contacté » par défaut). */
function contactedStage(stages: Stage[]) {
  const open = openStages(stages);
  return stages.find((s) => s.key === "contacte")?.key ?? open[1]?.key ?? open[0]?.key ?? stages[0].key;
}

function patchProspect(d: AppData, id: string, fn: (p: Prospect) => Prospect): Prospect[] {
  return d.prospects.map((p) => (p.id === id ? applyStageRules({ ...fn(p), updated_at: nowISO() }, d.settings.stages) : p));
}

function newInteraction(prospectId: string, type: InteractionType, notes: string): Interaction {
  const now = nowISO();
  return { id: crypto.randomUUID(), user_id: "local", prospect_id: prospectId, type, occurred_at: now, notes, created_at: now };
}

/** Enregistre les brouillons (remplace un brouillon non envoyé du même prospect). */
export function addDrafts(list: { prospect_id: string; to: string; subject: string; body: string }[]) {
  update((d) => {
    const ids = new Set(list.map((x) => x.prospect_id));
    const now = nowISO();
    const created: EmailDraft[] = list.map((x) => ({ id: crypto.randomUUID(), ...x, status: "draft", created_at: now, sent_at: null }));
    return { ...d, drafts: [...created, ...d.drafts.filter((x) => !(x.status === "draft" && ids.has(x.prospect_id)))] };
  });
}

export function updateDraft(id: string, patch: Partial<Pick<EmailDraft, "to" | "subject" | "body">>) {
  update((d) => ({ ...d, drafts: d.drafts.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
}

export function deleteDraft(id: string) {
  update((d) => ({ ...d, drafts: d.drafts.filter((x) => x.id !== id) }));
}

/** Après l'envoi : historique, passage en « Contacté » et relance programmée dans 3 jours ouvrés (agent Agenda). */
export function markDraftSent(id: string) {
  update((d) => {
    const draft = d.drafts.find((x) => x.id === id);
    if (!draft) return d;
    const followUp = addBusinessDaysYMD(todayYMD(), 3);
    const first = openStages(d.settings.stages)[0]?.key;
    return {
      ...d,
      drafts: d.drafts.map((x) => (x.id === id ? { ...x, status: "sent", sent_at: nowISO() } : x)),
      interactions: [newInteraction(draft.prospect_id, "email", `Email envoyé : « ${draft.subject} »`), ...d.interactions],
      prospects: patchProspect(d, draft.prospect_id, (p) => ({
        ...p,
        email: p.email ?? draft.to,
        stage: p.stage === first ? contactedStage(d.settings.stages) : p.stage,
        next_follow_up: followUp,
      })),
    };
  });
}

export type CallOutcome = "no_answer" | "talked" | "callback" | "meeting" | "not_interested";

export const CALL_OUTCOMES: { key: CallOutcome; label: string }[] = [
  { key: "no_answer", label: "Pas de réponse" },
  { key: "talked", label: "Échange, à relancer" },
  { key: "callback", label: "À rappeler" },
  { key: "meeting", label: "RDV fixé" },
  { key: "not_interested", label: "Pas intéressé" },
];

/**
 * Résultat d'un appel : historique + mise à jour automatique de l'étape et de l'agenda.
 * `at` (ISO) est obligatoire pour « À rappeler » et « RDV fixé ».
 */
export function logCall(prospectId: string, outcome: CallOutcome, opts: { at?: string | null; notes?: string } = {}): Result {
  if ((outcome === "callback" || outcome === "meeting") && !opts.at) return { ok: false, error: "Choisis une date." };
  const label = CALL_OUTCOMES.find((o) => o.key === outcome)!.label;
  update((d) => {
    const today = todayYMD();
    const stages = d.settings.stages;
    const lost = stages.find((s) => s.type === "lost")?.key;
    const meetingStage = stages.find((s) => s.key === "call")?.key ?? contactedStage(stages);
    return {
      ...d,
      interactions: [newInteraction(prospectId, "call", [label, opts.notes?.trim()].filter(Boolean).join(" — ")), ...d.interactions],
      prospects: patchProspect(d, prospectId, (p) => {
        switch (outcome) {
          case "no_answer":
            return { ...p, next_follow_up: addBusinessDaysYMD(today, 1) };
          case "talked":
            return { ...p, stage: p.stage === openStages(stages)[0]?.key ? contactedStage(stages) : p.stage, next_follow_up: addBusinessDaysYMD(today, 5) };
          case "callback":
            return { ...p, stage: p.stage === openStages(stages)[0]?.key ? contactedStage(stages) : p.stage, next_call_at: opts.at!, next_follow_up: null };
          case "meeting":
            return { ...p, stage: meetingStage, next_call_at: opts.at!, next_follow_up: null };
          case "not_interested":
            return { ...p, stage: lost ?? p.stage, lost_reason: "Pas intéressé", next_follow_up: null, next_call_at: null };
        }
      }),
    };
  });
  return { ok: true, value: undefined };
}

/**
 * Agent Agenda : programme une relance pour chaque prospect en cours qui n'en a pas,
 * et nettoie l'agenda des prospects signés ou perdus. Renvoie le nombre de changements.
 */
export function runAgendaAgent(): { scheduled: number; cleaned: number } {
  let scheduled = 0;
  let cleaned = 0;
  update((d) => {
    const today = todayYMD();
    const nowIso = nowISO();
    const first = openStages(d.settings.stages)[0]?.key;
    const type = new Map(d.settings.stages.map((s) => [s.key, s.type]));
    const prospects = d.prospects.map((p) => {
      const t = type.get(p.stage) ?? "open";
      if (t !== "open") {
        if (p.next_follow_up || p.next_call_at) {
          cleaned++;
          return { ...p, next_follow_up: null, next_call_at: null, updated_at: nowIso };
        }
        return p;
      }
      const hasCall = p.next_call_at && p.next_call_at > nowIso;
      if (p.stage !== first && !p.next_follow_up && !hasCall) {
        scheduled++;
        return { ...p, next_follow_up: addBusinessDaysYMD(today, 3), updated_at: nowIso };
      }
      return p;
    });
    return scheduled || cleaned ? { ...d, prospects } : d;
  });
  return { scheduled, cleaned };
}

/** Coordonnées trouvées par l'agent (ne remplace jamais une valeur déjà saisie). */
export function applyEnrichment(
  prospectId: string,
  e: { website?: string | null; phone?: string | null; email?: string | null; linkedin_url?: string | null; summary?: string | null },
) {
  update((d) => ({
    ...d,
    prospects: patchProspect(d, prospectId, (p) => ({
      ...p,
      website: p.website ?? e.website ?? null,
      phone: p.phone ?? e.phone ?? null,
      email: p.email ?? e.email ?? null,
      linkedin_url: p.linkedin_url ?? e.linkedin_url ?? null,
      needs:
        e.summary && !p.needs?.includes("Activité : ") ? [p.needs, `Activité : ${e.summary}`].filter(Boolean).join("\n") : p.needs,
    })),
  }));
}

export function savePlan(plan: TeamPlan | null) {
  update((d) => ({ ...d, plan }));
}

export function updateTask(id: string, patch: Partial<TeamTask>) {
  update((d) => (d.plan ? { ...d, plan: { ...d.plan, tasks: d.plan.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) } } : d));
}

export function loadDemoData(): Result<number> {
  const demo = buildDemoData();
  let already = false;
  update((d) => {
    if (d.prospects.some((p) => p.is_demo)) {
      already = true;
      return d;
    }
    return { ...d, prospects: [...demo.prospects, ...d.prospects], interactions: [...demo.interactions, ...d.interactions] };
  });
  if (already) return { ok: false, error: "Les données de démo sont déjà chargées." };
  return { ok: true, value: demo.prospects.length, message: `${demo.prospects.length} prospects de démo chargés` };
}

export function clearDemoData(): Result {
  update((d) => {
    const demoIds = new Set(d.prospects.filter((p) => p.is_demo).map((p) => p.id));
    return {
      ...d,
      prospects: d.prospects.filter((p) => !p.is_demo),
      interactions: d.interactions.filter((i) => !demoIds.has(i.prospect_id)),
      drafts: d.drafts.filter((x) => !demoIds.has(x.prospect_id)),
    };
  });
  return { ok: true, value: undefined, message: "Données de démo supprimées" };
}

// ---------------------------------------------------------------------------
// Sauvegarde / restauration
// ---------------------------------------------------------------------------

export function exportBackup() {
  const data = getSnapshot();
  if (!data) return;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ronyia-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function restoreBackup(file: File): Promise<Result> {
  try {
    const parsed = JSON.parse(await file.text());
    if (!isAppData(parsed)) return { ok: false, error: "Ce fichier n'est pas une sauvegarde RonyIA." };
    // Une sauvegarde est restaurée telle quelle (démo incluse si elle en contenait).
    update(() => migrate({ ...parsed, version: Math.max(2, Number(parsed.version) || 2) }));
    return { ok: true, value: undefined, message: `${parsed.prospects.length} prospects restaurés` };
  } catch {
    return { ok: false, error: "Fichier illisible." };
  }
}

export function resetAll(withDemo: boolean) {
  update(() => freshData(withDemo));
}
