import { NextResponse, type NextRequest } from "next/server";
import { apiErrorMessage, checkAccess, planDay } from "@/lib/agent/claude";
import type { TeamSnapshot } from "@/lib/agent/types";

export const maxDuration = 120;

/** Chef d'équipe : établit le plan du jour à partir de la situation du pipeline. */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  const snapshot = (await request.json().catch(() => null)) as TeamSnapshot | null;
  if (!snapshot?.date || !Array.isArray(snapshot.pipeline)) {
    return NextResponse.json({ error: "Situation du pipeline manquante." }, { status: 400 });
  }
  try {
    return NextResponse.json(await planDay(snapshot));
  } catch (e) {
    console.error("chef", e);
    return NextResponse.json({ error: apiErrorMessage(e) }, { status: 502 });
  }
}
