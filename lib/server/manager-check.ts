/**
 * Vérification du gérant ACTUEL dans le registre officiel (recherche-entreprises.api.gouv.fr, gratuit, sans IA).
 * Le registre ne liste que les dirigeants en poste : si le nom de la fiche n'y est plus, ce n'est plus le gérant.
 */
const API = "https://recherche-entreprises.api.gouv.fr/search";

type Dirigeant = { type_dirigeant?: string; nom?: string; prenoms?: string; qualite?: string | null };
type Row = {
  siren: string;
  nom_complet: string;
  etat_administratif?: string | null;
  dirigeants?: Dirigeant[];
  siege?: { code_postal?: string | null; libelle_commune?: string | null } | null;
};

export type ManagerCheckInput = { id: string; siren?: string | null; company: string; city?: string | null; contact_name?: string | null };

export type ManagerCheckResult = {
  id: string;
  /** ok : le nom de la fiche est bien un dirigeant actuel ; changed : le registre indique quelqu'un d'autre ;
   *  closed : entreprise fermée ; unknown : introuvable / pas de dirigeant personne physique. */
  status: "ok" | "changed" | "closed" | "unknown";
  siren: string | null;
  /** Dirigeants actuels (personnes physiques), le premier est le plus pertinent. */
  current: { name: string; role: string | null }[];
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length > 1);

function titleCase(s: string) {
  return s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
}

/** Le nom de la fiche correspond-il à ce dirigeant ? (nom de famille commun, prénom si connu) */
function sameName(contact: string, d: Dirigeant) {
  const a = norm(contact);
  const last = norm(d.nom ?? "");
  const first = norm(d.prenoms ?? "");
  if (!a.length || !last.length) return false;
  const lastHit = last.some((w) => a.includes(w));
  const firstHit = !first.length || first.some((w) => a.includes(w)) || a.length === 1;
  return lastHit && firstHit;
}

/** Ordre de pertinence : gérant / président / titulaire avant les autres qualités. */
function rank(d: Dirigeant) {
  const q = (d.qualite ?? "").toLowerCase();
  if (/g[ée]rant|pr[ée]sident|directeur g[ée]n[ée]ral|exploitant|entrepreneur/.test(q)) return 0;
  if (/directeur/.test(q)) return 1;
  return 2;
}

async function query(params: URLSearchParams): Promise<Row[]> {
  let res = await fetch(`${API}?${params}`, { headers: { Accept: "application/json" }, cache: "no-store" });
  for (let attempt = 0; res.status === 429 && attempt < 4; attempt++) {
    const wait = Number(res.headers.get("retry-after")) * 1000 || 1200 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, Math.min(wait, 8000)));
    res = await fetch(`${API}?${params}`, { headers: { Accept: "application/json" }, cache: "no-store" });
  }
  if (!res.ok) throw new Error(`registre ${res.status}`);
  return ((await res.json()) as { results?: Row[] }).results ?? [];
}

function people(r: Row) {
  return (r.dirigeants ?? []).filter((d) => d.type_dirigeant === "personne physique" && d.nom).sort((a, b) => rank(a) - rank(b));
}

export async function checkManager(x: ManagerCheckInput): Promise<ManagerCheckResult> {
  const base = new URLSearchParams({ minimal: "true", include: "dirigeants,siege", per_page: "5" });
  let row: Row | undefined;
  if (x.siren && /^\d{9}$/.test(x.siren)) {
    const p = new URLSearchParams(base);
    p.set("q", x.siren);
    row = (await query(p)).find((r) => r.siren === x.siren);
  } else {
    // fiche sans SIREN (import Google Maps…) : on cherche l'entreprise active du même nom dans la même ville
    const p = new URLSearchParams(base);
    p.set("q", `${x.company} ${x.city ?? ""}`.trim().slice(0, 80));
    p.set("etat_administratif", "A");
    const want = norm(x.company);
    const city = norm(x.city ?? "");
    row = (await query(p)).find((r) => {
      const name = norm(r.nom_complet);
      const nameOk = want.filter((w) => name.includes(w)).length >= Math.min(2, want.length);
      const cityOk = !city.length || city.some((w) => norm(r.siege?.libelle_commune ?? "").includes(w));
      return nameOk && cityOk;
    });
  }
  if (!row) return { id: x.id, status: "unknown", siren: x.siren ?? null, current: [] };
  const current = people(row).map((d) => ({ name: titleCase(`${(d.prenoms ?? "").split(/[\s,]+/)[0]} ${(d.nom ?? "").replace(/\s*\(.*?\)/g, "")}`.trim()), role: d.qualite ? titleCase(d.qualite) : null }));
  if (row.etat_administratif && row.etat_administratif !== "A") return { id: x.id, status: "closed", siren: row.siren, current };
  if (!current.length) return { id: x.id, status: "unknown", siren: row.siren, current };
  const contact = (x.contact_name ?? "").trim();
  const ok = contact && people(row).some((d) => sameName(contact, d));
  return { id: x.id, status: ok ? "ok" : "changed", siren: row.siren, current };
}
