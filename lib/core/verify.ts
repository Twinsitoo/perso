import type { Prospect } from "@/types/database";
import {
  COMPANY_LINKEDIN_PREFIX,
  DIRECT_PREFIX,
  PERSON_LINKEDIN,
  STANDARD_PREFIX,
  genericEmailOf,
  patchProspect,
  standardOf,
  type AppData,
} from "./data";
import { managerEmailOf } from "./manager";

/**
 * Vérification du gérant ACTUEL au registre officiel. Stockée dans une ligne de `needs` :
 * « Vérif. gérant : ok 2026-12-10 » (ok | change | ferme | inconnu).
 */
export const CHECK_PREFIX = "Vérif. gérant : ";
export const OLD_MANAGER_PREFIX = "Ancien gérant (plus en poste) : ";
const GENERIC_EMAIL_PREFIX = "Email accueil : ";

export type CheckStatus = "ok" | "change" | "ferme" | "inconnu";
export type ManagerCheckResult = {
  id: string;
  status: "ok" | "changed" | "closed" | "unknown";
  siren: string | null;
  current: { name: string; role: string | null }[];
};

/** Une vérification reste valable 30 jours. */
const VALID_DAYS = 30;

export function managerCheckOf(p: Pick<Prospect, "needs">): { status: CheckStatus; date: string } | null {
  const line = p.needs?.split("\n").find((l) => l.startsWith(CHECK_PREFIX));
  const m = line?.slice(CHECK_PREFIX.length).match(/^(ok|change|ferme|inconnu) (\d{4}-\d{2}-\d{2})/);
  return m ? { status: m[1] as CheckStatus, date: m[2] } : null;
}

export function oldManagerOf(p: Pick<Prospect, "needs">): string | null {
  return p.needs?.split("\n").find((l) => l.startsWith(OLD_MANAGER_PREFIX))?.slice(OLD_MANAGER_PREFIX.length) ?? null;
}

/** À vérifier : jamais vérifié, ou vérifié il y a plus de 30 jours. */
export function needsCheck(p: Prospect, today: string) {
  const c = managerCheckOf(p);
  if (!c) return true;
  const age = (Date.parse(today) - Date.parse(c.date)) / 86_400_000;
  return age > VALID_DAYS;
}

/** Entreprise fermée au registre : fiche morte. */
export function isClosed(p: Pick<Prospect, "needs">) {
  return managerCheckOf(p)?.status === "ferme";
}

function setLine(needs: string | null, prefix: string, value: string | null): string | null {
  const lines = (needs ?? "").split("\n").filter((l) => l && !l.startsWith(prefix));
  if (value) lines.push(prefix + value);
  return lines.join("\n") || null;
}

/**
 * Ce n'est plus le gérant : on garde une trace de l'ancien, on retire tout ce qui était à lui
 * (son LinkedIn, sa ligne directe, son email nominatif) et on met le nouveau s'il est connu.
 */
export function replaceManager(p: Prospect, next: { name: string; role: string | null } | null): Prospect {
  let needs = p.needs;
  const old = (p.contact_name ?? "").trim();
  const oldLinkedin = p.linkedin_url && PERSON_LINKEDIN.test(p.linkedin_url) ? p.linkedin_url : null;
  if (old) needs = setLine(needs, OLD_MANAGER_PREFIX, [old, oldLinkedin].filter(Boolean).join(" · "));
  // sa ligne directe : on revient au standard
  let phone = p.phone;
  const standard = standardOf(p);
  if (standard) phone = standard;
  needs = setLine(needs, STANDARD_PREFIX, null);
  needs = setLine(needs, DIRECT_PREFIX, null); // Lynx recherchera le contact direct du nouveau
  // son email nominatif : on revient à l'email de l'accueil
  let email = p.email;
  if (email && managerEmailOf(p) === email) email = genericEmailOf(p);
  needs = setLine(needs, GENERIC_EMAIL_PREFIX, null);
  // son LinkedIn : on remet la page entreprise si on l'avait
  let linkedin = p.linkedin_url;
  if (oldLinkedin) {
    const company = p.needs?.split("\n").find((l) => l.startsWith(COMPANY_LINKEDIN_PREFIX))?.slice(COMPANY_LINKEDIN_PREFIX.length) ?? null;
    linkedin = company;
    needs = setLine(needs, COMPANY_LINKEDIN_PREFIX, null);
  }
  return { ...p, contact_name: next?.name ?? null, job_title: next?.role ?? null, phone, email, linkedin_url: linkedin, mobile_perso: standard ? false : p.mobile_perso, needs };
}

/** Applique les résultats du registre aux fiches. Renvoie combien de gérants ont été corrigés. */
export function applyManagerChecksOp(d: AppData, results: ManagerCheckResult[], today: string): { data: AppData; changed: number; closed: number; ok: number } {
  let prospects = d.prospects;
  let changed = 0;
  let closed = 0;
  let ok = 0;
  for (const r of results) {
    if (!prospects.some((p) => p.id === r.id)) continue;
    prospects = patchProspect({ ...d, prospects }, r.id, (p) => {
      const siren = p.siren ?? r.siren ?? null;
      if (r.status === "ok") {
        ok++;
        // on complète la fonction officielle si elle manque
        const me = r.current.find((c) => c.name.toLowerCase().includes((p.contact_name ?? "").trim().split(/\s+/).at(-1)?.toLowerCase() ?? "\u0000"));
        return { ...p, siren, job_title: p.job_title || me?.role || null, needs: setLine(p.needs, CHECK_PREFIX, `ok ${today}`) };
      }
      if (r.status === "changed") {
        changed++;
        const q = replaceManager(p, r.current[0] ?? null);
        return { ...q, siren, needs: setLine(q.needs, CHECK_PREFIX, `change ${today}`) };
      }
      if (r.status === "closed") {
        closed++;
        return { ...p, siren, needs: setLine(p.needs, CHECK_PREFIX, `ferme ${today}`) };
      }
      return { ...p, siren, needs: setLine(p.needs, CHECK_PREFIX, `inconnu ${today}`) };
    });
  }
  return { data: { ...d, prospects }, changed, closed, ok };
}
