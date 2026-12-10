// Admin sign-in with Supabase Auth, from our own form: email + password straight to Supabase's auth API, no redirect.
// The session is kept for the tab only and refreshed before it expires. The server checks the token and ADMIN_EMAILS.
const KEY = 'cardtable.admin.session';

type Session = { access_token: string; refresh_token: string; expires_at: number };

const load = (): Session | null => {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
};

/** Forgets the session in this tab only (the server refused it). */
export const signOutLocal = () => sessionStorage.removeItem(KEY);

async function auth(path: string, body?: unknown, token?: string): Promise<Response> {
  const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('Sign-in is not set up (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).');
  const headers: Record<string, string> = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, { method: 'POST', headers, body: JSON.stringify(body ?? {}) }).catch(() => null);
  if (!res) throw new Error('Could not reach the sign-in service.');
  return res;
}

async function startSession(res: Response): Promise<void> {
  const r = (await res.json().catch(() => ({}))) as Partial<Session> & { expires_in?: number; msg?: string; error_description?: string; message?: string };
  if (!res.ok || !r.access_token || !r.refresh_token) {
    signOutLocal();
    throw new Error(r.error_description ?? r.msg ?? r.message ?? `sign-in error ${res.status}`);
  }
  const expires_at = r.expires_at ?? Math.floor(Date.now() / 1000) + (r.expires_in ?? 3600);
  sessionStorage.setItem(KEY, JSON.stringify({ access_token: r.access_token, refresh_token: r.refresh_token, expires_at }));
}

export const isSignedIn = () => load() !== null;

/** A valid access token, refreshed first when it is within a minute of expiring; null when signed out. */
export async function adminToken(): Promise<string | null> {
  const s = load();
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  await startSession(await auth('/token?grant_type=refresh_token', { refresh_token: s.refresh_token })).catch(() => {});
  return load()?.access_token ?? null;
}

export async function signIn(email: string, password: string): Promise<void> {
  await startSession(await auth('/token?grant_type=password', { email, password }));
}

/** Forgets the session here and revokes it at Supabase (best effort: local sign-out happens either way). */
export async function signOut(): Promise<void> {
  const token = load()?.access_token;
  signOutLocal();
  if (token) await auth('/logout', undefined, token).catch(() => {});
}
