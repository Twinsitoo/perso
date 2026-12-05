/** Compare le code reçu à AGENT_ACCESS_CODE, sans se laisser piéger par un espace ou un retour à la ligne copié en trop. */
const clean = (v: string) => v.replace(/^["'\s]+|["'\s]+$/g, "");

export function codeMatches(received: string | null, expected: string) {
  if (!received) return false;
  let decoded = received;
  try {
    decoded = decodeURIComponent(received);
  } catch {
    // pas encodé
  }
  const want = clean(expected);
  return clean(received) === want || clean(decoded) === want;
}
