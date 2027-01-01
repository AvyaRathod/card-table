// Sign-in for players and admins, from our own form: email + password to our server, which passes them to Neon Auth
// (apps/server/src/login.ts). The server keeps the session in a cookie this code can't read; here is only a token that
// runs out in minutes and is renewed before it does. Roles live in the database (public.profiles): every sign-up is a
// player; the server decides who is an admin.
import { resetAnalytics } from '../analytics';
import { SERVER_URL } from '../net/server';

const KEY = 'cardtable.session';

type Session = { access_token: string; expires_at: number };

const load = (): Session | null => {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
};

const drop = () => localStorage.removeItem(KEY);
/** The server refused the token: forgets the session on this device. Not when it had only run out because sign-in was too busy to renew it. */
export const signOutLocal = () => {
  if ((load()?.expires_at ?? 0) > Date.now() / 1000) drop();
};

/** The address has to be confirmed first, with the code we emailed. */
export class ConfirmFirst extends Error {}

/** One of the server's sign-in routes. Keeps the session it gives. */
async function call(action: string, body: object = {}): Promise<void> {
  const res = await fetch(`${SERVER_URL}/signin/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) throw new Error('Could not reach the sign-in service.');
  const r = (await res.json().catch(() => ({}))) as { token?: string; error?: string; code?: string };
  if (!res.ok) {
    if (action === 'refresh' && res.status !== 401) throw new Error('later'); // busy, not signed out
    drop();
    throw r.code === 'confirm' ? new ConfirmFirst(r.error) : new Error(r.error ?? `sign-in error ${res.status}`);
  }
  if (!r.token) return;
  const { exp } = JSON.parse(atob(r.token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { exp: number };
  localStorage.setItem(KEY, JSON.stringify({ access_token: r.token, expires_at: exp }));
}

export const isSignedIn = () => load() !== null;

let renewing: Promise<void> | null = null;
/** A valid access token, renewed first when it is within a minute of expiring; null when signed out. */
export async function accessToken(): Promise<string | null> {
  const s = load();
  if (!s) return null;
  if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  await (renewing ??= call('refresh').catch(() => {}).finally(() => (renewing = null)));
  return load()?.access_token ?? null;
}

export const signIn = (email: string, password: string) => call('in', { email, password });
/** A new player account. Always ends in `ConfirmFirst`: the code is on its way. */
export const signUp = (email: string, password: string) => call('up', { email, password });
export const confirmEmail = (email: string, password: string, code: string) => call('confirm', { email, password, code });
export const sendCodeAgain = (email: string) => call('resend', { email });
/** Emails a code to set a new password with. The answer is the same whether or not the address has an account. */
export const requestReset = (email: string) => call('forgot', { email });
export const resetPassword = (email: string, code: string, password: string) => call('reset', { email, code, password });

/** Forgets the session here and ends it on the server (best effort: local sign-out happens either way). */
export async function signOut(): Promise<void> {
  drop();
  resetAnalytics();
  await call('out').catch(() => {});
}
