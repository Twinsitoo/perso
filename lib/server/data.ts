import type { EmailDraft, TeamPlan } from "@/lib/agent/types";
import type { AppData } from "@/lib/core/data";
import { diffData, type DataDiff } from "@/lib/core/diff";
import { MissingColumnError, removeIds, selectAll, upsert } from "@/lib/server/supabase";
import type { Interaction, Prospect, Settings } from "@/types/database";

/**
 * Données de l'app dans Supabase : une table par collection + une table clé/valeur
 * (réglages, plan du jour). Même forme qu'AppData côté navigateur.
 */
export const DATA_VERSION = 3;

const iso = (v: string | null | undefined) => (v ? new Date(v).toISOString() : null);

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function prospectFromRow(r: Prospect): Prospect {
  return {
    ...r,
    google_rating: num(r.google_rating),
    revenue: num(r.revenue),
    estimated_amount: Number(r.estimated_amount) || 0,
    next_follow_up: r.next_follow_up ? r.next_follow_up.slice(0, 10) : null,
    next_call_at: iso(r.next_call_at),
    signed_at: iso(r.signed_at),
    created_at: iso(r.created_at)!,
    updated_at: iso(r.updated_at)!,
  };
}

function interactionFromRow(r: Interaction): Interaction {
  return { ...r, occurred_at: iso(r.occurred_at)!, created_at: iso(r.created_at)! };
}

type DraftRow = Omit<EmailDraft, "to"> & { to_email: string };

function draftFromRow({ to_email, ...r }: DraftRow): EmailDraft {
  return { ...r, to: to_email, created_at: iso(r.created_at)!, sent_at: iso(r.sent_at) };
}

/** Colonnes explicites : Supabase exige les mêmes clés pour toutes les lignes d'un envoi groupé. */
function pick<T extends object>(row: T, cols: readonly string[]) {
  const r = row as Record<string, unknown>;
  return Object.fromEntries(cols.map((c) => [c, r[c] ?? null]));
}

const PROSPECT_COLS = [
  "id", "user_id", "company", "contact_name", "job_title", "email", "phone", "linkedin_url", "website", "city", "sector",
  "source", "stage", "estimated_amount", "priority", "next_follow_up", "next_call_at", "needs", "lost_reason", "signed_at",
  "is_demo", "siren", "created_at", "updated_at",
] as const;
/** Colonnes ajoutées depuis (migrations supabase/migrations/2026-12-09-*.sql). */
const PROSPECT_COLS_NEW = [
  "address", "mobile_perso", "legal_form", "google_rating", "google_reviews", "google_place_id", "establishments",
  "headcount", "revenue", "call_status", "call_attempts", "video_url",
] as const;
/** Colonnes absentes de la base (migration pas encore exécutée) : on enregistre sans elles, le reste passe. */
const missingCols = new Set<string>();
const INTERACTION_COLS = ["id", "user_id", "prospect_id", "type", "occurred_at", "notes", "created_at"] as const;
const DRAFT_COLS = ["id", "prospect_id", "to_email", "subject", "body", "status", "created_at", "sent_at"] as const;

function draftToRow({ to, ...d }: EmailDraft) {
  return pick({ ...d, to_email: to }, DRAFT_COLS);
}

function prospectCols(): string[] {
  return [...PROSPECT_COLS, ...PROSPECT_COLS_NEW.filter((c) => !missingCols.has(c))];
}

function prospectToRow(p: Prospect, cols: readonly string[] = prospectCols()) {
  return pick({ ...p, estimated_amount: Number(p.estimated_amount) || 0, is_demo: Boolean(p.is_demo) }, cols);
}

async function upsertProspects(list: Prospect[]) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await upsert("prospects", list.map((p) => prospectToRow(p)));
    } catch (e) {
      if (!(e instanceof MissingColumnError) || attempt > PROSPECT_COLS_NEW.length) throw e;
      // « Could not find the 'video_url' column » : on retire juste cette colonne ; sinon toutes les nouvelles
      const col = /'([a-z_]+)' column/.exec(e.message)?.[1];
      const known = PROSPECT_COLS_NEW.find((c) => c === col);
      if (known) missingCols.add(known);
      else PROSPECT_COLS_NEW.forEach((c) => missingCols.add(c));
      console.error(`supabase : colonne ${col ?? "récente"} absente de prospects, exécute les migrations de supabase/migrations`);
    }
  }
}

function interactionToRow(i: Interaction) {
  return pick(i, INTERACTION_COLS);
}

type KV = { key: string; value: unknown };

/** Toutes les données ; null si la base n'a jamais reçu de données (première connexion). */
export async function loadData(): Promise<AppData | null> {
  const [prospects, interactions, drafts, kv] = await Promise.all([
    selectAll<Prospect>("prospects", "select=*&order=created_at.desc"),
    selectAll<Interaction>("interactions", "select=*&order=occurred_at.desc"),
    selectAll<DraftRow>("drafts", "select=*&order=created_at.desc"),
    selectAll<KV>("app_state", "select=key,value&key=in.(settings,plan)"),
  ]);
  const settings = kv.find((x) => x.key === "settings")?.value as Settings | undefined;
  if (!settings) return null;
  return {
    version: DATA_VERSION,
    prospects: prospects.map(prospectFromRow),
    interactions: interactions.map(interactionFromRow),
    drafts: drafts.map(draftFromRow),
    settings,
    plan: (kv.find((x) => x.key === "plan")?.value as TeamPlan | null | undefined) ?? null,
  };
}

/** Écrit uniquement ce qui a changé. */
export async function saveDiff(d: DataDiff) {
  // Corbeille : avant de supprimer des prospects, on garde une copie complète dans la base
  if (d.remove.prospects.length) {
    const gone = new Set(d.remove.prospects);
    const current = await loadData().catch(() => null);
    const prospects = current?.prospects.filter((p) => gone.has(p.id) && !p.is_demo) ?? [];
    if (prospects.length) {
      const interactions = current!.interactions.filter((i) => gone.has(i.prospect_id));
      await upsert("app_state", [{ key: `corbeille:${new Date().toISOString()}`, value: { prospects, interactions }, updated_at: new Date().toISOString() }], "key");
    }
  }
  // Suppressions d'abord, puis prospects avant leurs historiques et brouillons
  await Promise.all([removeIds("interactions", d.remove.interactions), removeIds("drafts", d.remove.drafts)]);
  await removeIds("prospects", d.remove.prospects);
  if (d.upsert.prospects.length) await upsertProspects(d.upsert.prospects);
  await Promise.all([
    d.upsert.interactions.length ? upsert("interactions", d.upsert.interactions.map(interactionToRow)) : null,
    d.upsert.drafts.length ? upsert("drafts", d.upsert.drafts.map(draftToRow)) : null,
  ]);
  const kv: (KV & { updated_at: string })[] = [];
  const now = new Date().toISOString();
  if (d.settings) kv.push({ key: "settings", value: d.settings, updated_at: now });
  if ("plan" in d) kv.push({ key: "plan", value: d.plan ?? null, updated_at: now });
  if (kv.length) await upsert("app_state", kv, "key");
}

/** Applique une opération sur les données et n'enregistre que la différence. */
export async function mutate<T>(fn: (d: AppData) => Promise<{ data: AppData; result: T }> | { data: AppData; result: T }): Promise<T> {
  const before = await loadData();
  if (!before) throw new Error("La base est vide : ouvre l'app une fois pour y envoyer tes données.");
  const { data, result } = await fn(before);
  if (data !== before) await saveDiff(diffData(before, data));
  return result;
}

/** Garde-fous sur ce que le navigateur envoie. */
export function sanitizeDiff(raw: unknown): DataDiff | null {
  const d = raw as DataDiff;
  if (!d || typeof d !== "object" || !d.upsert || !d.remove) return null;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const ids = (v: unknown) => arr(v).filter((x): x is string => typeof x === "string" && x.length <= 100);
  const rows = <T extends { id?: unknown }>(v: unknown) => arr(v).filter((x): x is T => Boolean(x && typeof (x as T).id === "string"));
  const out: DataDiff = {
    upsert: {
      prospects: rows<Prospect>(d.upsert.prospects).filter((p) => typeof p.company === "string" && typeof p.stage === "string"),
      interactions: rows<Interaction>(d.upsert.interactions).filter((i) => typeof i.prospect_id === "string"),
      drafts: rows<EmailDraft>(d.upsert.drafts).filter((x) => typeof x.prospect_id === "string" && typeof x.to === "string"),
    },
    remove: { prospects: ids(d.remove.prospects), interactions: ids(d.remove.interactions), drafts: ids(d.remove.drafts) },
  };
  if (d.settings && Array.isArray(d.settings.stages)) out.settings = d.settings;
  if ("plan" in d) out.plan = d.plan && typeof d.plan === "object" ? d.plan : null;
  return out;
}
