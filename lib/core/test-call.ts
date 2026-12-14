import type { Interaction, Prospect } from "@/types/database";
import { targetSectorOf, type TargetSector } from "@/lib/core/score";

/**
 * « Test appel » : avant de prospecter, Rony appelle l'établissement comme un client lambda, à une heure chargée.
 * Le test est une interaction de type « test » ; la 1re ligne des notes porte le résultat (« Résultat : Pas décroché »).
 * Un test raté donne l'accroche la plus forte et un bonus de score.
 */

export type TestResult = "decroche" | "pas_decroche" | "messagerie" | "attente";

export const TEST_RESULTS: { key: TestResult; label: string; failed: boolean; shortcut: string }[] = [
  { key: "pas_decroche", label: "Pas décroché", failed: true, shortcut: "1" },
  { key: "messagerie", label: "Messagerie", failed: true, shortcut: "2" },
  { key: "attente", label: "Attente longue", failed: true, shortcut: "3" },
  { key: "decroche", label: "Décroché", failed: false, shortcut: "4" },
];

const PREFIX = "Résultat : ";

export function testNotes(result: TestResult, note?: string | null) {
  const label = TEST_RESULTS.find((r) => r.key === result)!.label;
  return [PREFIX + label, note?.trim()].filter(Boolean).join("\n");
}

export type TestCall = { at: string; result: TestResult; failed: boolean; note: string | null };

export function parseTest(i: Interaction): TestCall | null {
  if (i.type !== "test") return null;
  const [first, ...rest] = (i.notes ?? "").split("\n");
  const r = TEST_RESULTS.find((x) => first === PREFIX + x.label);
  if (!r) return null;
  return { at: i.occurred_at, result: r.key, failed: r.failed, note: rest.join("\n").trim() || null };
}

/** Dernier test de chaque prospect (index calculé une fois par liste d'interactions). */
const cache = new WeakMap<Interaction[], Map<string, TestCall>>();
export function lastTests(interactions: Interaction[]): Map<string, TestCall> {
  let m = cache.get(interactions);
  if (m) return m;
  m = new Map();
  for (const i of interactions) {
    const t = parseTest(i);
    if (!t) continue;
    const prev = m.get(i.prospect_id);
    if (!prev || prev.at < t.at) m.set(i.prospect_id, t);
  }
  cache.set(interactions, m);
  return m;
}

/* ---------------------------------------------------------------------------
 * Créneau conseillé : l'heure où l'établissement est le plus chargé
 * ------------------------------------------------------------------------- */

type Slot = { label: string; windows: [number, number][] }; // minutes depuis minuit, heure de Paris

export const TEST_SLOTS: Record<TargetSector, Slot> = {
  restaurant: { label: "12 h 45 – 13 h 30 (ou 20 h)", windows: [[12 * 60 + 45, 13 * 60 + 30], [19 * 60 + 45, 20 * 60 + 30]] },
  dentaire: { label: "12 h 15 – 13 h 15", windows: [[12 * 60 + 15, 13 * 60 + 15]] },
  btp: { label: "en journée, 10 h – 12 h ou 14 h – 17 h", windows: [[10 * 60, 12 * 60], [14 * 60, 17 * 60]] },
  vo: { label: "17 h – 19 h (visites après le travail)", windows: [[17 * 60, 19 * 60]] },
  auto: { label: "8 h – 9 h ou 17 h – 18 h 30 (dépôts et retours de voitures)", windows: [[8 * 60, 9 * 60], [17 * 60, 18 * 60 + 30]] },
  interim: { label: "12 h 15 – 13 h 30 ou après 18 h", windows: [[12 * 60 + 15, 13 * 60 + 30], [18 * 60, 19 * 60]] },
};

export function testSlotOf(p: Pick<Prospect, "sector">): Slot | null {
  const s = targetSectorOf(p.sector);
  return s ? TEST_SLOTS[s] : null;
}

function parisMinutes(d = new Date()) {
  const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(d);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return { minutes: Number(get("hour")) * 60 + Number(get("minute")), weekday: get("weekday") };
}

/** Vrai si c'est maintenant le bon moment pour tester ce prospect (dimanche exclu). */
export function isTestTime(p: Pick<Prospect, "sector">, d = new Date()) {
  const slot = testSlotOf(p);
  if (!slot) return false;
  const { minutes, weekday } = parisMinutes(d);
  if (weekday.startsWith("dim")) return false;
  return slot.windows.some(([a, b]) => minutes >= a && minutes <= b);
}

/* ---------------------------------------------------------------------------
 * Accroche générée à partir d'un test raté
 * ------------------------------------------------------------------------- */

const MISSED: Record<TargetSector, string> = {
  restaurant: "de réservations",
  dentaire: "de patients qui veulent un rendez-vous",
  btp: "de demandes de devis",
  interim: "de commandes clients et de candidats",
  vo: "d'acheteurs intéressés par une voiture",
  auto: "de clients qui veulent un rendez-vous ou des nouvelles de leur voiture",
};

export function testHook(p: Pick<Prospect, "sector">, t: TestCall): string | null {
  if (!t.failed) return null;
  const d = new Date(t.at);
  const day = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long" }).format(d);
  const time = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).format(d).replace(":", "h").replace(/^0/, "");
  const what =
    t.result === "messagerie" ? "je suis tombé sur la messagerie" : t.result === "attente" ? "j'ai attendu un long moment avant qu'on me réponde" : "personne n'a décroché";
  const sector = targetSectorOf(p.sector);
  const missed = sector ? MISSED[sector] : "d'appels de clients";
  return `J'ai appelé ${day} à ${time}, ${what}. Combien ${missed} comme ça vous ratez par semaine ?`;
}
