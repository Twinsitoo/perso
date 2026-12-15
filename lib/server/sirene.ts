import { parseDeps } from "@/lib/core/zones";
import { HEADCOUNT_LABELS, sectorByKey, sizeCodes, sizesFocus, sectorLabelForNaf } from "@/lib/agent/sectors";
import { aiEnabled } from "@/lib/agent/claude";
import type { Company, SearchResponse } from "@/lib/agent/types";

/**
 * Recherche d'entreprises actives via l'API officielle et gratuite « Recherche d'entreprises »
 * (https://recherche-entreprises.api.gouv.fr, données SIRENE / RNE).
 * Les entreprises opposées à la prospection commerciale sont écartées.
 */
const API = "https://recherche-entreprises.api.gouv.fr/search";

type ApiEtablissement = {
  adresse?: string | null;
  code_postal?: string | null;
  libelle_commune?: string | null;
  departement?: string | null;
  etat_administratif?: string | null;
  /** Enseignes de l'établissement (le nom d'une franchise n'apparaît souvent que là). */
  liste_enseignes?: string[] | null;
};

type ApiResult = {
  siren: string;
  nom_complet: string;
  activite_principale?: string | null;
  date_creation?: string | null;
  tranche_effectif_salarie?: string | null;
  opposition_diffusion_commerciale?: boolean | null;
  siege?: ApiEtablissement & { departement?: string | null };
  matching_etablissements?: ApiEtablissement[];
  dirigeants?: { type_dirigeant?: string; nom?: string; prenoms?: string; qualite?: string | null; denomination?: string }[];
  finances?: Record<string, { ca?: number | null }> | null;
  nature_juridique?: string | null;
  nombre_etablissements_ouverts?: number | null;
  complements?: { est_entrepreneur_individuel?: boolean | null } | null;
};

/** Codes de catégorie juridique INSEE les plus courants. */
const LEGAL_FORMS: Record<string, string> = {
  "1000": "Entrepreneur individuel",
  "5498": "EURL",
  "5499": "SARL",
  "5410": "SARL",
  "5422": "SARL",
  "5485": "SELARL",
  "5385": "SELARL",
  "5599": "SA",
  "5710": "SAS",
  "5720": "SASU",
  "5785": "SELAS",
  "6540": "SCI",
  "6589": "SCM",
  "5202": "SNC",
  "9220": "Association",
};

function legalFormOf(r: ApiResult): string | null {
  if (r.complements?.est_entrepreneur_individuel) return "Entrepreneur individuel";
  const code = r.nature_juridique ?? "";
  return LEGAL_FORMS[code] ?? (code.startsWith("1") ? "Entrepreneur individuel" : null);
}

function titleCase(s: string) {
  return s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
}

function toCompany(r: ApiResult, deps: string[], postalCode: string): Company | null {
  // Adresse : le siège s'il est dans la zone, sinon un établissement ouvert dans la zone.
  const inZone = (e?: ApiEtablissement) =>
    Boolean(
      e &&
        (!postalCode || e.code_postal === postalCode) &&
        (!deps.length || deps.some((d) => e.code_postal?.startsWith(d) || e.departement === d)),
    );
  const site = inZone(r.siege)
    ? r.siege
    : r.matching_etablissements?.find((e) => e.etat_administratif === "A" && inZone(e));
  if (!site) return null;

  const person = r.dirigeants?.find((d) => d.type_dirigeant === "personne physique" && d.nom);
  const years = Object.keys(r.finances ?? {}).sort();
  const lastYear = years.at(-1) ?? null;
  const revenue = lastYear ? (r.finances?.[lastYear]?.ca ?? null) : null;

  return {
    siren: r.siren,
    name: titleCase(r.nom_complet),
    naf: r.activite_principale ?? null,
    activity: sectorLabelForNaf(r.activite_principale),
    address: site.adresse ? titleCase(site.adresse) : null,
    postal_code: site.code_postal ?? null,
    city: site.libelle_commune ? titleCase(site.libelle_commune) : null,
    headcount: r.tranche_effectif_salarie ? (HEADCOUNT_LABELS[r.tranche_effectif_salarie] ?? null) : null,
    created_on: r.date_creation ?? null,
    leader: person
      ? { name: titleCase(`${person.prenoms?.split(" ")[0] ?? ""} ${person.nom}`.trim()), role: person.qualite ?? null }
      : null,
    revenue: typeof revenue === "number" ? revenue : null,
    revenue_year: revenue === null ? null : lastYear,
    legal_form: legalFormOf(r),
    establishments: r.nombre_etablissements_ouverts ?? null,
  };
}

export type SearchParams = {
  departement?: string;
  code_postal?: string;
  secteur?: string;
  q?: string;
  tailles?: string[];
  page?: number;
  /** Scout : seulement des entreprises installées (MIN_YEARS ans et plus) avec un dirigeant connu. */
  established?: boolean;
};

/** Ancienneté minimale d'une entreprise « déjà en place ». */
export const MIN_YEARS = 3;

/** Intérim : agences et franchises des grands réseaux (le décideur n'est pas dans l'agence). */
const INTERIM_NETWORKS =
  /adecco|randstad|manpower|synergie|\bcrit\b|proman|start people|ad[ée]quat|samsic|partnaire|supplay|temporis|leader int|actual|gojob|robert half|kliff|interim nation|domino|nextep|staffmatch/i;

/** Revendeurs auto : concessions de marque et grands groupes (le décideur n'est pas sur place, les outils sont imposés). */
const VO_NETWORKS =
  /renault|peugeot|citro[eë]n|toyota|volkswagen|\bvw\b|bmw|mercedes|audi|ford|nissan|\bkia\b|hyundai|dacia|opel|fiat|skoda|seat|cupra|volvo|mazda|honda|suzuki|tesla|jaguar|land rover|porsche|lexus|mitsubishi|jeep|\bds\b|\bmg\b|byd|stellantis|aramis|spoticar|autosphere|emil frey|jean lain|bymycar|general motors|ucar|leasys/i;

/** Garages : franchises et réseaux (le décideur n'est pas un garagiste indépendant). Testé sur le nom ET les enseignes. */
const AUTO_NETWORKS =
  /speedy|norauto|midas|feu ?vert|carglass|euromaster|first ?stop|vulco|pare.?brise|carter.?cash|dekra|autobacs|roady|point.?s\b|profil ?plus|euro ?repar|bosch ?car|\bad\b ?(expert|garage|carrosserie)?|motrio|top ?garage|garage ?plus|precisium|carr ?xpert|five ?star|axial|vitr[ée]a|sineo|speed ?wash|wash|clean|lavage|pneu|d[ée]pann|remorqu|trucks?\b|poids.?lourds|groupe\b|leclerc|carrefour|auchan|intermarch[ée]|roole|vroomly|idgarages|ma ?bonne ?auto/i;

/** Nom + enseignes du siège et des établissements trouvés, pour repérer une franchise. */
function enseignesOf(r: ApiResult) {
  return [r.nom_complet, ...(r.siege?.liste_enseignes ?? []), ...(r.matching_etablissements ?? []).flatMap((e) => e.liste_enseignes ?? [])].join(" · ");
}

function yearsAgo(n: number) {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return d.toISOString().slice(0, 10);
}
export type SearchResult = { ok: true; body: SearchResponse } | { ok: false; error: string; status: number };

/** Recherche dans le registre officiel (utilisée par la page Recherche et par Scout côté serveur). */
export async function searchCompanies(p: SearchParams): Promise<SearchResult> {
  // un ou plusieurs départements (« 69,01,38,42 »)
  const deps = parseDeps(p.departement);
  const postalCode = (p.code_postal ?? "").trim();
  const sector = sectorByKey(p.secteur ?? "");
  const keyword = (p.q ?? "").trim().slice(0, 80);
  const sizes = (p.tailles ?? []).filter(Boolean);
  const page = Math.max(1, Math.min(40, Number(p.page) || 1));

  // Zone facultative : sans département ni code postal, on cherche dans toute la France.
  const hasDep = deps.length > 0;
  const hasCp = /^\d{5}$/.test(postalCode);
  if (!sector && !keyword) {
    return { ok: false, error: "Choisis un secteur ou saisis un mot-clé.", status: 400 };
  }

  // Tranches choisies dans les réglages (toutes par défaut). Choisies à la main, elles priment sur
  // les tailles par défaut des garages et revendeurs (dont le plancher de CA est alors abaissé).
  const codes = sizeCodes(sizes);
  const restricted = sizesFocus(sizes) !== null;
  const params = new URLSearchParams({
    etat_administratif: "A",
    per_page: "25",
    page: String(page),
    minimal: "true",
    include: "siege,dirigeants,finances,matching_etablissements,complements",
  });
  // Une agence d'intérim déclare ses intérimaires dans son effectif (souvent 250+) : pas de filtre de taille,
  // le score les juge sur le chiffre d'affaires.
  if (sector?.key === "vo") {
    // Revendeurs VO : 3 à 19 salariés, CA de 1,5 à 12 M€ (au-delà, ce sont surtout des concessions de marque).
    params.set("tranche_effectif_salarie", restricted ? codes.join(",") : "02,03,11");
    params.set("categorie_entreprise", "PME");
    params.set("ca_min", restricted ? "400000" : "1500000");
    params.set("ca_max", "12000000");
  } else if (sector?.key === "auto") {
    // Garages indépendants : 6 à 49 salariés, CA de 0,8 à 6 M€ (au-delà : gros groupes). Franchises et spécialistes écartés plus bas.
    params.set("tranche_effectif_salarie", restricted ? codes.join(",") : "03,11,12");
    params.set("categorie_entreprise", "PME");
    params.set("ca_min", restricted ? "250000" : "800000");
    params.set("ca_max", "6000000");
  } else if (sector?.key !== "interim") params.set("tranche_effectif_salarie", codes.join(","));
  else {
    // Intérim : seulement les PME (les filiales des grands réseaux sont classées ETI / GE) qui font 1,5 M€ de CA et plus.
    params.set("categorie_entreprise", "PME");
    params.set("ca_min", "1500000");
  }
  if (hasCp) params.set("code_postal", postalCode);
  else if (hasDep) params.set("departement", deps.join(","));
  if (sector?.naf) params.set("activite_principale", sector.naf.join(","));
  if (sector?.section) params.set("section_activite_principale", sector.section);
  if (keyword) params.set("q", keyword);

  let json: { results: ApiResult[]; total_results: number; total_pages: number; page: number };
  try {
    // Le registre limite le nombre de recherches par seconde (et l'adresse des serveurs Vercel est partagée) :
    // en cas de refus, on patiente un peu puis on réessaie.
    let res = await fetch(`${API}?${params}`, { headers: { Accept: "application/json" }, next: { revalidate: 3600 } });
    for (let attempt = 0; res.status === 429 && attempt < 4; attempt++) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 1500 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, Math.min(wait, 10_000)));
      res = await fetch(`${API}?${params}`, { headers: { Accept: "application/json" }, cache: "no-store" });
    }
    if (res.status === 429) {
      return { ok: false, error: "Trop de recherches d'un coup, réessaie dans quelques secondes.", status: 429 };
    }
    if (!res.ok) throw new Error(String(res.status));
    json = await res.json();
  } catch {
    return { ok: false, error: "Le registre des entreprises ne répond pas, réessaie dans un instant.", status: 502 };
  }

  let excluded = 0;
  const companies: Company[] = [];
  for (const r of json.results ?? []) {
    if (r.opposition_diffusion_commerciale) {
      excluded++;
      continue;
    }
    const c = toCompany(r, hasCp || !hasDep ? [] : deps, hasCp ? postalCode : "");
    if (!c) continue;
    if ((sector?.key === "interim" && INTERIM_NETWORKS.test(r.nom_complet)) || (sector?.key === "auto" && (AUTO_NETWORKS.test(enseignesOf(r)) || (r.nombre_etablissements_ouverts ?? 1) > 2)) || (sector?.key === "vo" && VO_NETWORKS.test(r.nom_complet))) {
      excluded++;
      continue;
    }
    // Entreprises déjà en place seulement : au moins MIN_YEARS d'existence et un dirigeant identifié à joindre.
    if (p.established && (!c.leader || !c.created_on || c.created_on > yearsAgo(MIN_YEARS))) {
      excluded++;
      continue;
    }
    companies.push(c);
  }

  const body: SearchResponse = {
    companies,
    total: json.total_results ?? 0,
    page: json.page ?? page,
    total_pages: Math.min(40, json.total_pages ?? 1),
    excluded,
    ai_enabled: aiEnabled(),
  };
  return { ok: true, body };
}
