import { NextResponse, type NextRequest } from "next/server";
import { checkCloudAccess } from "@/lib/server/access";
import { engineSnapshot } from "@/lib/server/engine";

/** État des agents côté serveur et journal d'activité (affichés sur la page Agents). */
export async function GET(request: NextRequest) {
  const denied = checkCloudAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  try {
    return NextResponse.json(await engineSnapshot(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Moteur indisponible." }, { status: 502 });
  }
}
