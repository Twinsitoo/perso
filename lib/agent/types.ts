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
  /** Forme juridique lisible (SAS, SARL, Entrepreneur individuel…). */
  legal_form?: string | null;
  /** Établissements ouverts (registre). */
  establishments?: number | null;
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
  /** Nom affiché comme expéditeur des emails. */
  sender_name: string;
  /** Signature ajoutée à la fin des emails. */
  signature: string;
  /** Nombre de nouveaux prospects que le chef vise chaque jour. */
  daily_leads: number;
  /** Pilote automatique : les agents travaillent seuls tant que l'app est ouverte. */
  autopilot: boolean;
  /** Agents mis en pause individuellement. */
  autopilot_paused: AgentKey[];
};

export const DEFAULT_OFFER =
  "Agence d'automatisation IA pour PME : agents IA (accueil téléphonique, prise de rendez-vous, réponses clients), automatisation des tâches administratives (devis, factures, relances, saisie), intégration de l'IA dans les outils existants.";

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  departement: "",
  postal_code: "",
  sectors: [],
  sizes: ["s1", "s10", "s20", "s50", "s100"],
  offer: DEFAULT_OFFER,
  access_code: "",
  sender_name: "",
  signature: "",
  daily_leads: 10,
  autopilot: true,
  autopilot_paused: [],
};

// ---------------------------------------------------------------------------
// Équipe d'agents : brouillons d'emails, plan du chef d'équipe
// ---------------------------------------------------------------------------

export type EmailDraft = {
  id: string;
  prospect_id: string;
  to: string;
  subject: string;
  body: string;
  status: "draft" | "sent";
  created_at: string;
  sent_at: string | null;
};

export type AgentKey = "chef" | "prospection" | "coordonnees" | "emails" | "appels" | "agenda";

export type TaskAction =
  | "prospecter"
  | "trouver_coordonnees"
  | "rediger_emails"
  | "mettre_a_jour_agenda"
  | "appeler"
  | "valider_emails"
  | "relancer";

/** Actions exécutées par les agents ; les autres sont pour toi. */
export const AUTO_ACTIONS: TaskAction[] = ["prospecter", "trouver_coordonnees", "rediger_emails", "mettre_a_jour_agenda"];

export const ACTION_AGENT: Record<TaskAction, AgentKey> = {
  prospecter: "prospection",
  trouver_coordonnees: "coordonnees",
  rediger_emails: "emails",
  mettre_a_jour_agenda: "agenda",
  appeler: "appels",
  valider_emails: "emails",
  relancer: "appels",
};

/** Situation du pipeline envoyée au chef d'équipe. */
export type TeamSnapshot = {
  date: string;
  weekday: string;
  zone: string;
  offer: string;
  daily_leads: number;
  sectors: { key: string; label: string; in_pipeline: number }[];
  pipeline: { stage: string; count: number }[];
  to_call: number;
  to_email: number;
  missing_contacts: number;
  drafts_waiting: number;
  overdue_follow_ups: number;
  added_last_7_days: number;
  emails_sent_last_7_days: number;
  calls_last_7_days: number;
  month: { deals: number; deals_goal: number; revenue: number; revenue_goal: number };
};

export type TeamTask = {
  id: string;
  action: TaskAction;
  sector: string | null;
  count: number;
  agent: AgentKey;
  title: string;
  detail: string;
  /** Tâche exécutée par un agent (auto) ou à faire par toi (manuel). */
  auto: boolean;
  status: "todo" | "running" | "done" | "error";
  result: string | null;
};

export type TeamPlan = {
  date: string;
  briefing: string;
  tasks: TeamTask[];
  created_at: string;
};
