/**
 * Accès à Supabase (Postgres) via son API REST, uniquement côté serveur, avec la clé secrète.
 * Variables : SUPABASE_URL (https://xxxx.supabase.co) et SUPABASE_SECRET_KEY
 * (clé « secret » sb_secret_… ou ancienne clé service_role). Le navigateur ne la voit jamais.
 */
export function cloudEnabled() {
  return Boolean(process.env.SUPABASE_URL && secretKey());
}

function secretKey() {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
}

function headers(extra: Record<string, string> = {}): Record<string, string> {
  const key = secretKey();
  const h: Record<string, string> = { apikey: key, "Content-Type": "application/json", ...extra };
  // Les anciennes clés service_role (JWT) passent aussi en Bearer ; les nouvelles sb_secret_ non.
  if (key.startsWith("eyJ")) h.Authorization = `Bearer ${key}`;
  return h;
}

function url(path: string) {
  return `${process.env.SUPABASE_URL!.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "")}/rest/v1/${path}`;
}

export class MissingColumnError extends Error {}

async function check(res: Response, what: string) {
  if (res.ok) return;
  const body = await res.text().catch(() => "");
  console.error(`supabase ${what}`, res.status, body.slice(0, 500));
  if (res.status === 404 && /relation|schema cache/i.test(body)) {
    throw new Error("Tables Supabase absentes : exécute supabase/schema.sql dans l'éditeur SQL de Supabase.");
  }
  if (res.status === 401 || res.status === 403) throw new Error("Clé Supabase refusée : vérifie SUPABASE_SECRET_KEY.");
  // Colonne inconnue (migration pas encore exécutée) : l'appelant peut réessayer sans les nouvelles colonnes
  if (res.status === 400 && /PGRST204|column/i.test(body)) throw new MissingColumnError(body.slice(0, 200));
  throw new Error(`Base de données indisponible (${res.status}).`);
}

/** Toutes les lignes d'une table (par pages de 1000, la limite de Supabase). */
export async function selectAll<T>(table: string, query = "select=*"): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(url(`${table}?${query}`), {
      headers: headers({ Range: `${from}-${from + 999}`, "Range-Unit": "items" }),
      cache: "no-store",
    });
    await check(res, `select ${table}`);
    const rows = (await res.json()) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function upsert(table: string, rows: object[], onConflict = "id") {
  for (let i = 0; i < rows.length; i += 500) {
    const res = await fetch(url(`${table}?on_conflict=${onConflict}`), {
      method: "POST",
      headers: headers({ Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(rows.slice(i, i + 500)),
    });
    await check(res, `upsert ${table}`);
  }
}

export async function insert(table: string, rows: object[], { ignoreDuplicates = false } = {}) {
  if (!rows.length) return;
  const res = await fetch(url(table), {
    method: "POST",
    headers: headers({ Prefer: `${ignoreDuplicates ? "resolution=ignore-duplicates," : ""}return=minimal` }),
    body: JSON.stringify(rows),
  });
  await check(res, `insert ${table}`);
}

const quote = (v: string) => `"${v.replace(/"/g, '\\"')}"`;

export async function removeIds(table: string, ids: string[], column = "id") {
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids.slice(i, i + 100).map(quote).join(",");
    const res = await fetch(url(`${table}?${column}=in.(${encodeURIComponent(list)})`), {
      method: "DELETE",
      headers: headers({ Prefer: "return=minimal" }),
    });
    await check(res, `delete ${table}`);
  }
}

/** Met à jour les lignes qui correspondent au filtre PostgREST ; renvoie les lignes modifiées. */
export async function patch<T>(table: string, filter: string, values: object): Promise<T[]> {
  const res = await fetch(url(`${table}?${filter}`), {
    method: "PATCH",
    headers: headers({ Prefer: "return=representation" }),
    body: JSON.stringify(values),
  });
  await check(res, `update ${table}`);
  return (await res.json()) as T[];
}

export async function removeWhere(table: string, filter: string) {
  const res = await fetch(url(`${table}?${filter}`), { method: "DELETE", headers: headers({ Prefer: "return=minimal" }) });
  await check(res, `delete ${table}`);
}
