import { NextResponse, type NextRequest } from "next/server";
import { searchCompanies } from "@/lib/server/sirene";

/** Recherche d’entreprises dans le registre officiel (voir lib/server/sirene.ts). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const r = await searchCompanies({
    departement: sp.get("departement") ?? "",
    code_postal: sp.get("code_postal") ?? "",
    secteur: sp.get("secteur") ?? "",
    q: sp.get("q") ?? "",
    tailles: (sp.get("tailles") ?? "").split(","),
    page: Number(sp.get("page")) || 1,
    established: sp.get("established") === "1",
  });
  return r.ok ? NextResponse.json(r.body) : NextResponse.json({ error: r.error }, { status: r.status });
}
