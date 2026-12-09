import { NextResponse, type NextRequest } from "next/server";
import { checkCloudAccess } from "@/lib/server/access";
import { insert } from "@/lib/server/supabase";

/**
 * Journal d'appels inviolable : ajout seul. La table refuse toute modification ou suppression
 * (trigger SQL, voir supabase/migrations/2026-12-09-phase3-journal-appels.sql).
 */
export async function POST(request: NextRequest) {
  const denied = checkCloudAccess(request);
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  const body = (await request.json().catch(() => null)) as { entries?: Record<string, unknown>[] } | null;
  const str = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const rows = (body?.entries ?? [])
    .slice(0, 500)
    .map((e) => ({
      id: str(e.id, 64),
      prospect_id: str(e.prospect_id, 64),
      company: str(e.company, 200),
      phone: str(e.phone, 40),
      outcome: str(e.outcome, 40),
      objection: str(e.objection, 200),
      note: str(e.note, 2000),
      called_at: str(e.called_at, 40),
    }))
    .filter((r) => r.id && r.prospect_id && r.company && r.outcome && r.called_at && !Number.isNaN(Date.parse(r.called_at)));
  if (!rows.length) return NextResponse.json({ ok: true, count: 0 });
  try {
    // ignoreDuplicates : un renvoi de la même ligne (même id) ne crée pas de doublon
    await insert("call_log", rows, { ignoreDuplicates: true });
    return NextResponse.json({ ok: true, count: rows.length });
  } catch (e) {
    console.error("call-log", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Journal d'appels indisponible (migration SQL de la phase 3 à passer ?)." }, { status: 502 });
  }
}
