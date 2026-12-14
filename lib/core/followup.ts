import type { Interaction, Prospect } from "@/types/database";
import { addBusinessDaysYMD, todayYMD } from "@/lib/format";
import { targetSectorOf, type TargetSector } from "@/lib/core/score";
import { outcomeOf } from "@/lib/core/calls";

/**
 * Phase 4 : relances après « envoyez-moi un mail ».
 * - email court (5 lignes) : qui je suis, pourquoi j'écris, le problème évoqué, la vidéo démo, 2 créneaux ;
 *   la ligne de désinscription et la signature sont ajoutées à l'envoi (composeEmail) ;
 * - relances téléphoniques : J+2, puis J+5 (depuis l'appel), puis « froid ».
 */

/** 2 créneaux de RDV proposés : J+2 ouvré à 10 h et J+4 ouvré à 14 h. */
export function twoSlots(from = todayYMD()): string[] {
  const fmt = (ymd: string, h: string) => {
    const d = new Date(`${ymd}T12:00:00Z`);
    const day = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(d);
    return `${day} à ${h}`;
  };
  return [fmt(addBusinessDaysYMD(from, 2), "10h"), fmt(addBusinessDaysYMD(from, 4), "14h")];
}

const PROBLEM: Record<TargetSector | "autre", string> = {
  dentaire: "les appels manqués pendant les soins et les rendez-vous non honorés",
  restaurant: "les réservations perdues au téléphone pendant le service",
  btp: "le temps perdu au bureau sur la relance des devis et la paperasse",
  vo: "les demandes des sites d'annonces qui attendent trop longtemps une réponse, les essais à caler et toute la paperasse (reprise, financement, carte grise)",
  auto: "les appels de clients pendant que vous êtes à l'atelier, les dossiers d'assurance et les devis qui ne sont jamais relancés",
  interim: "les commandes clients qui arrivent le soir, les relevés d'heures à courir après et la facturation de chaque semaine",
  autre: "les appels manqués et les tâches répétitives qui prennent du temps",
};

const WHAT: Record<TargetSector | "autre", string> = {
  dentaire: "un assistant IA qui répond à tous les appels du cabinet, prend les rendez-vous et relance les patients",
  restaurant: "un système IA qui prend les réservations au téléphone pendant le service et gère les avis Google",
  btp: "des automatisations qui relancent les devis, préparent la facturation et prennent les appels quand vous êtes sur chantier",
  vo: "un système qui répond en quelques minutes à chaque demande d'annonce, cale les essais, relance les acheteurs et prépare la paperasse (reprise, financement, carte grise, facture)",
  auto: "un système qui répond au téléphone, prend les rendez-vous atelier, relance les devis et les entretiens, prépare les dossiers d'assurance et suit les factures",
  interim: "un service administratif automatisé qui prend les commandes, répond aux candidats, cale les entretiens, prépare les contrats, relance les relevés d'heures et facture chaque semaine",
  autre: "des assistants IA qui prennent les appels et font le travail répétitif à la place de l'équipe",
};

export type FollowUpContext = { problem?: string | null; callDay?: string | null };

function greeting(p: Pick<Prospect, "contact_name">) {
  return p.contact_name?.trim() ? `Bonjour ${p.contact_name.trim()},` : "Bonjour,";
}

/** Email de suivi prêt à relire (sans signature ni mention STOP, ajoutées à l'envoi). Fonctionne sans IA. */
export function followUpTemplate(p: Pick<Prospect, "contact_name" | "sector" | "company" | "video_url">, ctx: FollowUpContext, senderName: string) {
  const key = targetSectorOf(p.sector) ?? "autre";
  const [s1, s2] = twoSlots();
  const who = senderName.trim() || "Rony, de TwinIA";
  const problem = ctx.problem?.trim() || PROBLEM[key];
  const lines = [
    greeting(p),
    "",
    `${who} : nous avons échangé par téléphone${ctx.callDay ? ` ${ctx.callDay}` : " tout à l'heure"} et vous m'avez demandé un email, le voici.`,
    `Au téléphone, vous avez évoqué ce point : ${problem.replace(/\.$/, "")}. Pour ${p.company}, on met en place ${WHAT[key]}.`,
    p.video_url ? `La démo en vidéo (2 minutes) : ${p.video_url}` : null,
    `Le plus simple est d'en parler 20 minutes en visio : ${s1} ou ${s2}, qu'est-ce qui vous arrange ?`,
  ].filter((l): l is string => l !== null);
  return { subject: `Suite à notre appel · ${p.company}`, body: lines.join("\n") };
}

/**
 * Chaîne de relance en cours ? Vrai si la dernière vraie conversation au téléphone était « envoyez un mail ».
 * Renvoie la date de cet appel et le nombre d'appels de relance passés depuis.
 */
export function mailChain(interactions: Interaction[], prospectId: string): { mailAt: string; followUps: number } | null {
  const calls = interactions.filter((i) => i.prospect_id === prospectId && i.type === "call").sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  let followUps = 0;
  for (const i of calls) {
    const o = outcomeOf(i);
    if (o === "envoyez_mail") return { mailAt: i.occurred_at, followUps };
    if (o === "pas_decroche" || o === "barrage") followUps++;
    else return null;
  }
  return null;
}
