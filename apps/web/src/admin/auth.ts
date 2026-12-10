// Admin sign-in with Supabase Auth: an emailed magic link brings the admin back to /admin with the access token in the
// URL hash (implicit flow), kept for the tab only. The server checks the token and the ADMIN_EMAILS list on every call.
// shortcut: no refresh token use, so a sign-in lasts as long as one access token (1 h by default); add supabase-js if that bites.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
const KEY = 'cardtable.admin.token';

/** The saved access token, picking up a fresh one from the magic link's redirect first. */
export function adminToken(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const fresh = hash.get('access_token');
  if (fresh) {
    sessionStorage.setItem(KEY, fresh);
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  return sessionStorage.getItem(KEY);
}

export const signOut = () => sessionStorage.removeItem(KEY);

/** Emails a sign-in link that comes back to this page. Only existing Supabase users get one. */
export async function sendSignInLink(email: string): Promise<void> {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('Sign-in is not set up (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).');
  const back = window.location.origin + window.location.pathname;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/otp?redirect_to=${encodeURIComponent(back)}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, create_user: false }),
  }).catch(() => null);
  if (!res) throw new Error('Could not reach the sign-in service.');
  if (!res.ok) {
    const r = (await res.json().catch(() => ({}))) as { msg?: string; error_description?: string; message?: string };
    throw new Error(r.msg ?? r.error_description ?? r.message ?? `sign-in error ${res.status}`);
  }
}
