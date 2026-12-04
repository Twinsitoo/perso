import type { AppData } from "@/lib/core/data";
import type { EmailDraft, TeamPlan } from "@/lib/agent/types";
import type { Interaction, Prospect, Settings } from "@/types/database";

/**
 * Différence entre deux états des données : seules les lignes réellement modifiées
 * sont envoyées à la base, pour que l'app et le moteur n8n puissent écrire en même temps
 * sans écraser le travail de l'autre.
 */
export type DataDiff = {
  upsert: { prospects: Prospect[]; interactions: Interaction[]; drafts: EmailDraft[] };
  remove: { prospects: string[]; interactions: string[]; drafts: string[] };
  settings?: Settings;
  /** Présent (éventuellement null) seulement si le plan a changé. */
  plan?: TeamPlan | null;
};

export const COLLECTIONS = ["prospects", "interactions", "drafts"] as const;
export type Collection = (typeof COLLECTIONS)[number];

export function emptyDiff(): DataDiff {
  return { upsert: { prospects: [], interactions: [], drafts: [] }, remove: { prospects: [], interactions: [], drafts: [] } };
}

function diffRows<T extends { id: string }>(before: T[], after: T[]) {
  const upsert: T[] = [];
  const remove: string[] = [];
  if (before === after) return { upsert, remove };
  const prev = new Map(before.map((r) => [r.id, r]));
  const seen = new Set<string>();
  for (const row of after) {
    seen.add(row.id);
    if (prev.get(row.id) !== row) upsert.push(row);
  }
  for (const row of before) if (!seen.has(row.id)) remove.push(row.id);
  return { upsert, remove };
}

/** Lignes ajoutées / modifiées / supprimées (comparaison par référence : les opérations ne recréent que ce qu'elles changent). */
export function diffData(before: AppData | null, after: AppData): DataDiff {
  const base: AppData = before ?? { ...after, prospects: [], interactions: [], drafts: [], plan: null };
  const d = emptyDiff();
  for (const c of COLLECTIONS) {
    const r = diffRows<{ id: string }>(base[c], after[c]);
    (d.upsert[c] as { id: string }[]) = r.upsert;
    d.remove[c] = r.remove;
  }
  if (!before || before.settings !== after.settings) d.settings = after.settings;
  if (!before || before.plan !== after.plan) d.plan = after.plan;
  return d;
}

/** Fusionne deux différences successives (la plus récente l'emporte). */
export function mergeDiff(a: DataDiff, b: DataDiff): DataDiff {
  const out = emptyDiff();
  for (const c of COLLECTIONS) {
    const rows = new Map<string, { id: string }>((a.upsert[c] as { id: string }[]).map((r) => [r.id, r]));
    const removed = new Set(a.remove[c]);
    for (const r of b.upsert[c] as { id: string }[]) {
      rows.set(r.id, r);
      removed.delete(r.id);
    }
    for (const id of b.remove[c]) {
      rows.delete(id);
      removed.add(id);
    }
    (out.upsert[c] as { id: string }[]) = [...rows.values()];
    out.remove[c] = [...removed];
  }
  const settings = b.settings ?? a.settings;
  if (settings) out.settings = settings;
  if ("plan" in b) out.plan = b.plan;
  else if ("plan" in a) out.plan = a.plan;
  return out;
}

export function isEmptyDiff(d: DataDiff) {
  return COLLECTIONS.every((c) => !d.upsert[c].length && !d.remove[c].length) && !d.settings && !("plan" in d);
}
