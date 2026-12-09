import { todayYMD, toYMD } from "@/lib/format";
import { AGENT_SOURCE, NO_EMAIL_REASON, NO_PHONE_REASON, emailRequired, hasDirectContact, openOnSaturday } from "@/lib/core/data";
import type { AppData } from "@/lib/store";
import type { Company } from "@/lib/agent/types";
import type { Prospect } from "@/types/database";
import { blocklistOf, isBlocked } from "@/lib/core/dnc";
import { managerMissing } from "@/lib/core/manager";
import { isMobile, isReady } from "@/lib/core/reach";
import { scoreProspect, weightsOf, type ScoreResult } from "@/lib/core/score";
import { isTestTime, lastTests, testHook } from "@/lib/core/test-call";

/** Score de priorité 0–100 d'une fiche (voir lib/core/score.ts). */
export function scoreOf(data: AppData, p: Prospect): ScoreResult {
  return scoreProspect(p, weightsOf(data.settings), { direct: hasDirectContact(p) === true, testFailed: lastTests(data.interactions).get(p.id)?.failed === true });
}

/** Accroche à dire au téléphone : celle du test appel raté (la plus forte), sinon celle de Scout. */
export function hookFor(data: AppData, p: Prospect): { text: string; fromTest: boolean } | null {
  const t = lastTests(data.interactions).get(p.id);
  const fromTest = t ? testHook(p, t) : null;
  if (fromTest) return { text: fromTest, fromTest: true };
  const scout = p.needs?.split("\n").find((l) => l.startsWith("Accroche : "))?.slice(11);
  return scout ? { text: scout, fromTest: false } : null;
}

/** Prospects à tester maintenant : bon créneau pour leur secteur, jamais testés, ouverts, avec un numéro. */
export function testQueue(data: AppData, now = new Date()): Prospect[] {
  const open = openKeys(data);
  const tested = lastTests(data.interactions);
  const blocked = blockedIds(data);
  return data.prospects
    .filter((p) => open.has(p.stage) && p.phone && !tested.has(p.id) && !blocked.has(p.id) && isTestTime(p, now))
    .sort((a, b) => scoreOf(data, b).score - scoreOf(data, a).score);
}

/** Fiches qu'on ne doit plus contacter : liste « ne plus appeler » ou statut « froid ». */
export function blockedIds(data: AppData): Set<string> {
  const b = blocklistOf(data.settings);
  return new Set(data.prospects.filter((p) => p.call_status === "froid" || isBlocked(b, p)).map((p) => p.id));
}

/**
 * Files de travail de l'équipe d'agents, calculées à partir des données du pipeline :
 * - à appeler : prospects avec téléphone (nouveaux ou relance due) ;
 * - à contacter par email : nouveaux prospects avec email mais sans téléphone ;
 * - numéro manquant : nouveaux prospects sans téléphone (le numéro est obligatoire).
 */
const PRIORITY = { haute: 0, moyenne: 1, basse: 2 } as const;

function openKeys(data: AppData) {
  return new Set(data.settings.stages.filter((s) => s.type === "open").map((s) => s.key));
}

function firstStage(data: AppData) {
  return data.settings.stages.find((s) => s.type === "open")?.key;
}

function calledToday(data: AppData) {
  const today = todayYMD();
  return new Set(data.interactions.filter((i) => i.type === "call" && toYMD(i.occurred_at) === today).map((i) => i.prospect_id));
}

const byPriority = (a: Prospect, b: Prospect) => PRIORITY[a.priority] - PRIORITY[b.priority] || b.created_at.localeCompare(a.created_at);

export function callQueue(data: AppData): Prospect[] {
  const open = openKeys(data);
  const first = firstStage(data);
  const today = todayYMD();
  const done = calledToday(data);
  const emailed = new Set(data.drafts.filter((x) => x.status === "sent").map((x) => x.prospect_id));
  const blocked = blockedIds(data);
  const score = new Map(data.prospects.map((p) => [p.id, scoreOf(data, p).score]));
  return data.prospects
    // fiche « morte » (sans numéro ou sans nom du gérant) : jamais dans les appels
    .filter((p) => open.has(p.stage) && isReady(p) && !done.has(p.id) && !blocked.has(p.id))
    .filter((p) => {
      const callDue = p.next_call_at && toYMD(p.next_call_at) <= today;
      const followDue = p.next_follow_up && p.next_follow_up <= today;
      const fresh = p.stage === first && !p.next_follow_up && !emailed.has(p.id);
      return callDue || followDue || fresh;
    })
    // Le samedi : seulement les prospects ouverts ce jour-là (et les rappels que tu as fixés à aujourd'hui)
    .filter((p) => !isSaturday(today) || openOnSaturday(p) === true || (p.next_call_at && toYMD(p.next_call_at) === today))
    // d'abord les portables (06/07 = le gérant en direct), puis contact direct connu, puis le score de priorité
    .sort((a, b) => Number(isMobile(b.phone)) - Number(isMobile(a.phone)) || directRank(a) - directRank(b) || score.get(b.id)! - score.get(a.id)! || byPriority(a, b));
}

/** 0 : contact direct du gérant, 1 : pas encore cherché, 2 : standard seulement. */
function directRank(p: Prospect) {
  const d = hasDirectContact(p);
  return d === true ? 0 : d === null ? 1 : 2;
}

/** Prospects en cours, déjà passés par la recherche de contact direct, à qui il manque le nom complet ou le LinkedIn du gérant. */
export function managerQueue(data: AppData): Prospect[] {
  const open = openKeys(data);
  return data.prospects.filter((p) => !p.is_demo && open.has(p.stage) && p.phone && hasDirectContact(p) !== null && managerMissing(p)).sort(byPriority);
}

/** Prospects en cours avec un numéro dont Lynx n'a pas encore cherché le contact direct du gérant. */
export function directMissing(data: AppData): Prospect[] {
  const open = openKeys(data);
  return data.prospects.filter((p) => !p.is_demo && open.has(p.stage) && p.phone && hasDirectContact(p) === null).sort(byPriority);
}

/** Prospects en cours dont la recherche gratuite n'a pas trouvé de contact direct (dernier recours : FullEnrich). */
export function directNotFound(data: AppData): Prospect[] {
  const open = openKeys(data);
  return data.prospects.filter((p) => !p.is_demo && open.has(p.stage) && p.phone && hasDirectContact(p) === false).sort(byPriority);
}

export function isSaturday(ymd: string) {
  return new Date(`${ymd}T12:00:00Z`).getUTCDay() === 6;
}

/** Prospects en cours avec un numéro mais dont on ne connaît pas encore les horaires du samedi. */
export function hoursMissing(data: AppData): Prospect[] {
  const open = openKeys(data);
  return data.prospects.filter((p) => !p.is_demo && open.has(p.stage) && p.phone && openOnSaturday(p) === null).sort(byPriority);
}

export function emailQueue(data: AppData): Prospect[] {
  const first = firstStage(data);
  const handled = new Set(data.drafts.map((x) => x.prospect_id));
  const blocked = blockedIds(data);
  return data.prospects.filter((p) => !p.is_demo && p.stage === first && p.email && !p.phone && !handled.has(p.id) && !blocked.has(p.id)).sort(byPriority);
}

/** Téléphone ET email obligatoires : Lynx complète tout nouveau prospect à qui il manque l'un des deux. */
export function missingContacts(data: AppData): Prospect[] {
  const first = firstStage(data);
  return data.prospects.filter((p) => !p.is_demo && p.stage === first && (!p.phone || (!p.email && emailRequired(p)))).sort(byPriority);
}

export { NO_EMAIL_REASON, NO_PHONE_REASON };

/** Prospects ajoutés aujourd'hui par Scout qui comptent pour l'objectif du jour (ceux écartés faute de numéro ou d'email ne comptent pas). */
export function agentAddedToday(data: AppData) {
  const today = todayYMD();
  return data.prospects.filter(
    (p) => p.source === AGENT_SOURCE && toYMD(p.created_at) === today && p.lost_reason !== NO_PHONE_REASON && p.lost_reason !== NO_EMAIL_REASON,
  ).length;
}

/**
 * Prospects réels déjà en attente (à appeler, à écrire, à compléter). Les fiches de
 * démonstration ne comptent pas : sinon Scout croit sa réserve pleine et ne cherche rien.
 */
export function reserveCount(data: AppData) {
  return callQueue(data).filter((p) => !p.is_demo).length + missingContacts(data).length;
}

/** Reconstruit une fiche entreprise à partir d'un prospect (pour les appels IA). */
export function prospectToCompany(p: Prospect): Company {
  return {
    siren: p.siren ?? p.id,
    name: p.company,
    naf: null,
    activity: p.sector,
    address: null,
    postal_code: null,
    city: p.city,
    headcount: null,
    created_on: null,
    leader: p.contact_name ? { name: p.contact_name, role: p.job_title } : null,
    revenue: null,
    revenue_year: null,
    website: p.website,
    phone: p.phone,
    email: p.email,
    linkedin_url: p.linkedin_url,
    summary: p.needs?.split("\n").find((l) => l.startsWith("Activité : "))?.slice(11) ?? null,
    hook: p.needs?.split("\n").find((l) => l.startsWith("Accroche : "))?.slice(11) ?? null,
    idea: p.needs?.split("\n").find((l) => l.startsWith("Idée d'automatisation : "))?.slice(24) ?? null,
  };
}
