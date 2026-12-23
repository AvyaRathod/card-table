// Sign-in for players and admins with Supabase Auth, from our own form: email + password straight to Supabase's auth
// API. The session stays on this device and is refreshed before it expires. Roles live in the database (public.profiles):
// every sign-up is a player; the server decides who is an admin.
import { resetAnalytics } from '../analytics';

const KEY = 'cardtable.session';

type Session = { access_token: string; refresh_token: string; expires_at: number };

const load = (): Session | null => {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
};

/** Forgets the session on this device only (the server refused it). */
export const signOutLocal = () => localStorage.removeItem(KEY);

async function auth(path: string, body?: unknown, token?: string, method = 'POST'): Promise<Response> {
  const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('Sign-in is not set up (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).');
  const headers: Record<string, string> = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, { method, headers, body: JSON.stringify(body ?? {}) }).catch(() => null);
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
  localStorage.setItem(KEY, JSON.stringify({ access_token: r.access_token, refresh_token: r.refresh_token, expires_at }));
}

export const isSignedIn = () => load() !== null;

/** A valid access token, refreshed first when it is within a minute of expiring; null when signed out. */
export async function accessToken(): Promise<string | null> {
  const s = load();
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  await startSession(await auth('/token?grant_type=refresh_token', { refresh_token: s.refresh_token })).catch(() => {});
  return load()?.access_token ?? null;
}

/** A new player account. Returns false when Supabase wants the email confirmed first (no session yet). */
export async function signUp(email: string, password: string): Promise<boolean> {
  const back = `${window.location.origin}/signin`;
  const res = await auth(`/signup?redirect_to=${encodeURIComponent(back)}`, { email, password });
  const r = (await res.clone().json().catch(() => ({}))) as { access_token?: string };
  if (res.ok && !r.access_token) return false;
  await startSession(res);
  return true;
}

/** Emails a link that opens /signin ready to set a new password. Supabase answers the same whether or not the address has an account. */
export async function requestReset(email: string): Promise<void> {
  const res = await auth(`/recover?redirect_to=${encodeURIComponent(`${window.location.origin}/signin`)}`, { email });
  if (!res.ok) throw new Error(await problem(res));
}

/** Sets the signed-in user's password (after the link above signed them in). */
export async function setPassword(password: string): Promise<void> {
  const token = await accessToken();
  if (!token) throw new Error('That link has run out. Ask for a new one.');
  const res = await auth('/user', { password }, token, 'PUT');
  if (!res.ok) throw new Error(await problem(res));
}

async function problem(res: Response): Promise<string> {
  const r = (await res.json().catch(() => ({}))) as { msg?: string; error_description?: string; message?: string };
  return r.error_description ?? r.msg ?? r.message ?? `sign-in error ${res.status}`;
}

/** What an emailed link that didn't work says (used or expired), from the URL hash; null when there is none. */
export const linkError = () => new URLSearchParams(window.location.hash.slice(1)).get('error_description');

/**
 * An email's link (confirm the address, reset the password) comes back to /signin with the session in the URL hash: keep
 * it and clear the hash. Says which kind it was, or false when there is none.
 */
export function takeSessionFromUrl(): 'recovery' | 'session' | false {
  const h = new URLSearchParams(window.location.hash.slice(1));
  const access_token = h.get('access_token');
  const refresh_token = h.get('refresh_token');
  if (!access_token || !refresh_token) return false;
  const expires_at = Number(h.get('expires_at')) || Math.floor(Date.now() / 1000) + Number(h.get('expires_in') ?? 3600);
  localStorage.setItem(KEY, JSON.stringify({ access_token, refresh_token, expires_at }));
  history.replaceState(null, '', window.location.pathname + window.location.search);
  return h.get('type') === 'recovery' ? 'recovery' : 'session';
}

export async function signIn(email: string, password: string): Promise<void> {
  await startSession(await auth('/token?grant_type=password', { email, password }));
}

/** Forgets the session here and revokes it at Supabase (best effort: local sign-out happens either way). */
export async function signOut(): Promise<void> {
  const token = load()?.access_token;
  signOutLocal();
  resetAnalytics();
  if (token) await auth('/logout', undefined, token).catch(() => {});
}
