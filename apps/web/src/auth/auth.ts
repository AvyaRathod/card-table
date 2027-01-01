// Sign-in for players and admins, from our own form: a mobile number and the code our server texts to it
// (apps/server/src/login.ts). The server keeps the session in a cookie this code can't read; here is only a token that
// runs out within the hour and is renewed before it does. Roles live in the database (public.profiles): every sign-up is a
// player; the server decides who is an admin.
import { resetAnalytics } from '../analytics';
import { CAFE_DOMAIN, SERVER_URL } from '../net/server';

const KEY = 'cardtable.session';

/** `user`: whose it is (analytics.ts). */
type Session = { access_token: string; expires_at: number; user: string };

const load = (): Session | null => {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
};

/**
 * Signed in at another of our addresses (a cafe's, the app's): this one has no token yet, but the server will give it one.
 * The server sets this cookie for all of them next to the one that counts.
 */
const elsewhere = () => typeof document !== 'undefined' && /(?:^|; )banter-in=1/.test(document.cookie);

const drop = () => {
  localStorage.removeItem(KEY);
  if (CAFE_DOMAIN) document.cookie = `banter-in=; Domain=${CAFE_DOMAIN}; Path=/; Max-Age=0; Secure; SameSite=Lax`;
};
/** The server refused the token: forgets the session on this device. Not when it had only run out because sign-in was too busy to renew it. */
export const signOutLocal = () => {
  if ((load()?.expires_at ?? 0) > Date.now() / 1000) drop();
};

/** One of the server's sign-in routes. Keeps the session it gives. */
async function call(action: string, body: object = {}): Promise<{ isNew?: boolean }> {
  const res = await fetch(`${SERVER_URL}/signin/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) throw new Error('Could not reach the sign-in service.');
  const r = (await res.json().catch(() => ({}))) as { token?: string; expires?: number; user?: string; isNew?: boolean; error?: string };
  if (!res.ok) {
    if (action === 'refresh' && res.status !== 401) throw new Error('later'); // busy, not signed out
    drop();
    throw new Error(r.error ?? `sign-in error ${res.status}`);
  }
  if (r.token) localStorage.setItem(KEY, JSON.stringify({ access_token: r.token, expires_at: r.expires!, user: r.user! } satisfies Session));
  return r;
}

export const isSignedIn = () => load() !== null || elsewhere();

let renewing: Promise<unknown> | null = null;
/** A valid access token, renewed first when it is within a minute of expiring; null when signed out. */
export async function accessToken(): Promise<string | null> {
  const s = load();
  if (!s && !elsewhere()) return null;
  if (s && s.expires_at - 60 > Date.now() / 1000) return s.access_token;
  await (renewing ??= call('refresh').catch(() => {}).finally(() => (renewing = null)));
  return load()?.access_token ?? null;
}

export const sendCode = (phone: string) => call('code', { phone });
/** Signs in with the texted code. True = the number was new, so this made its account. */
export const checkCode = async (phone: string, code: string) => !!(await call('check', { phone, code })).isNew;

/** Forgets the session here and ends it on the server (best effort: local sign-out happens either way). */
export async function signOut(): Promise<void> {
  drop();
  resetAnalytics();
  await call('out').catch(() => {});
}
