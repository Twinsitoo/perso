import { NextResponse, type NextRequest } from "next/server";
import { apiErrorMessage, checkAccess, draftFollowUp } from "@/lib/agent/claude";

export const maxDuration = 120;

/** Plume : réécrit l'email de suivi d'un « envoyez-moi un mail » (un seul email par appel, jamais d'envoi). */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const company = str(b?.company, 200);
  const draft = str(b?.draft, 4000);
  if (!company || !draft) return NextResponse.json({ error: "Brouillon manquant." }, { status: 400 });
  const slots = (Array.isArray(b?.slots) ? b.slots : []).map((x) => str(x, 80)).filter((x): x is string => Boolean(x)).slice(0, 2);
  try {
    const email = await draftFollowUp({
      company,
      draft,
      slots,
      contact_name: str(b?.contact_name, 120),
      sector: str(b?.sector, 120),
      city: str(b?.city, 120),
      problem: str(b?.problem, 500),
      video_url: str(b?.video_url, 500),
      sender_name: str(b?.sender_name, 100) ?? "",
    });
    return NextResponse.json(email);
  } catch (e) {
    console.error("relance", e);
    return NextResponse.json({ error: apiErrorMessage(e) }, { status: 502 });
  }
}
