import nodemailer, { type Transporter } from "nodemailer";

/**
 * Envoi d'emails depuis la boîte Gmail de l'agence (SMTP Gmail + mot de passe d'application).
 * Variables : GMAIL_USER (adresse Gmail), GMAIL_APP_PASSWORD (16 caractères, myaccount.google.com/apppasswords).
 */
export function mailEnabled() {
  return Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
}


let transport: Transporter | null = null;

export async function sendMail({ to, subject, text, fromName }: { to: string; subject: string; text: string; fromName: string }) {
  transport ??= nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "") },
  });
  const user = process.env.GMAIL_USER!;
  const info = await transport.sendMail({
    from: fromName ? { name: fromName, address: user } : user,
    to,
    subject,
    text,
  });
  return info.messageId;
}
