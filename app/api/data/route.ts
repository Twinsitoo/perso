import { NextResponse, type NextRequest } from "next/server";
import { checkCloudAccess } from "@/lib/server/access";
import { loadData, sanitizeDiff, saveDiff } from "@/lib/server/data";

export const maxDuration = 60;

/** Toutes les données (null si la base n'a encore rien reçu). */
export async function GET(request: NextRequest) {
  const denied = checkCloudAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  try {
    return NextResponse.json({ data: await loadData() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Base indisponible." }, { status: 502 });
  }
}

/** Enregistre les changements faits dans l'app (lignes ajoutées, modifiées, supprimées). */
export async function POST(request: NextRequest) {
  const denied = checkCloudAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  const diff = sanitizeDiff(await request.json().catch(() => null));
  if (!diff) return NextResponse.json({ error: "Changements illisibles." }, { status: 400 });
  try {
    await saveDiff(diff);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("data", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Base indisponible." }, { status: 502 });
  }
}
