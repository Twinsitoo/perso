import { NextResponse, type NextRequest } from "next/server";
import { analyseCompanies, apiErrorMessage, checkAccess } from "@/lib/agent/claude";
import { DEFAULT_OFFER, type Company } from "@/lib/agent/types";
import { sizesFocus } from "@/lib/agent/sectors";

export const maxDuration = 300;

/** Note chaque entreprise (potentiel), propose une automatisation et rédige une accroche. */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  const body = (await request.json().catch(() => null)) as { companies?: Company[]; offer?: string; sizes?: string[] } | null;
  const companies = (body?.companies ?? []).filter((c) => c && typeof c.siren === "string").slice(0, 25);
  if (!companies.length) return NextResponse.json({ error: "Aucune entreprise à analyser." }, { status: 400 });
  const offer = (body?.offer || DEFAULT_OFFER).slice(0, 2000);

  try {
    const analyses = await analyseCompanies(companies, offer, Array.isArray(body?.sizes) ? sizesFocus(body.sizes.filter((x) => typeof x === "string")) : null);
    return NextResponse.json({ analyses });
  } catch (e) {
    console.error("analyse", e);
    return NextResponse.json({ error: apiErrorMessage(e) }, { status: 502 });
  }
}
