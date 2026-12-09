import type { DoNotCallEntry, Prospect, Settings } from "@/types/database";

/**
 * Liste « ne plus appeler » et dédoublonnage.
 * Un prospect sur la liste n'apparaît plus dans aucune file d'appel ni d'email,
 * et il est refusé s'il revient par un import (comparaison par numéro ET par nom).
 */

/** 9 derniers chiffres : « +33 6 12 34 56 78 », « 0033612345678 » et « 06 12 34 56 78 » donnent la même clé. */
export function normPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : null;
}

const LEGAL = /\b(sarl|sas|sasu|eurl|sa|sci|snc|selarl|selas|scm|ei|eirl|ets|etablissements?|societe|ste)\b/g;

export function normName(name: string | null | undefined): string {
  return (name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(LEGAL, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type Blocklist = { phones: Set<string>; names: Set<string> };

export function blocklistOf(settings: Settings): Blocklist {
  const list = settings.do_not_call ?? [];
  return {
    phones: new Set(list.map((e) => normPhone(e.phone)).filter((x): x is string => Boolean(x))),
    names: new Set(list.map((e) => normName(e.company)).filter(Boolean)),
  };
}

export function isBlocked(b: Blocklist, x: { phone?: string | null; company: string; call_status?: string | null }) {
  if (x.call_status === "ne_plus_appeler") return true;
  const ph = normPhone(x.phone);
  return Boolean((ph && b.phones.has(ph)) || b.names.has(normName(x.company)));
}

/** Index des fiches existantes pour repérer un doublon (téléphone, nom + adresse/ville, fiche Google). */
export function duplicateIndex(prospects: Prospect[]) {
  const phones = new Set<string>();
  const places = new Set<string>();
  const keys = new Set<string>();
  const key = (company: string, where: string | null | undefined) => `${normName(company)}|${normName(where)}`;
  for (const p of prospects) {
    const ph = normPhone(p.phone);
    if (ph) phones.add(ph);
    if (p.google_place_id) places.add(p.google_place_id);
    keys.add(key(p.company, p.address));
    keys.add(key(p.company, p.city));
  }
  return {
    has(x: { phone?: string | null; company: string; address?: string | null; city?: string | null; google_place_id?: string | null }) {
      const ph = normPhone(x.phone);
      return Boolean(
        (ph && phones.has(ph)) ||
          (x.google_place_id && places.has(x.google_place_id)) ||
          (x.address && keys.has(key(x.company, x.address))) ||
          (x.city && keys.has(key(x.company, x.city))),
      );
    },
    add(x: { phone?: string | null; company: string; address?: string | null; city?: string | null; google_place_id?: string | null }) {
      const ph = normPhone(x.phone);
      if (ph) phones.add(ph);
      if (x.google_place_id) places.add(x.google_place_id);
      if (x.address) keys.add(key(x.company, x.address));
      if (x.city) keys.add(key(x.company, x.city));
    },
  };
}

export function dncEntry(p: Pick<Prospect, "phone" | "company">, reason?: string | null): DoNotCallEntry {
  return { phone: p.phone ?? null, company: p.company, at: new Date().toISOString(), reason: reason ?? null };
}
