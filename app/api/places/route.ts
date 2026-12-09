import { NextResponse, type NextRequest } from "next/server";
import { checkAccess } from "@/lib/agent/claude";
import { PLACES_QUERIES, searchPlaces } from "@/lib/server/places";

/** Import de leads : établissements Google Maps d'un secteur dans une ville (API officielle Places, pas de scraping). */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request, { needsAI: false });
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  const body = (await request.json().catch(() => null)) as { sector?: string; city?: string; keyword?: string; page?: string | null } | null;
  const city = body?.city?.trim().slice(0, 80);
  const what = body?.keyword?.trim().slice(0, 80) || PLACES_QUERIES[body?.sector ?? ""];
  if (!city || !what) return NextResponse.json({ error: "Choisis un secteur et une ville." }, { status: 400 });

  try {
    return NextResponse.json(await searchPlaces(`${what} ${city}`, body?.page ?? null));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Google Maps ne répond pas." }, { status: 502 });
  }
}
