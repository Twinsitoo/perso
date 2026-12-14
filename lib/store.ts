"use client";

import { useSyncExternalStore } from "react";
import { CHECK_PREFIX, applyManagerChecksOp, replaceManager, type ManagerCheckResult } from "@/lib/core/verify";
import { DEAD_MANAGER_REASON, DEAD_PHONE_REASON, isDead, reachOf } from "@/lib/core/reach";
import { DEFAULT_SOURCES, DEFAULT_STAGES } from "@/lib/constants";
import {
  addCompaniesOp,
  addDraftsOp,
  addPlacesOp,
  doNotCallOp,
  type PlaceResult,
  agendaOp,
  agentSettings,
  applyEnrichmentOp,
  applyStageRules,
  nowISO,
  openStages,
  patchProspect,
  setAsideOp,
  type AppData,
} from "@/lib/core/data";
import { buildDemoData } from "@/lib/demo-data";
import { prospectSchema, type ProspectInput } from "@/lib/validation";
import type { AgentSettings, Company, EmailDraft, TeamPlan, TeamTask } from "@/lib/agent/types";
import { addBusinessDaysYMD, todayYMD, toYMD } from "@/lib/format";
import type { CallStatus, Interaction, InteractionType, Objection, Prospect, ScoringWeights, Settings, Stage } from "@/types/database";
import { blocklistOf, duplicateIndex, isBlocked } from "@/lib/core/dnc";
import { testNotes, type TestResult } from "@/lib/core/test-call";
import { callNotes, nextRetry, statusFor, type CallResultInput } from "@/lib/core/calls";
import { followUpTemplate, mailChain } from "@/lib/core/followup";
import { appendCallLog, notifyLocalChange, onRemoteData, registerReader, type CallLogEntry } from "@/lib/sync";

export { AGENT_SOURCE, agentSettings, type AppData } from "@/lib/core/data";

/**
 * Données de l'app : en mémoire, en cache dans le navigateur (localStorage) et,
 * si Supabase est configuré, synchronisées avec la base partagée avec n8n (voir lib/sync.ts).
 */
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
  const next = fn(current);
  if (next === current) return;
  state = next;
  persist(state);
  listeners.forEach((l) => l());
  notifyLocalChange(current, next);
}

registerReader(() => getSnapshot());

/** Remplace les données par celles de la base partagée (changements faits par n8n / un autre appareil). */
onRemoteData((data) => {
  state = data;
  persist(data);
  listeners.forEach((l) => l());
});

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

/** Résultats du registre : gérant confirmé, remplacé par le gérant actuel, ou entreprise fermée. */
export function applyManagerChecks(results: ManagerCheckResult[]) {
  let out = { ok: 0, changed: 0, closed: 0 };
  update((d) => {
    const r = applyManagerChecksOp(d, results, todayYMD());
    out = { ok: r.ok, changed: r.changed, closed: r.closed };
    return r.data;
  });
  return out;
}

/** Au téléphone : « ce n'est plus le gérant ». On garde une trace de l'ancien et on met le nouveau s'il est donné. */
export function markNotManager(id: string, newName: string | null): Result<null> {
  const p = getData()?.prospects.find((x) => x.id === id);
  if (!p) return { ok: false, error: "Prospect introuvable." };
  update((d) => ({
    ...d,
    prospects: patchProspect(d, id, (x) => {
      const q = replaceManager(x, newName?.trim() ? { name: newName.trim(), role: null } : null);
      const lines = (q.needs ?? "").split("\n").filter((l) => l && !l.startsWith(CHECK_PREFIX));
      return { ...q, needs: [...lines, `${CHECK_PREFIX}change ${todayYMD()}`].join("\n") };
    }),
  }));
  return { ok: true, value: null };
}

/** Fiches en cours « mortes » : sans numéro ou sans nom du gérant. */
export function deadProspects(d: AppData): Prospect[] {
  const open = new Set(d.settings.stages.filter((st) => st.type === "open").map((st) => st.key));
  return d.prospects.filter((p) => open.has(p.stage) && isDead(p));
}

/** Écarte les fiches mortes en cours (étape « Perdu » avec le motif) : rien n'est supprimé, elles restent consultables. */
export function setAsideDead(): Result<{ count: number }> {
  let count = 0;
  update((d) => {
    const reasons = new Map(deadProspects(d).map((p) => [p.id, reachOf(p).phone ? DEAD_MANAGER_REASON : DEAD_PHONE_REASON]));
    const r = setAsideOp(d, reasons);
    count = r.count;
    return r.data;
  });
  return count ? { ok: true, value: { count } } : { ok: false, error: "Aucune fiche morte en cours." };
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
  let blocked = 0;
  let duplicates = 0;
  update((d) => {
    const now = nowISO();
    const dupes = duplicateIndex(d.prospects);
    const bl = blocklistOf(d.settings);
    const fresh = valid.filter((input) => {
      if (isBlocked(bl, input)) return (blocked++, false);
      if (dupes.has(input)) return (duplicates++, false);
      dupes.add(input);
      return true;
    });
    const created = fresh.map((input) =>
      applyStageRules(
        {
          id: crypto.randomUUID(),
          user_id: "local",
          ...input,
          call_status: input.call_status ?? "a_appeler",
          call_attempts: 0,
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
  const count = valid.length - blocked - duplicates;
  const extra = [duplicates ? `${duplicates} doublon${duplicates > 1 ? "s" : ""} ignoré${duplicates > 1 ? "s" : ""}` : "", blocked ? `${blocked} sur la liste « ne plus appeler »` : ""].filter(Boolean).join(", ");
  return { ok: true, value: { count, skipped: skipped + blocked + duplicates }, message: extra || undefined };
}

/** Statut d'appel choisi à la main sur la fiche (« ne plus appeler » passe par doNotCall). */
export function setCallStatus(id: string, status: CallStatus) {
  if (status === "ne_plus_appeler") return doNotCall(id);
  update((d) => ({ ...d, prospects: patchProspect(d, id, (p) => ({ ...p, call_status: status })) }));
}

/** Ajoute le prospect à la liste « ne plus appeler » (définitif : il ne reviendra plus, même réimporté). */
export function doNotCall(id: string, reason?: string) {
  update((d) => doNotCallOp(d, id, reason));
}

/** Ajoute des établissements trouvés sur Google Maps. */
export function addPlaces(places: PlaceResult[], sector: string): Result<{ count: number; skipped: number }> {
  let r = { count: 0, skipped: 0 };
  update((d) => {
    const res = addPlacesOp(d, places, sector);
    r = { count: res.count, skipped: res.skipped };
    return res.data;
  });
  return { ok: true, value: r };
}

export function saveScoring(weights: Partial<ScoringWeights>): Result {
  update((d) => ({ ...d, settings: { ...d.settings, scoring: { ...d.settings.scoring, ...weights }, updated_at: nowISO() } }));
  return { ok: true, value: undefined };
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

export function saveAgentSettings(patch: Partial<AgentSettings>): Result {
  update((d) => ({
    ...d,
    settings: { ...d.settings, agent: { ...agentSettings(d.settings), ...patch }, updated_at: nowISO() },
  }));
  return { ok: true, value: undefined };
}

/** Ajoute au pipeline (étape « Nouveau ») les entreprises choisies, sans doublon (SIREN ou nom + ville). */
export function addCompaniesAsProspects(companies: Company[]): Result<{ count: number; duplicates: number }> {
  let count = 0;
  let duplicates = 0;
  update((d) => {
    const r = addCompaniesOp(d, companies);
    count = r.count;
    duplicates = r.duplicates;
    return r.data;
  });
  return { ok: true, value: { count, duplicates } };
}

// ---------------------------------------------------------------------------
// Équipe d'agents : emails, appels, agenda, plan du chef
// ---------------------------------------------------------------------------

/** Étape suivante après un premier contact (« Contacté » par défaut). */
function contactedStage(stages: Stage[]) {
  const open = openStages(stages);
  return stages.find((s) => s.key === "contacte")?.key ?? open[1]?.key ?? open[0]?.key ?? stages[0].key;
}

function newInteraction(prospectId: string, type: InteractionType, notes: string): Interaction {
  const now = nowISO();
  return { id: crypto.randomUUID(), user_id: "local", prospect_id: prospectId, type, occurred_at: now, notes, created_at: now };
}

/** Enregistre les brouillons (remplace un brouillon non envoyé du même prospect). */
export function addDrafts(list: { prospect_id: string; to: string; subject: string; body: string }[]) {
  update((d) => addDraftsOp(d, list));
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
        // email de suivi d'un « envoyez un mail » : la relance téléphonique J+2 est déjà programmée
        next_follow_up: p.call_status === "envoyez_mail" && p.next_follow_up ? p.next_follow_up : followUp,
      })),
    };
  });
}

export { CALL_OUTCOMES, type CallOutcome } from "@/lib/core/calls";

/** Test appel (appel « client lambda » à une heure chargée) : enregistré dans l'historique, sans toucher au pipeline. */
export function logTest(prospectId: string, result: TestResult, opts: { at?: string | null; note?: string | null } = {}) {
  update((d) => {
    const i = newInteraction(prospectId, "test", testNotes(result, opts.note));
    if (opts.at) i.occurred_at = opts.at;
    return { ...d, interactions: [i, ...d.interactions] };
  });
}

/**
 * Résultat d'un appel (mode session, touches 1 à 7) : historique + statut d'appel + étape + agenda.
 * - pas décroché : rappel auto le jour ouvré suivant à une autre heure, « froid » après 4 essais ;
 * - barrage / rappeler : rappel à la date choisie ;
 * - envoyez un mail : email noté, relance à J+3 ;
 * - RDV pris : RDV Google Meet (date, email, besoin principal) ;
 * - pas intéressé : perdu ; ne plus appeler : liste de blocage définitive.
 */
export function logCall(prospectId: string, r: CallResultInput): Result<{ cold: boolean; draftId: string | null }> {
  if ((r.outcome === "rappeler" || r.outcome === "rdv") && !(r.at || r.meeting?.at)) return { ok: false, error: "Choisis une date." };
  let cold = false;
  let draftId: string | null = null;
  let entry: CallLogEntry | null = null;
  update((d0) => {
    const today = todayYMD();
    const stages = d0.settings.stages;
    const first = openStages(stages)[0]?.key;
    const lost = stages.find((s) => s.type === "lost")?.key;
    const meetingStage = stages.find((s) => s.key === "call")?.key ?? contactedStage(stages);
    const now = nowISO();
    const d = r.outcome === "ne_plus_appeler" ? doNotCallOp(d0, prospectId, r.objection ?? r.note ?? "Demande du prospect") : d0;
    const before = d.prospects.find((p) => p.id === prospectId);
    if (!before) return d0;
    const attempts = (before.call_attempts ?? 0) + (r.outcome === "pas_decroche" ? 1 : 0);
    // Relance après « envoyez un mail » : J+2, puis J+5, puis froid
    const chain = r.outcome === "pas_decroche" || r.outcome === "barrage" ? mailChain(d.interactions, prospectId) : null;
    const chainEnd = Boolean(chain && chain.followUps >= 1);
    const status = chainEnd ? "froid" : statusFor(r.outcome, attempts);
    cold = status === "froid";
    let drafts = d.drafts;
    if (r.outcome === "envoyez_mail") {
      const to = r.email?.trim() || before.email || "";
      const mail = followUpTemplate(before, { problem: r.problem ?? r.note }, agentSettings(d.settings).sender_name);
      const withDraft = addDraftsOp(d, [{ prospect_id: prospectId, to, ...mail }]);
      drafts = withDraft.drafts;
      draftId = drafts[0]?.id ?? null;
    }
    const extra: Interaction[] = [];
    if (r.outcome === "rdv" && r.meeting) {
      extra.push({ ...newInteraction(prospectId, "rdv", ["RDV Google Meet", r.meeting.need ? `Besoin : ${r.meeting.need}` : null, r.meeting.email ? `Email : ${r.meeting.email}` : null].filter(Boolean).join(" — ")), occurred_at: r.meeting.at });
    }
    entry = { prospect_id: prospectId, company: before.company, phone: before.phone, outcome: r.outcome, objection: r.objection ?? null, note: r.note?.trim() || null, called_at: now };
    const contacted = (p: Prospect) => (p.stage === first ? contactedStage(stages) : p.stage);
    return {
      ...d,
      drafts,
      interactions: [newInteraction(prospectId, "call", callNotes(r)), ...extra, ...d.interactions],
      prospects: patchProspect(d, prospectId, (p) => {
        const base = { ...p, call_status: status, call_attempts: attempts, email: r.email?.trim() || r.meeting?.email?.trim() || p.email };
        switch (r.outcome) {
          case "pas_decroche":
          case "barrage": {
            if (cold) return { ...base, next_call_at: null, next_follow_up: null };
            if (chain) return { ...base, next_call_at: nextRetry(p, attempts, new Date(), addBusinessDaysYMD(toYMD(chain.mailAt), 5)), next_follow_up: null };
            if (r.outcome === "barrage") return { ...base, next_call_at: r.at ?? nextRetry(p, attempts), next_follow_up: null };
            return { ...base, next_call_at: nextRetry(p, attempts), next_follow_up: null };
          }
          case "rappeler":
            return { ...base, stage: contacted(p), next_call_at: r.at!, next_follow_up: null };
          case "envoyez_mail":
            return { ...base, stage: contacted(p), next_call_at: null, next_follow_up: addBusinessDaysYMD(today, 2) };
          case "rdv": {
            const need = r.meeting?.need?.trim();
            const needs = need
              ? [`Besoin principal : ${need}`, ...(p.needs ?? "").split("\n").filter((l) => l && !l.startsWith("Besoin principal : "))].join("\n")
              : p.needs;
            return { ...base, stage: meetingStage, next_call_at: r.meeting?.at ?? r.at!, next_follow_up: null, needs };
          }
          case "pas_interesse":
            return { ...base, stage: lost ?? p.stage, lost_reason: "Pas intéressé", next_follow_up: null, next_call_at: null };
          case "ne_plus_appeler":
            return { ...base, call_status: "ne_plus_appeler", next_follow_up: null, next_call_at: null };
        }
      }),
    };
  });
  if (entry) void appendCallLog(entry);
  return { ok: true, value: { cold, draftId } };
}

export function saveCallScripts(scripts: Partial<Record<string, string>>, objections: Objection[]): Result {
  const clean = objections.map((o) => ({ label: o.label.trim(), answer: o.answer.trim() })).filter((o) => o.label && o.answer);
  update((d) => ({ ...d, settings: { ...d.settings, call_scripts: scripts, objections: clean, updated_at: nowISO() } }));
  return { ok: true, value: undefined };
}

export function setDailyCallGoal(goal: number) {
  update((d) => ({ ...d, settings: { ...d.settings, daily_call_goal: Math.max(1, Math.min(500, Math.round(goal))) } }));
}

/**
 * Agent Agenda : programme une relance pour chaque prospect en cours qui n'en a pas,
 * et nettoie l'agenda des prospects signés ou perdus. Renvoie le nombre de changements.
 */
export function runAgendaAgent(): { scheduled: number; cleaned: number } {
  let scheduled = 0;
  let cleaned = 0;
  update((d) => {
    const r = agendaOp(d);
    scheduled = r.scheduled;
    cleaned = r.cleaned;
    return r.data;
  });
  return { scheduled, cleaned };
}

/** Coordonnées trouvées par l'agent (ne remplace jamais une valeur déjà saisie). */
export function applyEnrichment(
  prospectId: string,
  e: Parameters<typeof applyEnrichmentOp>[2],
) {
  update((d) => applyEnrichmentOp(d, prospectId, e));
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
    if (!isAppData(parsed)) return { ok: false, error: "Ce fichier n'est pas une sauvegarde TwinIA." };
    // Une sauvegarde est restaurée telle quelle (démo incluse si elle en contenait).
    update(() => migrate({ ...parsed, version: Math.max(2, Number(parsed.version) || 2) }));
    return { ok: true, value: undefined, message: `${parsed.prospects.length} prospects restaurés` };
  } catch {
    return { ok: false, error: "Fichier illisible." };
  }
}

/** Copie de secours gardée par la synchro (prospects de cet appareil absents de la base). */
const SYNC_BACKUP_KEY = "ronyia:data:avant-synchro";

/** Prospects de la copie de secours qui ne sont plus dans les données actuelles. */
export function syncBackupMissing(): number {
  try {
    const raw = window.localStorage.getItem(SYNC_BACKUP_KEY);
    const current = getSnapshot();
    if (!raw || !current) return 0;
    const backup = JSON.parse(raw) as AppData;
    const ids = new Set(current.prospects.map((p) => p.id));
    return (backup.prospects ?? []).filter((p) => !p.is_demo && !ids.has(p.id)).length;
  } catch {
    return 0;
  }
}

/** Remet les prospects de la copie de secours absents d'ici (avec leur historique). Ne remplace rien. */
export function recoverSyncBackup(): Result {
  try {
    const raw = window.localStorage.getItem(SYNC_BACKUP_KEY);
    if (!raw) return { ok: false, error: "Aucune copie de secours dans ce navigateur." };
    const backup = JSON.parse(raw) as AppData;
    let added = 0;
    update((d) => {
      const ids = new Set(d.prospects.map((p) => p.id));
      const missing = (backup.prospects ?? []).filter((p) => !p.is_demo && !ids.has(p.id));
      added = missing.length;
      if (!added) return d;
      const back = new Set(missing.map((p) => p.id));
      const has = <T extends { id: string }>(list: T[]) => new Set(list.map((x) => x.id));
      const inter = has(d.interactions);
      const drafts = has(d.drafts);
      return {
        ...d,
        prospects: [...d.prospects, ...missing],
        interactions: [...d.interactions, ...(backup.interactions ?? []).filter((i) => back.has(i.prospect_id) && !inter.has(i.id))],
        drafts: [...d.drafts, ...(backup.drafts ?? []).filter((x) => back.has(x.prospect_id) && !drafts.has(x.id))],
      };
    });
    if (!added) return { ok: false, error: "Rien à récupérer : tous les prospects de la copie sont déjà là." };
    return { ok: true, value: undefined, message: `${added} prospect(s) récupéré(s)` };
  } catch {
    return { ok: false, error: "Copie de secours illisible." };
  }
}

/**
 * Vide tous les prospects (et leurs historiques, brouillons et le plan du jour) sans toucher aux réglages :
 * code d'accès, secteurs, scripts, liste « ne plus appeler »… restent. Côté base, la synchro met d'abord
 * une copie des prospects supprimés dans la corbeille (app_state « corbeille:… »).
 */
export function clearProspects(): Result<number> {
  let removed = 0;
  update((d) => {
    removed = d.prospects.length;
    return { ...d, prospects: [], interactions: [], drafts: [], plan: null };
  });
  return { ok: true, value: removed, message: `${removed} prospect${removed > 1 ? "s" : ""} supprimé${removed > 1 ? "s" : ""}` };
}

export function resetAll(withDemo: boolean) {
  update(() => freshData(withDemo));
}
