import { NextResponse, type NextRequest } from "next/server";
import { checkCloudAccess } from "@/lib/server/access";
import { resetEngineCounters } from "@/lib/server/engine";

/** Remet à zéro les compteurs des agents côté serveur (après « Vider les prospects »). */
export async function POST(request: NextRequest) {
  const denied = checkCloudAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  try {
    await resetEngineCounters();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Moteur indisponible." }, { status: 502 });
  }
}
