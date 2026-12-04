import { NextResponse, type NextRequest } from "next/server";
import { checkAccess } from "@/lib/agent/claude";
import { mailEnabled, sendMail } from "@/lib/agent/mail";

export const maxDuration = 60;

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** Envoie UN email validé par l'utilisateur depuis la boîte Gmail configurée. */
export async function POST(request: NextRequest) {
  const denied = checkAccess(request, { needsAI: false });
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });
  if (!mailEnabled()) {
    return NextResponse.json(
      { error: "Gmail n'est pas configuré : ajoute GMAIL_USER et GMAIL_APP_PASSWORD (voir README)." },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => null)) as { to?: string; subject?: string; text?: string; from_name?: string } | null;
  const to = body?.to?.trim() ?? "";
  const subject = body?.subject?.trim() ?? "";
  const text = body?.text?.trim() ?? "";
  if (!EMAIL.test(to)) return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
  if (!subject || !text) return NextResponse.json({ error: "Objet et message obligatoires." }, { status: 400 });
  if (subject.length > 200 || text.length > 10000) return NextResponse.json({ error: "Email trop long." }, { status: 400 });

  try {
    const id = await sendMail({ to, subject, text, fromName: (body?.from_name ?? "").slice(0, 100) });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    console.error("envoyer", e);
    const auth = e instanceof Error && /auth|credentials|535/i.test(e.message);
    return NextResponse.json(
      { error: auth ? "Gmail refuse la connexion : vérifie GMAIL_USER et le mot de passe d'application." : "L'envoi a échoué, réessaie." },
      { status: 502 },
    );
  }
}
