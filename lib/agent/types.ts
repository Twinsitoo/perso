/** Entreprise trouvée par l'agent de prospection (partagé client / serveur). */
export type Company = {
  siren: string;
  name: string;
  naf: string | null;
  activity: string | null;
  address: string | null;
  postal_code: string | null;
  city: string | null;
  headcount: string | null;
  created_on: string | null;
  leader: { name: string; role: string | null } | null;
  revenue: number | null;
  revenue_year: string | null;
  /** Rempli par l'enrichissement IA (recherche web). */
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  linkedin_url?: string | null;
  summary?: string | null;
  /** Rempli par l'analyse IA. */
  score?: number | null;
  reason?: string | null;
  idea?: string | null;
  hook?: string | null;
};

export type SearchResponse = {
  companies: Company[];
  total: number;
  page: number;
  total_pages: number;
  /** Entreprises écartées car opposées à la prospection commerciale. */
  excluded: number;
  ai_enabled: boolean;
};

export type AgentSettings = {
  departement: string;
  postal_code: string;
  sectors: string[];
  sizes: string[];
  /** Ce que vend l'agence : sert de contexte à l'IA pour noter et rédiger les accroches. */
  offer: string;
  /** Code d'accès aux fonctions IA (protège la clé API sur l'app publique). */
  access_code: string;
};

export const DEFAULT_OFFER =
  "Agence d'automatisation IA pour PME : agents IA (accueil téléphonique, prise de rendez-vous, réponses clients), automatisation des tâches administratives (devis, factures, relances, saisie), intégration de l'IA dans les outils existants.";

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  departement: "",
  postal_code: "",
  sectors: [],
  sizes: ["tpe", "petite"],
  offer: DEFAULT_OFFER,
  access_code: "",
};
