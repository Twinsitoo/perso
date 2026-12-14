import { SECTORS } from "@/lib/agent/sectors";
import type { Prospect, ScoringWeights, Settings } from "@/types/database";

/**
 * Score de priorité (0–100) : qui appeler en premier.
 * Les offres TwinIA sont chères (2 000 à 6 000 €/mois) : on met devant les structures qui peuvent payer.
 * Les petites structures restent dans la liste, étiquetées « offre agent seul ».
 */

/** Les secteurs prospectés. */
export const TARGET_SECTORS = ["btp", "dentaire", "restaurant", "interim", "auto", "vo"] as const;
export type TargetSector = (typeof TARGET_SECTORS)[number];

export const DEFAULT_WEIGHTS: ScoringWeights = {
  base: 30,
  size_big: 30,
  size_mid: 15,
  reviews: 15,
  multi_sites: 15,
  decision_maker: 10,
  direct_contact: 5,
  website: 5,
  test_failed: 15,
  micro: 25,
  mobile_perso: 15,
  tiny: 15,
  infra_threshold: 55,
};

export const WEIGHT_LABELS: { key: keyof ScoringWeights; label: string; hint: string; malus?: boolean }[] = [
  { key: "base", label: "Point de départ", hint: "Score de toute fiche avant bonus et malus" },
  { key: "size_big", label: "Grosse structure", hint: "BTP 15+ salariés · centre dentaire / cabinet de groupe · resto multi-sites ou 800+ avis · intérim 5 M€+ de CA · garage 2 M€+ ou 20+ salariés · revendeur auto 5 M€+ ou 10+ salariés" },
  { key: "size_mid", label: "Structure moyenne", hint: "BTP 6–14 salariés · cabinet 3+ salariés · resto 200+ avis ou 10+ salariés · intérim 2 M€+ de CA · garage 1 M€+ ou 6+ salariés · revendeur auto 2 M€+ ou 3+ salariés" },
  { key: "reviews", label: "Beaucoup d'avis Google", hint: "Plein bonus à 200 avis, moitié à 50" },
  { key: "multi_sites", label: "Plusieurs établissements", hint: "2 établissements ou plus" },
  { key: "decision_maker", label: "Décideur identifié", hint: "Nom du dirigeant connu" },
  { key: "direct_contact", label: "Ligne directe du gérant", hint: "Trouvée par Lynx" },
  { key: "website", label: "Site web", hint: "L'entreprise a un site" },
  { key: "test_failed", label: "Test appel raté", hint: "Personne n'a décroché au test (phase 2)" },
  { key: "micro", label: "Micro-entreprise / EI", hint: "Malus : entrepreneur individuel", malus: true },
  { key: "mobile_perso", label: "Numéro perso", hint: "Malus : case « mobile perso » cochée", malus: true },
  { key: "tiny", label: "Très petite structure", hint: "Malus : moins de 3 salariés, un seul site, peu d'avis", malus: true },
  { key: "infra_threshold", label: "Seuil « infrastructure »", hint: "À partir de ce score : offre infra complète, sinon agent seul" },
];

export function weightsOf(settings: Settings): ScoringWeights {
  return { ...DEFAULT_WEIGHTS, ...settings.scoring };
}

/** Clé de secteur cible à partir du libellé enregistré sur la fiche (libellé SIRENE ou saisi à la main). */
export function targetSectorOf(sector: string | null | undefined): TargetSector | null {
  if (!sector) return null;
  const key = SECTORS.find((s) => s.label === sector)?.key;
  if (key && (TARGET_SECTORS as readonly string[]).includes(key)) return key as TargetSector;
  const s = sector.toLowerCase();
  if (/int[ée]rim|travail temporaire/.test(s)) return "interim";
  if (/occasion|revendeur|n[ée]goce auto|vente de v[ée]hicules|commerce de voitures/.test(s)) return "vo";
  if (/garage|carross|m[ée]canique auto|automobile/.test(s)) return "auto";
  if (/dentai|orthodont|stomato/.test(s)) return "dentaire";
  if (/restau|brasserie|pizz|traiteur|caf[ée]|bistro/.test(s)) return "restaurant";
  if (/btp|b[âa]timent|ma[çc]on|plomb|[ée]lectric|couvr|charpent|menuis|peint|terrass|construct|r[ée]nov/.test(s)) return "btp";
  return null;
}

export const SECTOR_SHORT: Record<TargetSector, string> = { btp: "BTP", dentaire: "Dentaire", restaurant: "Restaurant", interim: "Intérim", auto: "Garage", vo: "Revendeur auto" };

/** Nombre minimum de salariés d'une tranche « 10-19 salariés », null si inconnu. */
export function minHeadcount(headcount: string | null | undefined): number | null {
  const m = headcount?.match(/\d+/);
  return m ? Number(m[0]) : null;
}

const MICRO = /entrepreneur individuel|micro|^ei\b|auto-?entrepr/i;

export function isMicro(p: Pick<Prospect, "legal_form">) {
  return Boolean(p.legal_form && MICRO.test(p.legal_form));
}

type Size = "big" | "mid" | "small" | "unknown";

function sizeOf(p: Prospect, sector: TargetSector | null): Size {
  const staff = minHeadcount(p.headcount);
  const sites = p.establishments ?? 1;
  const reviews = p.google_reviews ?? 0;
  switch (sector) {
    case "btp":
      if (staff === null) return "unknown";
      return staff >= 15 ? "big" : staff >= 6 ? "mid" : "small";
    case "dentaire":
      if (sites >= 2 || /centre|groupe|p[ôo]le|polyclinique|sant[ée]/i.test(p.company) || (staff ?? 0) >= 10) return "big";
      if ((staff ?? 0) >= 3) return "mid";
      return staff === null ? "unknown" : "small";
    case "restaurant":
      if (sites >= 2 || reviews >= 800) return "big";
      if (reviews >= 200 || (staff ?? 0) >= 10) return "mid";
      return staff === null && !p.google_reviews ? "unknown" : "small";
    case "interim": {
      // L'effectif d'une agence compte ses intérimaires : on juge sur le chiffre d'affaires (et le nombre d'agences).
      const ca = p.revenue ?? null;
      if ((ca ?? 0) >= 5_000_000 || sites >= 3) return "big";
      if ((ca ?? 0) >= 2_000_000 || sites >= 2) return "mid";
      if (ca !== null) return "small";
      if (staff === null) return "unknown";
      return staff >= 50 ? "mid" : "small";
    }
    case "vo": {
      // Le CA d'un revendeur compte le prix des voitures vendues : seuils plus hauts que pour un garage.
      const ca = p.revenue ?? 0;
      if (ca >= 5_000_000 || (staff ?? 0) >= 10 || sites >= 2) return "big";
      if (ca >= 2_000_000 || (staff ?? 0) >= 3) return "mid";
      return staff === null && !p.revenue ? "unknown" : "small";
    }
    case "auto": {
      const ca = p.revenue ?? 0;
      if (ca >= 2_000_000 || (staff ?? 0) >= 20 || sites >= 2) return "big";
      if (ca >= 1_000_000 || (staff ?? 0) >= 6) return "mid";
      return staff === null && !p.revenue ? "unknown" : "small";
    }
    default:
      if (staff === null) return "unknown";
      return staff >= 20 ? "big" : staff >= 6 ? "mid" : "small";
  }
}

export type ScoreLine = { label: string; points: number };
export type ScoreResult = { score: number; offer: "infra" | "agent"; lines: ScoreLine[] };

/**
 * `testFailed` : le test appel (phase 2) est tombé dans le vide.
 * `direct` : ligne directe du gérant connue.
 */
export function scoreProspect(p: Prospect, w: ScoringWeights, opts: { testFailed?: boolean; direct?: boolean } = {}): ScoreResult {
  const sector = targetSectorOf(p.sector);
  const size = sizeOf(p, sector);
  const lines: ScoreLine[] = [{ label: "Départ", points: w.base }];
  const add = (cond: boolean, label: string, points: number) => cond && points && lines.push({ label, points });

  add(size === "big", "Grosse structure", w.size_big);
  add(size === "mid", "Structure moyenne", w.size_mid);
  const reviews = p.google_reviews ?? 0;
  add(reviews >= 200, `${reviews} avis Google`, w.reviews);
  add(reviews >= 50 && reviews < 200, `${reviews} avis Google`, Math.round(w.reviews / 2));
  add((p.establishments ?? 1) >= 2, `${p.establishments} établissements`, w.multi_sites);
  add(Boolean(p.contact_name), "Décideur identifié", w.decision_maker);
  add(Boolean(opts.direct), "Ligne directe du gérant", w.direct_contact);
  add(Boolean(p.website), "Site web", w.website);
  add(Boolean(opts.testFailed), "Test appel raté", w.test_failed);
  add(isMicro(p), "Micro-entreprise / EI", -w.micro);
  add(Boolean(p.mobile_perso), "Numéro perso", -w.mobile_perso);
  add(size === "small" && (p.establishments ?? 1) < 2 && reviews < 50, "Très petite structure", -w.tiny);

  const score = Math.max(0, Math.min(100, lines.reduce((n, l) => n + l.points, 0)));
  const offer = score >= w.infra_threshold && size !== "small" && !isMicro(p) ? "infra" : "agent";
  return { score, offer, lines };
}

export const OFFER_LABEL = { infra: "Infra complète", agent: "Offre agent seul (~500 €)" } as const;
