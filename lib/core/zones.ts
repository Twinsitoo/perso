/** Zones de prospection de Scout : une zone = une liste de départements (vide = toute la France). */
export type Zone = { key: string; label: string; deps: string[] };

export const ZONES: Zone[] = [
  { key: "france", label: "Toute la France", deps: [] },
  { key: "lyon", label: "Région lyonnaise", deps: ["69", "01", "38", "42"] },
  { key: "ara", label: "Auvergne-Rhône-Alpes", deps: ["01", "03", "07", "15", "26", "38", "42", "43", "63", "69", "73", "74"] },
  { key: "idf", label: "Île-de-France", deps: ["75", "77", "78", "91", "92", "93", "94", "95"] },
  { key: "paca", label: "Provence-Alpes-Côte d'Azur", deps: ["04", "05", "06", "13", "83", "84"] },
  { key: "occ", label: "Occitanie", deps: ["09", "11", "12", "30", "31", "32", "34", "46", "48", "65", "66", "81", "82"] },
  { key: "naq", label: "Nouvelle-Aquitaine", deps: ["16", "17", "19", "23", "24", "33", "40", "47", "64", "79", "86", "87"] },
  { key: "ges", label: "Grand Est", deps: ["08", "10", "51", "52", "54", "55", "57", "67", "68", "88"] },
  { key: "hdf", label: "Hauts-de-France", deps: ["02", "59", "60", "62", "80"] },
  { key: "pdl", label: "Pays de la Loire", deps: ["44", "49", "53", "72", "85"] },
  { key: "bre", label: "Bretagne", deps: ["22", "29", "35", "56"] },
  { key: "nor", label: "Normandie", deps: ["14", "27", "50", "61", "76"] },
  { key: "bfc", label: "Bourgogne-Franche-Comté", deps: ["21", "25", "39", "58", "70", "71", "89", "90"] },
  { key: "cvl", label: "Centre-Val de Loire", deps: ["18", "28", "36", "37", "41", "45"] },
  { key: "cor", label: "Corse", deps: ["2A", "2B"] },
];

/** « 69, 1, 38 » → ["69", "01", "38"] : départements valides, sans doublon. */
export function parseDeps(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of (value ?? "").toUpperCase().split(/[\s,;]+/)) {
    const d = /^\d$/.test(raw) ? `0${raw}` : raw;
    if (/^(\d{2}|2A|2B|97\d)$/.test(d) && !out.includes(d)) out.push(d);
  }
  return out;
}

/** Zone prédéfinie qui correspond exactement à ces départements. */
export function zoneOf(deps: string[]): Zone | undefined {
  const key = [...deps].sort().join(",");
  return ZONES.find((z) => [...z.deps].sort().join(",") === key);
}

/** Libellé lisible : « Région lyonnaise », « toute la France » ou « départements 69, 38 ». */
export function zoneLabel(value: string | null | undefined): string {
  const deps = parseDeps(value);
  if (!deps.length) return "toute la France";
  return zoneOf(deps)?.label ?? `département${deps.length > 1 ? "s" : ""} ${deps.join(", ")}`;
}
