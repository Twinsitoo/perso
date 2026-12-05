import { NextResponse, type NextRequest } from "next/server";
import { checkAccess } from "@/lib/agent/claude";
import { monthCosts } from "@/lib/server/costs";

/** Coût de l'IA du mois en cours, jour par jour et par agent. */
export async function GET(request: NextRequest) {
  const denied = checkAccess(request, { needsAI: false });
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  try {
    return NextResponse.json(await monthCosts(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Coûts indisponibles." }, { status: 502 });
  }
}
