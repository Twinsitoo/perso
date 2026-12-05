import { NextResponse, type NextRequest } from "next/server";
import { checkCloudAccess } from "@/lib/server/access";
import { ENGINE_AGENTS, isEngineAgent, markTrigger, pruneLog, runAgent } from "@/lib/server/engine";

export const maxDuration = 300;

/**
 * Fait travailler un agent (?agent=prospection) ou tous (?agent=all).
 * Appelé par n8n toutes les 5 minutes (en-tête x-trigger: n8n), ou par l'app (« Lancer maintenant »).
 * ?force=1 ignore le délai entre deux passages (pas les plafonds du jour).
 */
export async function POST(request: NextRequest) {
  const denied = checkCloudAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  const sp = request.nextUrl.searchParams;
  const which = sp.get("agent") ?? "all";
  const force = sp.get("force") === "1";
  if (which !== "all" && !isEngineAgent(which)) {
    return NextResponse.json({ error: `Agent inconnu. Valeurs possibles : all, ${ENGINE_AGENTS.join(", ")}.` }, { status: 400 });
  }
  try {
    const trigger = request.headers.get("x-trigger");
    if (trigger === "n8n") await markTrigger("n8n");
    const agents = which === "all" ? ENGINE_AGENTS : [which];
    const results = await Promise.all(agents.map((a) => runAgent(a, { force })));
    for (const r of results) console.log(`[moteur] ${r.agent} · ${r.ran ? "a travaillé" : "rien fait"} · ${r.status} · ${r.message}`);
    if (which === "all" || which === "agenda") await pruneLog().catch(() => null);
    return NextResponse.json(which === "all" ? { results } : results[0]);
  } catch (e) {
    console.error("engine run", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Moteur indisponible." }, { status: 502 });
  }
}
