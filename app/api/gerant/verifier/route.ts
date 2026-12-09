import { NextResponse, type NextRequest } from "next/server";
import { checkAccess } from "@/lib/agent/claude";
import { checkManager, type ManagerCheckInput, type ManagerCheckResult } from "@/lib/server/manager-check";

export const maxDuration = 120;

/** Vérifie le gérant actuel de quelques fiches dans le registre officiel (gratuit, sans IA). 20 fiches max par appel. */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request, { needsAI: false });
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  const body = (await request.json().catch(() => null)) as { prospects?: ManagerCheckInput[] } | null;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const list = (Array.isArray(body?.prospects) ? body.prospects : [])
    .slice(0, 20)
    .map((p) => ({ id: str(p?.id, 80), siren: str(p?.siren, 9), company: str(p?.company, 200), city: str(p?.city, 120), contact_name: str(p?.contact_name, 120) }))
    .flatMap((p): ManagerCheckInput[] => (p.id && p.company ? [{ ...p, id: p.id, company: p.company }] : []));
  if (!list.length) return NextResponse.json({ error: "Aucune fiche à vérifier." }, { status: 400 });
  const results: ManagerCheckResult[] = [];
  for (const p of list) {
    try {
      results.push(await checkManager(p));
    } catch (e) {
      console.error("verifier gerant", e instanceof Error ? e.message : e);
      results.push({ id: p.id, status: "unknown", siren: p.siren ?? null, current: [] });
    }
    await new Promise((r) => setTimeout(r, 150)); // le registre limite les requêtes par seconde
  }
  return NextResponse.json({ results });
}
