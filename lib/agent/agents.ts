import { AtlasEmblem, ChronoEmblem, LynxEmblem, PlumeEmblem, ScoutEmblem, YouEmblem, type Emblem } from "@/lib/agent/emblems";
import type { AgentKey } from "@/lib/agent/types";

/**
 * Registre des agents IA de RonyIA. Pour ajouter un agent : une entrée ici
 * (nom, rôle, couleur, icône), il apparaît automatiquement dans l'onglet Agents.
 */
export type AgentProfile = {
  key: AgentKey;
  name: string;
  role: string;
  tagline: string;
  description: string;
  skills: string[];
  /** Couleurs : pastille, fond doux, texte, trait du hub (hex). */
  color: { solid: string; soft: string; text: string; ring: string; hex: string };
  icon: Emblem;
  href: string;
};

export const CHIEF: AgentProfile = {
  key: "chef",
  name: "Atlas",
  role: "Agent mère · chef d'équipe",
  tagline: "Il porte toute l'équipe sur ses épaules.",
  description:
    "Chaque matin, Atlas fait le point sur ton pipeline et tes objectifs du mois, écrit le briefing du jour et distribue les tâches aux autres agents. Il te laisse ce qui demande un humain : appeler et valider.",
  skills: ["Analyse du pipeline", "Plan du jour", "Répartition des tâches", "Suivi des objectifs"],
  color: {
    solid: "bg-orange-500",
    soft: "bg-orange-50 dark:bg-orange-500/15",
    text: "text-orange-600 dark:text-orange-300",
    ring: "ring-orange-200 dark:ring-orange-500/30",
    hex: "#fb923c",
  },
  icon: AtlasEmblem,
  href: "/agents",
};

export const AGENTS: AgentProfile[] = [
  {
    key: "prospection",
    name: "Scout",
    role: "Prospection",
    tagline: "Il repère les PME qui ont besoin de toi.",
    description:
      "Scout fouille le registre officiel des entreprises de ta zone (toute la France par défaut) dans tes secteurs (installées depuis 3 ans et plus, dirigeant identifié), note chaque PME de 0 à 100 selon ton offre, trouve l'automatisation qui lui parlera et écrit l'accroche.",
    skills: ["Registre SIRENE", "Score de potentiel", "Idée d'automatisation", "Accroche personnalisée"],
    color: {
      solid: "bg-violet-500",
      soft: "bg-violet-50 dark:bg-violet-500/15",
      text: "text-violet-600 dark:text-violet-300",
      ring: "ring-violet-200 dark:ring-violet-500/30",
      hex: "#8b5cf6",
    },
    icon: ScoutEmblem,
    href: "/recherche",
  },
  {
    key: "coordonnees",
    name: "Lynx",
    role: "Coordonnées",
    tagline: "Rien n'échappe à son regard.",
    description:
      "Lynx parcourt le web pour chaque nouveau prospect : site officiel, page contact, mentions légales. Il en ressort le standard, l'email de contact et la page LinkedIn, en ne gardant que des infos professionnelles publiques.",
    skills: ["Recherche web", "Téléphone du standard", "Email de contact", "Page LinkedIn"],
    color: {
      solid: "bg-sky-500",
      soft: "bg-sky-50 dark:bg-sky-500/15",
      text: "text-sky-600 dark:text-sky-300",
      ring: "ring-sky-200 dark:ring-sky-500/30",
      hex: "#0ea5e9",
    },
    icon: LynxEmblem,
    href: "/recherche",
  },
  {
    key: "emails",
    name: "Plume",
    role: "Emails",
    tagline: "Elle écrit à ta place, tu valides.",
    description:
      "Plume rédige le premier email des prospects joignables uniquement par email : leur métier, une automatisation concrète, une question simple. Tu relis, tu ajustes, et ça part de ton Gmail.",
    skills: ["Cold emails personnalisés", "Signature + désinscription", "Envoi Gmail", "Historique"],
    color: {
      solid: "bg-rose-500",
      soft: "bg-rose-50 dark:bg-rose-500/15",
      text: "text-rose-600 dark:text-rose-300",
      ring: "ring-rose-200 dark:ring-rose-500/30",
      hex: "#f43f5e",
    },
    icon: PlumeEmblem,
    href: "/emails",
  },
  {
    key: "agenda",
    name: "Chrono",
    role: "Agenda",
    tagline: "Aucune relance ne passe à la trappe.",
    description:
      "Chrono programme les relances après chaque email et chaque appel, replanifie les « pas de réponse », cale les rappels et les rendez-vous, et nettoie l'agenda des dossiers signés ou perdus.",
    skills: ["Relances automatiques", "Rappels & RDV", "Jours ouvrés", "Nettoyage"],
    color: {
      solid: "bg-emerald-500",
      soft: "bg-emerald-50 dark:bg-emerald-500/15",
      text: "text-emerald-600 dark:text-emerald-300",
      ring: "ring-emerald-200 dark:ring-emerald-500/30",
      hex: "#10b981",
    },
    icon: ChronoEmblem,
    href: "/agenda",
  },
];

export const ALL_AGENTS = [CHIEF, ...AGENTS];

/** Toi : l'humain de l'équipe, à qui Atlas confie les appels et les validations. */
export const YOU: AgentProfile = {
  key: "appels",
  name: "Toi",
  role: "Appels & closing",
  tagline: "Le seul qui signe les contrats.",
  description:
    "Atlas te garde ce qu'une IA ne doit pas faire seule : appeler les prospects qui ont un numéro, relire les emails de Plume avant l'envoi et conclure les rendez-vous.",
  skills: ["Appels", "Validation des emails", "Rendez-vous", "Signature"],
  color: {
    solid: "bg-amber-500",
    soft: "bg-amber-50 dark:bg-amber-500/15",
    text: "text-amber-600 dark:text-amber-300",
    ring: "ring-amber-200 dark:ring-amber-500/30",
    hex: "#f59e0b",
  },
  icon: YouEmblem,
  href: "/prospects",
};

export function agentProfile(key: AgentKey): AgentProfile {
  return [...ALL_AGENTS, YOU].find((a) => a.key === key) ?? CHIEF;
}
