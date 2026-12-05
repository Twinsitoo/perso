import { cloudEnabled, selectAll, upsert } from "@/lib/server/supabase";

/**
 * Compteur de coût de l'IA : chaque appel à Claude ajoute son coût réel (tokens facturés
 * + recherches web) au total du jour, par agent. Stocké dans Supabase (app_state, une clé
 * par mois) ; sans Supabase, gardé en mémoire tant que le serveur tourne.
 */

export type CostAgent = "chef" | "prospection" | "coordonnees" | "emails";
export type CostLine = { usd: number; calls: number };
export type MonthCosts = { month: string; days: Record<string, Partial<Record<CostAgent, CostLine>>> };

/** Prix en dollars par million de tokens (tarifs publics Anthropic). */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};
const WEB_SEARCH_USD = 10 / 1000;

export type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

export function costOf(model: string, u: UsageLike) {
  const key = Object.keys(PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => model.startsWith(k));
  const p = PRICES[key ?? "claude-opus-5-5"];
  return (
    ((u.input_tokens ?? 0) * p.input +
      (u.output_tokens ?? 0) * p.output +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) /
      1_000_000 +
    (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD
  );
}

const parisDay = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(new Date());
const keyOf = (month: string) => `couts:${month}`;

const memory = new Map<string, MonthCosts>();

async function readMonth(month: string): Promise<MonthCosts> {
  if (!cloudEnabled()) return memory.get(month) ?? { month, days: {} };
  const rows = await selectAll<{ value: MonthCosts }>("app_state", `select=value&key=eq.${encodeURIComponent(keyOf(month))}`);
  return rows[0]?.value ?? { month, days: {} };
}

async function writeMonth(m: MonthCosts) {
  if (!cloudEnabled()) {
    memory.set(m.month, m);
    return;
  }
  await upsert("app_state", [{ key: keyOf(m.month), value: m, updated_at: new Date().toISOString() }], "key");
}

/* Les écritures d'une même instance passent l'une après l'autre (pas de total écrasé). */
let chain: Promise<unknown> = Promise.resolve();

/** Ajoute le coût d'un appel. Ne fait jamais échouer l'appel IA. */
export function recordCost(agent: CostAgent, usd: number) {
  if (!(usd > 0)) return Promise.resolve();
  const run = chain.then(async () => {
    const day = parisDay();
    const m = await readMonth(day.slice(0, 7));
    const d = (m.days[day] ??= {});
    const line = (d[agent] ??= { usd: 0, calls: 0 });
    line.usd = Math.round((line.usd + usd) * 1e6) / 1e6;
    line.calls += 1;
    await writeMonth(m);
  });
  chain = run.catch((e) => console.error("coûts", e));
  return chain;
}

export async function monthCosts(month = parisDay().slice(0, 7)) {
  return readMonth(month);
}
