/** Compare le code reçu à AGENT_ACCESS_CODE, sans se laisser piéger par un espace ou un retour à la ligne copié en trop. */
export function codeMatches(received: string | null, expected: string) {
  const clean = (v: string) => v.replace(/^["'s]+|["'s]+$/g, "");
  if (!received) return false;
  let got = received;
  try {
    got = decodeURIComponent(received);
  } catch {
    // pas encodé
  }
  return clean(got) === clean(expected) || clean(received) === clean(expected);
}
