import type { CallStatus, Interaction, Prospect } from "@/types/database";
import { addBusinessDaysYMD, parisLocalToISO, todayYMD, toYMD } from "@/lib/format";
import { targetSectorOf, type TargetSector } from "@/lib/core/score";

/**
 * Résultats d'appel du mode session (touches 1 à 7) et leurs effets automatiques.
 * Les clés reprennent celles de `call_status`.
 */
export type CallOutcome = "pas_decroche" | "barrage" | "pas_interesse" | "envoyez_mail" | "rappeler" | "rdv" | "ne_plus_appeler";

export const CALL_OUTCOMES: { key: CallOutcome; label: string; hint: string }[] = [
  { key: "pas_decroche", label: "Pas décroché", hint: "Rappel auto sur un autre créneau · froid après 4 essais" },
  { key: "barrage", label: "Barrage", hint: "Note quand le patron est joignable" },
  { key: "pas_interesse", label: "Pas intéressé", hint: "Sort du pipeline" },
  { key: "envoyez_mail", label: "Envoyez un mail", hint: "Email + relance dans 3 jours" },
  { key: "rappeler", label: "Rappeler", hint: "Choisis la date" },
  { key: "rdv", label: "RDV pris", hint: "Google Meet + passation" },
  { key: "ne_plus_appeler", label: "Ne plus appeler", hint: "Définitif" },
];

export const MAX_NO_ANSWER = 4;

export function outcomeLabel(k: CallOutcome) {
  return CALL_OUTCOMES.find((o) => o.key === k)!.label;
}

/* ---------------------------------------------------------------------------
 * Créneaux : reprogrammation et conseils (heure de Paris)
 * ------------------------------------------------------------------------- */

/** Heures de rappel par secteur : jamais pendant le coup de feu, le BTP tôt ou en fin de journée. */
const RETRY_SLOTS: Record<TargetSector | "autre", string[]> = {
  btp: ["07:45", "17:15", "08:15", "17:45"],
  dentaire: ["08:15", "10:30", "16:30", "17:45"],
  restaurant: ["10:00", "15:30", "10:45", "16:30"],
  interim: ["08:15", "17:45", "11:15", "18:15"],
  auto: ["09:15", "13:45", "10:30", "17:45"],
  vo: ["09:45", "14:30", "11:00", "16:00"],
  autre: ["08:30", "10:30", "16:30", "17:30"],
};

export const CALL_ADVICE: Record<TargetSector | "autre", string> = {
  btp: "Tôt le matin (7 h 30 – 9 h) ou fin d'après-midi (16 h 30 – 18 h) : en journée ils sont sur chantier.",
  dentaire: "8 h – 9 h, 10 h – 11 h 30, 16 h – 18 h. Évite 12 h – 14 h.",
  restaurant: "10 h – 11 h 30 ou 15 h – 18 h. Jamais pendant le service (11 h 45 – 14 h 30, 19 h – 22 h).",
  interim: "8 h – 9 h, 11 h – 12 h ou 17 h 30 – 19 h. Évite le lundi matin (relevés d'heures, paie, commandes).",
  vo: "9 h 30 – 11 h 30 ou 14 h – 16 h 30. Évite le midi, la fin de journée et le samedi (visites et essais).",
  auto: "9 h – 11 h, 13 h 30 – 14 h 30 ou 17 h 30 – 18 h 30. Évite 8 h – 9 h (dépôt des voitures) et le midi.",
  autre: "8 h – 9 h (le patron décroche souvent lui-même), 10 h – 11 h 30, 16 h – 18 h.",
};

function parisNow(d = new Date()) {
  const parts = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(d);
  const get = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return { minutes: Number(get("hour")) * 60 + Number(get("minute")), weekday: get("weekday").replace(".", "") };
}

const GOOD_WINDOWS: Record<TargetSector | "autre", [number, number][]> = {
  btp: [[7 * 60 + 30, 9 * 60], [16 * 60 + 30, 18 * 60 + 30]],
  dentaire: [[8 * 60, 9 * 60], [10 * 60, 11 * 60 + 30], [16 * 60, 18 * 60]],
  restaurant: [[10 * 60, 11 * 60 + 30], [15 * 60, 18 * 60]],
  interim: [[8 * 60, 9 * 60], [11 * 60, 12 * 60], [17 * 60 + 30, 19 * 60]],
  vo: [[9 * 60 + 30, 11 * 60 + 30], [14 * 60, 16 * 60 + 30]],
  auto: [[9 * 60, 11 * 60], [13 * 60 + 30, 14 * 60 + 30], [17 * 60 + 30, 18 * 60 + 30]],
  autre: [[8 * 60, 9 * 60], [10 * 60, 11 * 60 + 30], [16 * 60, 18 * 60]],
};

/** Est-ce un bon moment pour appeler ce secteur ? (mardi-jeudi = jours prioritaires) */
export function callTiming(sector: string | null | undefined, d = new Date()) {
  const key = targetSectorOf(sector) ?? "autre";
  const { minutes, weekday } = parisNow(d);
  const good = GOOD_WINDOWS[key].some(([a, b]) => minutes >= a && minutes <= b);
  const bestDay = ["mar", "mer", "jeu"].some((x) => weekday.startsWith(x));
  return { good, bestDay, advice: CALL_ADVICE[key] };
}

/** Prochain essai après « pas décroché » : jour ouvré suivant, à une autre heure que celle d'aujourd'hui. */
export function nextRetry(p: Pick<Prospect, "sector">, attempts: number, d = new Date(), day = addBusinessDaysYMD(todayYMD(), 1)): string {
  const slots = RETRY_SLOTS[targetSectorOf(p.sector) ?? "autre"];
  const nowH = Math.floor(parisNow(d).minutes / 60);
  let slot = slots[attempts % slots.length];
  for (let i = 0; i < slots.length && Math.abs(Number(slot.slice(0, 2)) - nowH) < 2; i++) slot = slots[(attempts + i + 1) % slots.length];
  return parisLocalToISO(`${day}T${slot}`) ?? new Date(d.getTime() + 86_400_000).toISOString();
}

/* ---------------------------------------------------------------------------
 * Lecture de l'historique : compteurs du jour
 * ------------------------------------------------------------------------- */

const LEGACY: Record<string, CallOutcome | "echange"> = {
  "Pas de réponse": "pas_decroche",
  "Échange, à relancer": "echange",
  "À rappeler": "rappeler",
  "RDV fixé": "rdv",
};

export function outcomeOf(i: Interaction): CallOutcome | "echange" | null {
  if (i.type !== "call") return null;
  const first = (i.notes ?? "").split(" — ")[0].split("\n")[0].trim();
  const o = CALL_OUTCOMES.find((x) => x.label === first);
  return o?.key ?? LEGACY[first] ?? null;
}

/** Compteur du jour : appels, décrochés, conversations (vrai échange avec le décideur), RDV. */
export function dayCounters(interactions: Interaction[], day = todayYMD()) {
  const c = { calls: 0, answered: 0, conversations: 0, meetings: 0 };
  for (const i of interactions) {
    if (i.type !== "call" || toYMD(i.occurred_at) !== day) continue;
    const o = outcomeOf(i);
    c.calls++;
    if (o && o !== "pas_decroche") c.answered++;
    if (o && o !== "pas_decroche" && o !== "barrage") c.conversations++;
    if (o === "rdv") c.meetings++;
  }
  return c;
}

export const DEFAULT_DAILY_GOAL = 60;

export type MeetingInfo = { at: string; email: string | null; need: string | null };

export type CallResultInput = {
  outcome: CallOutcome;
  /** Date de rappel (rappeler, barrage) ou du RDV. */
  at?: string | null;
  note?: string | null;
  objection?: string | null;
  email?: string | null;
  /** Problème évoqué au téléphone (repris dans l'email de suivi). */
  problem?: string | null;
  meeting?: MeetingInfo | null;
};

/** Texte de l'historique : « Résultat — note — Objection : … ». */
export function callNotes(r: CallResultInput) {
  return [outcomeLabel(r.outcome), r.note?.trim(), r.objection ? `Objection : ${r.objection}` : null].filter(Boolean).join(" — ");
}

export function statusFor(o: CallOutcome, attempts: number): CallStatus {
  if (o === "pas_decroche" && attempts >= MAX_NO_ANSWER) return "froid";
  return o;
}
