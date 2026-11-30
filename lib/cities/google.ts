// The Apps Script calls us with John's own Google OAuth token. We ask Google who the token belongs to,
// and accept only the TJ Capital mailbox. No shared secret has to be copied anywhere.
const ALLOWED = /^tj\.?capital\.?re@gmail\.com$/i;
const cache = new Map<string, { email: string; until: number }>();
export async function googleUser(req: Request): Promise<string | null> {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!t) return null;
  const c = cache.get(t); if (c && c.until > Date.now()) return c.email;
  const r = await fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(t)}`, { cache: "no-store" });
  if (!r.ok) return null;
  const j = await r.json();
  const email = String(j.email || "");
  if (!ALLOWED.test(email) || j.email_verified === "false") return null;
  cache.set(t, { email, until: Date.now() + 5 * 60e3 });
  return email;
}
