import { NextResponse, type NextRequest } from "next/server";
import { apiErrorMessage, checkAccess, draftEmails, type DraftInput } from "@/lib/agent/claude";
import { DEFAULT_OFFER } from "@/lib/agent/types";

export const maxDuration = 300;

/** Agent Emails : rédige les premiers emails de prospection (10 maximum par appel). */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  const body = (await request.json().catch(() => null)) as { items?: DraftInput[]; offer?: string; sender_name?: string } | null;
  const items = (body?.items ?? []).filter((x) => x?.id && x.company?.name).slice(0, 10);
  if (!items.length) return NextResponse.json({ error: "Aucun prospect à qui écrire." }, { status: 400 });

  try {
    const emails = await draftEmails(items, (body?.offer || DEFAULT_OFFER).slice(0, 2000), (body?.sender_name ?? "").slice(0, 100));
    return NextResponse.json({ emails });
  } catch (e) {
    console.error("emails", e);
    return NextResponse.json({ error: apiErrorMessage(e) }, { status: 502 });
  }
}
