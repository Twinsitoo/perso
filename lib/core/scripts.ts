import type { Objection, Prospect, Settings } from "@/types/database";
import { targetSectorOf, type TargetSector } from "@/lib/core/score";
import type { TestCall } from "@/lib/core/test-call";

/**
 * Scripts d'appel (45 secondes max, le but est le RDV, pas la vente) et réponses aux objections.
 * Modifiables dans Paramètres (settings.call_scripts / settings.objections).
 *
 * Variables : [nom du dirigeant], [jour], [heure].
 * Une ligne qui commence par « [Si test raté :] » n'est affichée que si le test appel a raté.
 */

const OPEN = `Bonjour, Rony de TwinIA. Je suis bien avec [nom du dirigeant] ?

Je vous prends 30 secondes et vous me dites si ça vaut le coup qu'on en parle, ça marche ?`;

const CLOSE = `On peut vous montrer ça en 20 minutes en visio. Mardi 10h ou jeudi 14h, qu'est-ce qui vous arrange le mieux ?`;

export const SCRIPT_KEYS: { key: TargetSector | "autre"; label: string }[] = [
  { key: "dentaire", label: "Dentaire" },
  { key: "restaurant", label: "Restaurant" },
  { key: "btp", label: "BTP" },
  { key: "interim", label: "Intérim" },
  { key: "auto", label: "Garage" },
  { key: "vo", label: "Revendeur auto" },
  { key: "autre", label: "Autres secteurs" },
];

export const DEFAULT_SCRIPTS: Record<TargetSector | "autre", string> = {
  dentaire: `${OPEN}

On installe pour les cabinets un assistant IA qui répond à tous les appels, même pendant les soins, prend et confirme les rendez-vous, et relance les patients pour réduire les absences.

[Si test raté :] J'ai appelé votre cabinet [jour] à [heure], personne n'a pu décrocher. Aujourd'hui, les appels manqués, ils passent où ?

${CLOSE}`,
  restaurant: `${OPEN}

On met en place pour les restaurants un système IA qui prend les réservations au téléphone pendant le service, répond aux questions et gère les avis Google.

[Si test raté :] J'ai appelé [jour] à [heure], en plein service, personne n'a pu répondre. Vous estimez perdre combien de réservations comme ça par semaine ?

${CLOSE}`,
  btp: `${OPEN}

On automatise pour les entreprises du bâtiment tout ce qui prend du temps au bureau : relance des devis, facturation, suivi fournisseurs, prise d'appels quand vous êtes sur chantier.

Aujourd'hui, les devis envoyés qui ne répondent pas, quelqu'un les relance systématiquement ?

${CLOSE}`,
  vo: `${OPEN}

On installe pour les revendeurs automobiles un système qui répond en quelques minutes à chaque demande Leboncoin ou La Centrale, même le soir, cale les essais, relance les acheteurs qui ne sont pas venus et prépare la paperasse : reprise, financement, carte grise, facture.

[Si test raté :] J'ai appelé [jour] à [heure], personne n'a pu décrocher. Un acheteur qui tombe sur la messagerie, il rappelle ou il va voir la voiture d'à côté ?

Aujourd'hui, une demande qui arrive sur une annonce à 21h, elle est traitée quand ?

${CLOSE}`,
  auto: `${OPEN}

On installe pour les garages et carrosseries un système qui répond au téléphone quand vous êtes à l'atelier, prend les rendez-vous, relance les devis et les entretiens, prépare les dossiers d'assurance et suit les factures.

[Si test raté :] J'ai appelé [jour] à [heure], personne n'a pu décrocher. Les clients qui appellent pendant que vous êtes sous une voiture, ils rappellent ou ils vont ailleurs ?

Aujourd'hui, les dossiers d'assurance et les devis non validés, c'est vous qui les gérez le soir ?

${CLOSE}`,
  interim: `${OPEN}

On installe pour les agences d'intérim un service administratif automatisé : il prend les commandes clients même le soir, répond aux candidats, cale les entretiens, prépare les contrats dans les délais, relance les relevés d'heures et sort les factures de la semaine.

Quand un client vous envoie une commande à 18h, combien de temps avant que vous lui proposiez quelqu'un ?

${CLOSE}`,
  autre: `${OPEN}

On installe pour les PME des assistants IA qui prennent les appels, relancent les clients et font la paperasse répétitive à la place de l'équipe.

[Si test raté :] J'ai appelé [jour] à [heure], personne n'a pu décrocher. Combien d'appels comme ça vous ratez par semaine ?

${CLOSE}`,
};

export const DEFAULT_OBJECTIONS: Objection[] = [
  {
    label: "Envoyez-moi un mail",
    answer: "Avec plaisir. Pour vous envoyer quelque chose d'utile et pas une plaquette : c'est plutôt les appels ou la paperasse qui vous prend le plus de temps ?",
  },
  { label: "Pas le temps", answer: "Justement, c'est le but. 20 minutes en visio, et si ça ne vous fait pas gagner du temps, vous me le dites. Plutôt début ou fin de semaine ?" },
  {
    label: "On a déjà une secrétaire",
    answer: "Parfait, l'idée n'est pas de la remplacer mais de la soulager des appels répétitifs pour qu'elle se concentre sur le reste. Elle arrive à décrocher pendant ses pauses et le midi ?",
  },
  {
    label: "C'est combien ?",
    answer: "Ça dépend de la taille et de ce qu'on automatise, ça va d'un agent simple à une installation complète. C'est justement ce qu'on cadre en 20 minutes. Mardi ou jeudi ?",
  },
  {
    label: "Ça ne m'intéresse pas",
    answer:
      "Je comprends. Juste par curiosité, les appels manqués / les devis non relancés, c'est un sujet chez vous ou pas du tout ? (Si non : remercier, « pas intéressé », proposer de le retirer de la liste.)",
  },
  {
    label: "Barrage secrétaire",
    answer: "C'est au sujet de la gestion des appels du cabinet / de l'établissement, à quel moment [nom du dirigeant] est le plus facile à joindre ? (Note le créneau : touche 2.)",
  },
];

export function scriptsOf(settings: Settings): Record<TargetSector | "autre", string> {
  const s = settings.call_scripts ?? {};
  return {
    dentaire: s.dentaire?.trim() || DEFAULT_SCRIPTS.dentaire,
    restaurant: s.restaurant?.trim() || DEFAULT_SCRIPTS.restaurant,
    btp: s.btp?.trim() || DEFAULT_SCRIPTS.btp,
    interim: s.interim?.trim() || DEFAULT_SCRIPTS.interim,
    auto: s.auto?.trim() || DEFAULT_SCRIPTS.auto,
    vo: s.vo?.trim() || DEFAULT_SCRIPTS.vo,
    autre: s.autre?.trim() || DEFAULT_SCRIPTS.autre,
  };
}

export function objectionsOf(settings: Settings): Objection[] {
  return settings.objections?.length ? settings.objections : DEFAULT_OBJECTIONS;
}

function fill(text: string, p: Pick<Prospect, "contact_name">, test: TestCall | null) {
  const name = p.contact_name?.trim() || "le ou la responsable";
  let day = "";
  let time = "";
  if (test) {
    const d = new Date(test.at);
    day = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long" }).format(d);
    time = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).format(d).replace(":", "h").replace(/^0/, "");
  }
  return text.replaceAll("[nom du dirigeant]", name).replaceAll("[jour]", day).replaceAll("[heure]", time);
}

/** Script prêt à lire : variables remplies, passage « test raté » gardé seulement si le test a raté. Un paragraphe par étape. */
export function renderScript(settings: Settings, p: Pick<Prospect, "sector" | "contact_name">, test: TestCall | null): { text: string; fromTest: boolean }[] {
  const key = targetSectorOf(p.sector) ?? "autre";
  const failed = Boolean(test?.failed);
  return scriptsOf(settings)
    [key].split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .flatMap((para): { text: string; fromTest: boolean }[] => {
      const m = para.match(/^\[Si test raté\s*:\]\s*/i);
      if (m) return failed ? [{ text: fill(para.slice(m[0].length), p, test), fromTest: true }] : [];
      return [{ text: fill(para, p, test), fromTest: false }];
    });
}

export function renderObjection(o: Objection, p: Pick<Prospect, "contact_name">) {
  return fill(o.answer, p, null);
}
