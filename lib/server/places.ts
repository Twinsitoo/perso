import type { Company } from "@/lib/agent/types";
import { recordCost } from "@/lib/server/costs";

/**
 * Numéro de téléphone et horaires du samedi via Google Maps (Places API, « Text Search »).
 * Un cabinet a presque toujours une fiche Google : c'est elle que les patients appellent.
 * Facultatif : sans la variable GOOGLE_PLACES_API_KEY, Lynx passe directement à la recherche web.
 */

/** Prix d'une recherche avec téléphone (SKU Text Search Enterprise), hors crédit gratuit mensuel de Google. */
const PLACES_USD = 0.035;

export function placesEnabled() {
  return Boolean(process.env.GOOGLE_PLACES_API_KEY?.trim());
}

type Place = {
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  businessStatus?: string;
  regularOpeningHours?: {
    periods?: { open?: { day?: number } }[];
    weekdayDescriptions?: string[];
  };
};

/** Ce qu'on retient de la fiche Google. `saturday` : texte « ouvert 09:00–12:00 » ou « fermé », null si horaires inconnus. */
export type GoogleInfo = { phone: string; website: string | null; saturday: string | null };

/** Le samedi d'après les horaires Google (jour 6 dans l'API). */
function saturdayOf(p: Place): string | null {
  const h = p.regularOpeningHours;
  if (!h?.periods?.length) return null;
  if (!h.periods.some((x) => x.open?.day === 6)) return "fermé";
  const line = h.weekdayDescriptions?.find((d) => /^samedi/i.test(d.trim()));
  const hours = line?.split(/:\s(.+)/)[1]?.trim();
  return hours ? `ouvert ${hours}` : "ouvert";
}

const norm = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Mots trop courants pour prouver qu'il s'agit du même établissement. */
const COMMON = new Set(
  "cabinet dentaire dentaires dentiste dentistes chirurgie chirurgien chirurgiens docteur dr selarl selas sarl sas sasu scm scp sel societe centre medical sante des du de la le les et en au aux sur sous".split(" "),
);

function words(v: string) {
  return norm(v)
    .split(" ")
    .filter((w) => w.length >= 3 && !COMMON.has(w));
}

/** Même établissement ? Un mot distinctif en commun (nom du cabinet ou du dirigeant) et la même ville. */
function matches(c: Company, p: Place) {
  const name = norm(p.displayName?.text ?? "");
  const address = norm(p.formattedAddress ?? "");
  const sameCity = (c.postal_code && address.includes(c.postal_code)) || (c.city && address.includes(norm(c.city)));
  if (!sameCity) return false;
  const city = new Set(words(c.city ?? ""));
  const ours = [...words(c.name), ...words(c.leader?.name ?? "")].filter((w) => !city.has(w));
  return ours.some((w) => name.split(" ").includes(w));
}

export async function findPhoneOnGoogle(c: Company): Promise<GoogleInfo | null> {
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim();
  if (!key) return null;
  const where = [c.address, c.postal_code, c.city].filter(Boolean).join(" ");
  try {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.businessStatus,places.regularOpeningHours",
      },
      body: JSON.stringify({ textQuery: `${c.name} ${where}`.trim(), languageCode: "fr", regionCode: "FR" }),
    });
    void recordCost("coordonnees", PLACES_USD);
    if (!res.ok) {
      console.error("google places", res.status, (await res.text().catch(() => "")).slice(0, 200));
      return null;
    }
    const json = (await res.json()) as { places?: Place[] };
    const hit = (json.places ?? []).find((p) => p.nationalPhoneNumber && p.businessStatus !== "CLOSED_PERMANENTLY" && matches(c, p));
    return hit ? { phone: hit.nationalPhoneNumber!, website: hit.websiteUri ?? null, saturday: saturdayOf(hit) } : null;
  } catch (e) {
    console.error("google places", e instanceof Error ? e.message : e);
    return null;
  }
}

/* ---------------------------------------------------------------------------
 * Import de leads : établissements d'un secteur dans une ville (Text Search, 20 par page)
 * ------------------------------------------------------------------------- */

/** Requête Google par secteur cible (modifiable par un mot-clé libre). */
export const PLACES_QUERIES: Record<string, string> = {
  btp: "entreprise de bâtiment",
  dentaire: "cabinet dentaire",
  restaurant: "restaurant",
  interim: "agence d'intérim",
  auto: "garage carrosserie",
  vo: "vente voitures occasion",
};

type SearchPlace = Place & {
  id?: string;
  rating?: number;
  userRatingCount?: number;
  addressComponents?: { longText?: string; types?: string[] }[];
};

export type PlacesPage = {
  places: {
    place_id: string;
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    website: string | null;
    rating: number | null;
    reviews: number | null;
  }[];
  next: string | null;
};

export async function searchPlaces(query: string, pageToken?: string | null): Promise<PlacesPage> {
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim();
  if (!key) throw new Error("Google Places n'est pas configuré (variable GOOGLE_PLACES_API_KEY).");
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask":
        "places.id,places.displayName,places.formattedAddress,places.addressComponents,places.nationalPhoneNumber,places.websiteUri,places.businessStatus,places.rating,places.userRatingCount,nextPageToken",
    },
    body: JSON.stringify({ textQuery: query, languageCode: "fr", regionCode: "FR", pageSize: 20, ...(pageToken ? { pageToken } : {}) }),
    cache: "no-store",
  });
  void recordCost("prospection", PLACES_USD);
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    console.error("google places search", res.status, body);
    throw new Error(res.status === 403 ? "Clé Google refusée : active « Places API (New) » pour cette clé." : `Google Maps ne répond pas (${res.status}).`);
  }
  const json = (await res.json()) as { places?: SearchPlace[]; nextPageToken?: string };
  return {
    places: (json.places ?? [])
      .filter((p) => p.id && p.displayName?.text && p.businessStatus !== "CLOSED_PERMANENTLY")
      .map((p) => ({
        place_id: p.id!,
        name: p.displayName!.text!,
        address: p.formattedAddress ?? null,
        city: p.addressComponents?.find((c) => c.types?.includes("locality"))?.longText ?? null,
        phone: p.nationalPhoneNumber ?? null,
        website: p.websiteUri ?? null,
        rating: p.rating ?? null,
        reviews: p.userRatingCount ?? null,
      })),
    next: json.nextPageToken ?? null,
  };
}
