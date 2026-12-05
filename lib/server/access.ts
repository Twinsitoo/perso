import type { NextRequest } from "next/server";
import { cloudEnabled } from "@/lib/server/supabase";
import { codeMatches } from "@/lib/server/code";

/**
 * Accès aux données partagées et au moteur : code d'accès obligatoire en ligne
 * (en-tête x-agent-code = AGENT_ACCESS_CODE), aussi bien pour l'app que pour n8n.
 */
export function checkCloudAccess(request: NextRequest): { error: string; status: number } | null {
  if (!cloudEnabled()) {
    return { error: "Base partagée non configurée : ajoute SUPABASE_URL et SUPABASE_SECRET_KEY (voir README).", status: 503 };
  }
  const expected = process.env.AGENT_ACCESS_CODE;
  if (!expected) {
    if (process.env.VERCEL) return { error: "Ajoute la variable AGENT_ACCESS_CODE sur Vercel pour protéger tes données.", status: 503 };
    return null;
  }
  if (!codeMatches(request.headers.get("x-agent-code"), expected)) {
    return { error: "Code d'accès invalide : renseigne-le dans Paramètres → Équipe d'agents IA.", status: 401 };
  }
  return null;
}
