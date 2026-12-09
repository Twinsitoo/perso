import { NextResponse, type NextRequest } from "next/server";
import { runAgent, pruneLog, type EngineAgent } from "@/lib/server/engine";
import { codeMatches } from "@/lib/server/code";

export const maxDuration = 300;

/**
 * Tournée du matin, lancée par Vercel Cron (voir vercel.json), même app fermée :
 * - /api/engine/cron/scout (vers 6 h) : Chrono range l'agenda, Atlas fait le plan (Scout ne cherche plus automatiquement) ;
 * - /api/engine/cron/lynx (vers 7 h) : Lynx trouve leurs numéros.
 * Les limites du jour s'appliquent (objectif, réserve) : c'est un passage automatique.
 * Vercel envoie « Authorization: Bearer <CRON_SECRET> » quand la variable CRON_SECRET existe.
 */
const STEPS: Record<string, EngineAgent[][]> = {
  // Scout ne tourne plus le matin (trop de prospects) : seulement l'agenda et le plan
  scout: [["agenda"]],
  // Lynx ne tourne plus le matin : seulement quand tu le lances
  lynx: [],
};

export async function GET(request: NextRequest, { params }: { params: Promise<{ step: string }> }) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Ajoute la variable CRON_SECRET sur Vercel." }, { status: 503 });
  const auth = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;
  if (!codeMatches(auth, secret)) return NextResponse.json({ error: "Non autorisé." }, { status: 401 });

  const { step } = await params;
  const groups = STEPS[step];
  if (!groups) return NextResponse.json({ error: `Étape inconnue. Valeurs possibles : ${Object.keys(STEPS).join(", ")}.` }, { status: 400 });

  const results = [];
  try {
    for (const group of groups) {
      const done = await Promise.all(group.map((a) => runAgent(a)));
      for (const r of done) console.log(`[tournée ${step}] ${r.agent} · ${r.ran ? "a travaillé" : "rien fait"} · ${r.status} · ${r.message}`);
      results.push(...done);
    }
    if (step === "scout") await pruneLog().catch(() => null);
    return NextResponse.json({ results });
  } catch (e) {
    console.error("tournée", step, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Tournée interrompue." }, { status: 502 });
  }
}
