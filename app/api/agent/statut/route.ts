import { NextResponse } from "next/server";
import { aiEnabled } from "@/lib/agent/claude";
import { mailEnabled } from "@/lib/agent/mail";
import { placesEnabled } from "@/lib/server/places";
import { cloudEnabled } from "@/lib/server/supabase";

/** État de la configuration de l'équipe d'agents (sans exposer de secret). */
export async function GET() {
  return NextResponse.json({
    ai: aiEnabled(),
    mail: mailEnabled(),
    cloud: cloudEnabled(),
    places: placesEnabled(),
    access_code_required: Boolean(process.env.AGENT_ACCESS_CODE),
  });
}
