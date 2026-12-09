import type { AgentSettings } from "@/lib/agent/types";

export type StageType = "open" | "won" | "lost";

export type Stage = {
  key: string;
  label: string;
  color: string; // clé de couleur (voir lib/constants STAGE_COLORS)
  type: StageType;
};

export type Priority = "haute" | "moyenne" | "basse";

export type InteractionType = "call" | "email" | "linkedin" | "rdv" | "test";

/** Statut d'appel (le résultat du dernier appel), à côté de l'étape commerciale du pipeline. */
export type CallStatus =
  | "a_appeler"
  | "pas_decroche"
  | "barrage"
  | "rappeler"
  | "pas_interesse"
  | "envoyez_mail"
  | "rdv"
  | "ne_plus_appeler"
  | "froid";

/** Entrée de la liste « ne plus appeler » : bloque par numéro et par nom, même après réimport. */
export type Objection = { label: string; answer: string };

export type DoNotCallEntry = { phone: string | null; company: string; at: string; reason?: string | null };

/** Poids du score de priorité (0–100), modifiables dans les paramètres. */
export type ScoringWeights = {
  base: number;
  size_big: number;
  size_mid: number;
  reviews: number;
  multi_sites: number;
  decision_maker: number;
  direct_contact: number;
  website: number;
  test_failed: number;
  micro: number;
  mobile_perso: number;
  tiny: number;
  /** Seuil de score à partir duquel on propose l'infrastructure complète (sinon : agent seul). */
  infra_threshold: number;
};

export type Prospect = {
  id: string;
  user_id: string;
  company: string;
  contact_name: string | null;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  website: string | null;
  city: string | null;
  sector: string | null;
  source: string | null;
  stage: string;
  estimated_amount: number;
  priority: Priority;
  next_follow_up: string | null; // date AAAA-MM-JJ
  next_call_at: string | null; // timestamptz ISO
  needs: string | null;
  lost_reason: string | null;
  signed_at: string | null;
  is_demo: boolean;
  /** SIREN si le prospect vient de l'agent de prospection (évite les doublons). */
  siren?: string | null;
  /* --- Ciblage (phase 1) : tous facultatifs, les anciennes fiches ne les ont pas --- */
  address?: string | null;
  /** Le numéro semble être un mobile personnel (zone à risque : peut être considéré comme un particulier). */
  mobile_perso?: boolean | null;
  /** Forme juridique (SAS, SARL, Entrepreneur individuel…). */
  legal_form?: string | null;
  google_rating?: number | null;
  google_reviews?: number | null;
  /** Identifiant Google Maps de l'établissement (évite les doublons à l'import). */
  google_place_id?: string | null;
  establishments?: number | null;
  /** Tranche d'effectif, ex. « 10-19 salariés ». */
  headcount?: string | null;
  /** Chiffre d'affaires annuel connu, en euros. */
  revenue?: number | null;
  call_status?: CallStatus | null;
  call_attempts?: number | null;
  /** Lien de la vidéo démo (Loom…) envoyée dans l'email de suivi. */
  video_url?: string | null;
  created_at: string;
  updated_at: string;
};

export type Interaction = {
  id: string;
  user_id: string;
  prospect_id: string;
  type: InteractionType;
  occurred_at: string;
  notes: string | null;
  created_at: string;
};

export type Settings = {
  user_id: string;
  stages: Stage[];
  sources: string[];
  monthly_goal_deals: number;
  monthly_goal_revenue: number;
  /** Réglages de l'agent de prospection IA (absent sur les anciennes données). */
  agent?: AgentSettings;
  /** Poids du score de priorité (absents : valeurs par défaut). */
  scoring?: Partial<ScoringWeights>;
  /** Liste « ne plus appeler ». */
  do_not_call?: DoNotCallEntry[];
  /** Objectif d'appels par jour (60 par défaut). */
  daily_call_goal?: number;
  /** Scripts d'appel par secteur (btp, dentaire, restaurant, commun), modifiables dans Paramètres. */
  call_scripts?: Partial<Record<string, string>>;
  /** Objections et réponses, modifiables dans Paramètres. */
  objections?: Objection[];
  updated_at: string;
};
