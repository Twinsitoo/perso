import type { Prospect } from "@/types/database";
import { PERSON_LINKEDIN } from "./data";
import { isClosed } from "./verify";

/**
 * Joignabilité d'une fiche. Règle de Rony : sans téléphone OU sans nom du gérant, la fiche est « morte ».
 * L'email et le LinkedIn du gérant sont des bonus.
 */
export type Reach = { phone: boolean; manager: boolean; email: boolean; linkedin: boolean };

export function reachOf(p: Prospect): Reach {
  const name = (p.contact_name ?? "").trim();
  return {
    phone: Boolean(p.phone?.replace(/\D/g, "").length && p.phone.replace(/\D/g, "").length >= 9),
    manager: name.length >= 2 && name.toLowerCase() !== p.company.trim().toLowerCase(),
    email: Boolean(p.email?.includes("@")),
    linkedin: Boolean(p.linkedin_url && PERSON_LINKEDIN.test(p.linkedin_url)),
  };
}

/** Portable (06 / 07, ou +33 6 / +33 7) : en général le gérant en direct, pas le standard. */
export function isMobile(phone: string | null | undefined): boolean {
  let d = (phone ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (d.startsWith("33")) d = d.slice(2).replace(/^0/, ""); // +33 6…, +33 (0)6…
  else d = d.replace(/^0/, "");
  return /^[67]\d{8}$/.test(d);
}

/** Appelable : un numéro ET le nom du gérant, et l'entreprise n'est pas fermée au registre. */
export function isReady(p: Prospect) {
  const r = reachOf(p);
  return r.phone && r.manager && !isClosed(p);
}

/** Morte : pas de numéro ou pas de gérant. */
export function isDead(p: Prospect) {
  return !isReady(p);
}

/** Sert au tri : les portables (06/07) d'abord, puis les fiches les plus complètes. */
export function reachScore(p: Prospect) {
  const r = reachOf(p);
  return (isMobile(p.phone) ? 10 : 0) + (r.phone ? 2 : 0) + (r.manager ? 1 : 0) + (r.email ? 0.5 : 0) + (r.linkedin ? 0.5 : 0);
}

export const DEAD_PHONE_REASON = "Pas de téléphone";
export const DEAD_MANAGER_REASON = "Pas de nom du gérant";

export type ReachFilter = "ready" | "mobile" | "email" | "no_email" | "linkedin" | "no_phone" | "no_manager" | "dead" | "all";

export const REACH_FILTERS: { key: ReachFilter; label: string; test: (p: Prospect) => boolean }[] = [
  { key: "ready", label: "Appelables (tél + gérant)", test: isReady },
  { key: "mobile", label: "Portables 06 / 07", test: (p) => isMobile(p.phone) },
  { key: "email", label: "Appelables avec email", test: (p) => isReady(p) && reachOf(p).email },
  { key: "no_email", label: "Appelables sans email", test: (p) => isReady(p) && !reachOf(p).email },
  { key: "linkedin", label: "Avec LinkedIn du gérant", test: (p) => reachOf(p).linkedin },
  { key: "no_phone", label: "Sans téléphone", test: (p) => !reachOf(p).phone },
  { key: "no_manager", label: "Sans nom du gérant", test: (p) => !reachOf(p).manager },
  { key: "dead", label: "Mortes (sans tél ou sans gérant)", test: isDead },
  { key: "all", label: "Toutes les fiches", test: () => true },
];

/** Liens pour aller chercher le gérant et ses coordonnées soi-même (ouverts par Rony, rien n'est envoyé automatiquement). */
export function searchLinks(p: Prospect): { label: string; href: string }[] {
  const q = (s: string) => encodeURIComponent(s.trim());
  const where = p.city ?? "";
  const who = (p.contact_name ?? "").trim();
  const links = [
    { label: "Dirigeants (annuaire officiel)", href: p.siren ? `https://annuaire-entreprises.data.gouv.fr/dirigeants/${p.siren}` : `https://annuaire-entreprises.data.gouv.fr/rechercher?terme=${q(`${p.company} ${where}`)}` },
    { label: "Pappers", href: `https://www.pappers.fr/recherche?q=${q(p.siren ?? p.company)}` },
    { label: "Google : gérant", href: `https://www.google.com/search?q=${q(`"${p.company}" ${where} ${who || "gérant"}`)}` },
    { label: "LinkedIn : gérant", href: `https://www.linkedin.com/search/results/people/?keywords=${q(who ? `${who} ${p.company}` : p.company)}` },
    { label: "Pages Jaunes", href: `https://www.pagesjaunes.fr/annuaire/chercherlespros?quoiqui=${q(p.company)}&ou=${q(where)}` },
    { label: "Google Maps", href: `https://www.google.com/maps/search/${q(`${p.company} ${where}`)}` },
  ];
  if (p.website) links.splice(2, 0, { label: "Site : mentions légales", href: `https://www.google.com/search?q=${q(`site:${p.website.replace(/^https?:\/\//, "").replace(/\/.*$/, "")} mentions légales`)}` });
  return links;
}
