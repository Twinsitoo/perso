import { NextResponse, type NextRequest } from "next/server";
import { apiErrorMessage, checkAccess, enrichCompany } from "@/lib/agent/claude";
import type { Company } from "@/lib/agent/types";

export const maxDuration = 300;

/** Recherche sur le web les coordonnées publiques d'une entreprise (site, standard, email générique, LinkedIn). */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  const body = (await request.json().catch(() => null)) as { company?: Company } | null;
  if (!body?.company?.siren || !body.company.name) {
    return NextResponse.json({ error: "Entreprise manquante." }, { status: 400 });
  }

  try {
    const enrichment = await enrichCompany(body.company);
    return NextResponse.json({ enrichment });
  } catch (e) {
    console.error("enrichir", e);
    return NextResponse.json(
      { error: e instanceof Error && e.message === "no-result" ? "Aucune coordonnée fiable trouvée." : apiErrorMessage(e) },
      { status: 502 },
    );
  }
}
