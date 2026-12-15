/**
 * Secteurs proposés dans la recherche d'entreprises, traduits en codes NAF (rév. 2)
 * pour l'API officielle « Recherche d'entreprises » (registre SIRENE).
 */
export type Sector = {
  key: string;
  label: string;
  naf?: string[];
  /** Section NAF entière (lettre), pour les secteurs larges. */
  section?: string;
};

export const SECTORS: Sector[] = [
  {
    key: "btp",
    label: "BTP & artisans du bâtiment",
    naf: ["41.20A", "41.20B", "43.21A", "43.22A", "43.22B", "43.31Z", "43.32A", "43.32B", "43.33Z", "43.34Z", "43.39Z", "43.91A", "43.91B", "43.99C"],
  },
  { key: "comptable", label: "Expertise comptable", naf: ["69.20Z"] },
  { key: "juridique", label: "Avocats & juridique", naf: ["69.10Z"] },
  { key: "immobilier", label: "Agences immobilières", naf: ["68.31Z", "68.32A"] },
  { key: "restaurant", label: "Restaurants & cafés", naf: ["56.10A", "56.10C", "56.30Z"] },
  { key: "hotel", label: "Hôtels & hébergement", naf: ["55.10Z", "55.20Z"] },
  // Avant « garage » : le code 45.20A doit afficher « Garages & carrosseries ».
  { key: "auto", label: "Garages & carrosseries", naf: ["45.20A"] },
  // Avant « garage » : le code 45.11Z doit afficher « Revendeurs automobiles ».
  { key: "vo", label: "Revendeurs automobiles (VO)", naf: ["45.11Z"] },
  { key: "garage", label: "Garages & concessions auto", naf: ["45.11Z", "45.20A"] },
  { key: "transport", label: "Transport & logistique", naf: ["49.41A", "49.41B", "52.10B", "52.29A", "53.20Z"] },
  { key: "dentaire", label: "Cabinets dentaires", naf: ["86.23Z"] },
  { key: "sante", label: "Santé (médecins, kinés)", naf: ["86.21Z", "86.22C", "86.90E"] },
  { key: "commerce", label: "Commerce de détail", naf: ["47.59A", "47.59B", "47.64Z", "47.65Z", "47.71Z", "47.72A", "47.78C"] },
  { key: "ecommerce", label: "E-commerce & vente à distance", naf: ["47.91A", "47.91B"] },
  { key: "marketing", label: "Agences marketing & communication", naf: ["73.11Z", "70.21Z"] },
  { key: "conseil", label: "Conseil aux entreprises", naf: ["70.22Z"] },
  { key: "informatique", label: "Informatique & web", naf: ["62.01Z", "62.02A", "63.12Z"] },
  { key: "architecture", label: "Architectes & bureaux d'études", naf: ["71.11Z", "71.12B"] },
  { key: "formation", label: "Formation", naf: ["85.59A", "85.59B"] },
  { key: "nettoyage", label: "Nettoyage & services aux bâtiments", naf: ["81.21Z", "81.22Z"] },
  { key: "assurance", label: "Courtiers en assurance", naf: ["66.22Z"] },
  // Avant « recrutement » : le code 78.20Z doit afficher « Agences d'intérim ».
  { key: "interim", label: "Agences d'intérim", naf: ["78.20Z"] },
  { key: "recrutement", label: "Recrutement & intérim", naf: ["78.10Z", "78.20Z"] },
  { key: "beaute", label: "Coiffure & instituts de beauté", naf: ["96.02A", "96.02B"] },
  { key: "industrie", label: "Industrie (toute fabrication)", section: "C" },
  { key: "gros", label: "Commerce de gros", naf: ["46.19B", "46.69B", "46.90Z", "46.73A", "46.44Z", "46.49Z"] },
];

/** Tranches d'effectif SIRENE regroupées en tailles lisibles. */
/** Tranches d'effectif choisies pour Scout (codes INSEE de tranche d'effectif salarié). */
export const SIZES = [
  { key: "s1", label: "1 à 9 salariés", short: "1-9", codes: ["01", "02", "03"] },
  { key: "s10", label: "10 à 19 salariés", short: "10-19", codes: ["11"] },
  { key: "s20", label: "20 à 49 salariés", short: "20-49", codes: ["12"] },
  { key: "s50", label: "50 à 99 salariés", short: "50-99", codes: ["21"] },
  { key: "s100", label: "100 salariés et plus", short: "100+", codes: ["22", "31"] },
] as const;

export type SizeKey = (typeof SIZES)[number]["key"];

export const ALL_SIZE_KEYS: string[] = SIZES.map((s) => s.key);

/** Anciennes tailles (tpe / petite / moyenne) converties en tranches ; vide = toutes. */
export function normalizeSizes(keys: readonly string[] | null | undefined): string[] {
  const legacy: Record<string, string[]> = { tpe: ["s1"], petite: ["s10", "s20"], moyenne: ["s50", "s100"] };
  const out = new Set<string>();
  for (const k of keys ?? []) for (const x of legacy[k] ?? [k]) if (ALL_SIZE_KEYS.includes(x)) out.add(x);
  return out.size ? ALL_SIZE_KEYS.filter((k) => out.has(k)) : [...ALL_SIZE_KEYS];
}

/** Codes de tranche des tailles choisies. */
export function sizeCodes(keys: readonly string[] | null | undefined): string[] {
  const chosen = normalizeSizes(keys);
  return SIZES.filter((s) => chosen.includes(s.key)).flatMap((s) => [...s.codes]);
}

/** « 1 à 9 salariés, 10 à 19 salariés » si l'utilisateur a restreint les tailles, sinon null. */
export function sizesFocus(keys: readonly string[] | null | undefined): string | null {
  const chosen = normalizeSizes(keys);
  if (chosen.length === ALL_SIZE_KEYS.length) return null;
  return SIZES.filter((s) => chosen.includes(s.key)).map((s) => s.label).join(", ");
}

export const HEADCOUNT_LABELS: Record<string, string> = {
  "00": "0 salarié",
  "01": "1-2 salariés",
  "02": "3-5 salariés",
  "03": "6-9 salariés",
  "11": "10-19 salariés",
  "12": "20-49 salariés",
  "21": "50-99 salariés",
  "22": "100-199 salariés",
  "31": "200-249 salariés",
  "32": "250-499 salariés",
};

export function sectorByKey(key: string) {
  return SECTORS.find((s) => s.key === key);
}

/** Libellé du secteur à partir d'un code NAF (sinon le code brut). */
export function sectorLabelForNaf(naf: string | null | undefined) {
  if (!naf) return null;
  const s = SECTORS.find((x) => x.naf?.includes(naf));
  return s?.label ?? null;
}

/** Les secteurs prospectés par TwinIA. Scout et l'import ne cherchent que ceux-là. */
export const PROSPECT_SECTOR_KEYS = ["btp", "dentaire", "restaurant", "interim", "auto", "vo"];
export const PROSPECT_SECTORS = SECTORS.filter((s) => PROSPECT_SECTOR_KEYS.includes(s.key));

/** Secteurs cochés dans les réglages, limités aux secteurs cibles (tous si aucun n'est coché). */
export function targetSectorKeys(chosen: string[]): string[] {
  const keys = chosen.filter((k) => PROSPECT_SECTOR_KEYS.includes(k));
  return keys.length ? keys : PROSPECT_SECTOR_KEYS;
}
