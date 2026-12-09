import type { Prospect } from "@/types/database";
import { PERSON_LINKEDIN } from "@/lib/core/data";

/**
 * FullEnrich (https://fullenrich.com) : mobile du gérant, en dernier recours seulement.
 * On ne demande QUE le téléphone (10 crédits, débités uniquement si un numéro est trouvé),
 * jamais les emails : Lynx les trouve déjà gratuitement.
 */
const API = "https://app.fullenrich.com/api/v2";

export function fullEnrichEnabled() {
  return Boolean(process.env.FULLENRICH_API_KEY);
}

/** Leads envoyés au plus par jour (économie de crédits) : FULLENRICH_PER_DAY, 15 par défaut. */
export function fullEnrichPerDay() {
  const n = Number(process.env.FULLENRICH_PER_DAY);
  return Number.isFinite(n) && n >= 0 ? n : 15;
}

function headers() {
  return { Authorization: `Bearer ${process.env.FULLENRICH_API_KEY}`, "Content-Type": "application/json" };
}

function domainOf(url: string | null) {
  if (!url) return null;
  try {
    return new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Il faut au moins le prénom + nom du gérant et l'entreprise. */
export function canFullEnrich(p: Prospect) {
  const parts = (p.contact_name ?? "").trim().split(/\s+/);
  return parts.length >= 2 && Boolean(p.company);
}

/** Lance la recherche ; renvoie l'identifiant à relire plus tard. */
export async function startPhoneLookup(list: Prospect[]): Promise<string> {
  const data = list.map((p) => {
    const [first, ...rest] = (p.contact_name ?? "").trim().split(/\s+/);
    const domain = domainOf(p.website);
    // le profil LinkedIn du gérant améliore nettement le taux de mobiles trouvés
    const linkedin = p.linkedin_url && PERSON_LINKEDIN.test(p.linkedin_url) ? p.linkedin_url : null;
    return {
      first_name: first,
      last_name: rest.join(" "),
      company_name: p.company,
      ...(domain ? { domain } : {}),
      ...(linkedin ? { linkedin_url: linkedin } : {}),
      enrich_fields: ["contact.phones"],
      custom: { prospect_id: p.id },
    };
  });
  const res = await fetch(`${API}/contact/enrich/bulk?silentFail=true`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ name: `RonyIA ${new Date().toISOString().slice(0, 10)}`, data }),
    cache: "no-store",
  });
  if (res.status === 402) throw new Error("FullEnrich : plus de crédits.");
  if (!res.ok) throw new Error(`FullEnrich ${res.status}`);
  const json = (await res.json()) as { enrichment_id?: string };
  if (!json.enrichment_id) throw new Error("FullEnrich : réponse inattendue");
  return json.enrichment_id;
}

type Phone = { number?: string | null; line_type?: string | null; line_status?: string | null } | null;
type Row = { custom?: { prospect_id?: string }; contact_info?: { most_probable_phone?: Phone } | null };

/** null : pas encore prêt. Sinon, le mobile trouvé pour chaque prospect (null si rien). */
export async function readPhoneLookup(id: string): Promise<{ id: string; phone: string | null }[] | null> {
  const res = await fetch(`${API}/contact/enrich/bulk/${encodeURIComponent(id)}`, { headers: headers(), cache: "no-store" });
  if (res.status === 400) return null; // « Enrichment not ready »
  if (res.status === 404) return [];
  if (!res.ok && res.status !== 402) throw new Error(`FullEnrich ${res.status}`);
  const json = (await res.json()) as { status?: string; data?: Row[] };
  if (json.status === "CREATED" || json.status === "IN_PROGRESS") return null;
  return (json.data ?? [])
    .filter((r) => r.custom?.prospect_id)
    .map((r) => {
      const ph = r.contact_info?.most_probable_phone;
      const ok = ph?.number && ph.line_status !== "INACTIVE";
      return { id: r.custom!.prospect_id!, phone: ok ? ph!.number! : null };
    });
}
