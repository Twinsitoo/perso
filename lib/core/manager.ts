import type { Prospect } from "@/types/database";
import { directContactOf, hasDirectContact, PERSON_LINKEDIN, standardOf } from "./data";
export { COMPANY_LINKEDIN, COMPANY_LINKEDIN_PREFIX, PERSON_LINKEDIN, type ManagerInfo } from "./data";

export type ManagerFact = { key: string; label: string; value: string | null; href?: string };

const GENERIC_LOCAL = /^(contact|accueil|info|infos|secretariat|secr[eé]tariat|bonjour|hello|cabinet|rdv|admin|direction|commercial|devis|compta|office|mail)$/i;

/** Ligne directe / portable pro du gérant, si on l'a. */
export function directLineOf(p: Pick<Prospect, "phone" | "needs">): string | null {
  if (standardOf(p) && p.phone) return p.phone; // le numéro principal est déjà la ligne du gérant
  const m = directContactOf(p)?.match(/ligne\s+([+\d][\d\s.()-]{7,}?)(?=\s*[·(]|$)/);
  return m ? m[1].trim() : null;
}

/** Email nominatif du gérant (pas contact@ / accueil@…). */
export function managerEmailOf(p: Pick<Prospect, "email" | "needs" | "contact_name">): string | null {
  const m = directContactOf(p)?.match(/email\s+(\S+@\S+)/);
  if (m) return m[1];
  const local = p.email?.split("@")[0] ?? "";
  const first = (p.contact_name ?? "").trim().split(/\s+/)[0]?.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (p.email && first && first.length > 1 && local.toLowerCase().includes(first)) return p.email;
  return p.email && local && !GENERIC_LOCAL.test(local) && hasDirectContact(p) ? p.email : null;
}

/** Les 6 données du gérant à avoir avant d'appeler, pour le joindre en direct sans passer par le secrétariat. */
export function managerFacts(p: Prospect): ManagerFact[] {
  const [first, ...rest] = (p.contact_name ?? "").trim().split(/\s+/).filter(Boolean);
  const linkedin = p.linkedin_url && PERSON_LINKEDIN.test(p.linkedin_url) ? p.linkedin_url : null;
  const line = directLineOf(p);
  const email = managerEmailOf(p);
  return [
    { key: "first", label: "Prénom", value: first ?? null },
    { key: "last", label: "Nom", value: rest.join(" ") || null },
    { key: "role", label: "Fonction", value: p.job_title?.trim() || null },
    { key: "linkedin", label: "Profil LinkedIn", value: linkedin ? "Profil trouvé" : null, href: linkedin ?? undefined },
    { key: "line", label: "Ligne directe / portable", value: line, href: line ? `tel:${line.replace(/[^\d+]/g, "")}` : undefined },
    { key: "email", label: "Email du gérant", value: email, href: email ? `mailto:${email}` : undefined },
  ];
}

export function managerScore(p: Prospect) {
  const facts = managerFacts(p);
  return { have: facts.filter((f) => f.value).length, total: facts.length };
}

/** Il manque le nom complet ou le profil LinkedIn du gérant : Lynx doit le chercher. */
export function managerMissing(p: Prospect) {
  const parts = (p.contact_name ?? "").trim().split(/\s+/).filter(Boolean);
  return parts.length < 2 || !(p.linkedin_url && PERSON_LINKEDIN.test(p.linkedin_url));
}
