import type { Sql } from 'postgres';
import { bodyOf, fail, reply } from './cafe-help';
import type { Env } from './index';
import { networkKey } from './nearby';

// Sign-in through our own address: /signin/api/* passes on to Neon Auth, so its cookie is ours (Safari blocks other sites'
// cookies) and the page only ever holds a token that runs out in minutes. All POST:
//   in {email, password} · up {email, password} · confirm {email, password, code} · resend {email} · forgot {email}
//   reset {email, code, password} · refresh · out
// Signed in = {token}; anything else = {error, code?}, with code 'confirm' when the email address has to be confirmed first.

/** Passwords from the time of Supabase work until the end of 10 January 2027 in India; then the daily clean-up deletes them. */
export const OLD_LOGINS_END = Date.parse('2027-01-11T00:00:00+05:30');

/** The form's fields; null when the email address, the password or the code can't be one. */
function parse(raw: unknown): { email: string; password?: string; code?: string } | null {
  const { email, password, code } = (raw ?? {}) as Record<string, unknown>;
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email.trim())) return null;
  if (password !== undefined && (typeof password !== 'string' || !password || password.length > 128)) return null;
  if (code !== undefined && (typeof code !== 'string' || !/^\d{6}$/.test(code.trim()))) return null;
  return { email: email.trim().toLowerCase(), password, code: code?.trim() };
}

const COOKIE = '__Secure-neon-auth.';
const PER_MINUTE = 30; // a cafe's team shares one address
let calls = new Map<string, number>();
let minute = 0;
/** shortcut: counted per running copy of the Worker, in memory; Neon's own limit (a few wrong tries in 10 s, for everyone together) stands behind it. */
function limited(ip: string | null): boolean {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) [calls, minute] = [new Map(), now];
  const key = networkKey(ip);
  const n = (calls.get(key) ?? 0) + 1;
  calls.set(key, n);
  return n > PER_MINUTE;
}

/** Neon's words, where ours help more. */
const WORDS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Wrong email or password.',
  EMAIL_NOT_VERIFIED: 'Confirm your email address first.',
  INVALID_OTP: 'That code is not right.',
  OTP_EXPIRED: 'That code has run out. Ask for a new one.',
  TOO_MANY_ATTEMPTS: 'Too many wrong codes. Ask for a new one.',
  PASSWORD_TOO_SHORT: 'Use a password of at least 8 characters.',
};

export async function loginApi(req: Request, env: Env, db: () => Sql, url: URL): Promise<Response> {
  const base = env.NEON_AUTH_URL?.replace(/\/+$/, '');
  if (!base) return reply(fail(503, 'Sign-in is not set up.'));
  // The cookie signs a request in, so only our own pages may send one.
  if (req.method !== 'POST' || req.headers.get('Origin') !== url.origin) return reply(fail(403, 'not allowed'));
  const action = url.pathname.slice('/signin/api/'.length);
  const mine = (req.headers.get('Cookie') ?? '').split(/; */).filter((c) => c.startsWith(COOKIE)).join('; ');

  // Neon knows the app's address, not every cafe's.
  const site = env.ALLOWED_ORIGIN?.startsWith('http') ? env.ALLOWED_ORIGIN : url.origin;
  const neon = (path: string, body?: unknown, cookie = '') =>
    fetch(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Origin: site, ...(cookie && { Cookie: cookie }) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const refused = async (res: Response) => {
    const r = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    const error = res.status === 429 ? 'Too many tries. Wait a minute and try again.' : (WORDS[r?.code ?? ''] ?? r?.message ?? 'Sign-in did not work. Try again.');
    return Response.json({ error, ...(r?.code === 'EMAIL_NOT_VERIFIED' && { code: 'confirm' }) }, { status: res.status >= 500 ? 502 : res.status });
  };
  /** The answer that signs someone in: Neon's cookies, made ours, and the token they give. */
  const signedIn = async (res: Response) => {
    const set = res.headers.getSetCookie().filter((c) => c.startsWith(COOKIE));
    const cookie = set.length ? set.map((c) => c.split(';')[0]).join('; ') : mine;
    const session = cookie ? await neon('/get-session', undefined, cookie) : null;
    const token = session?.headers.get('set-auth-jwt');
    if (!token) return reply(fail(401, 'Sign in again.'));
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    for (const c of [...set, ...session!.headers.getSetCookie().filter((s) => s.startsWith(COOKIE))]) headers.append('Set-Cookie', ours(c));
    return Response.json({ token }, { headers });
  };

  if (action === 'refresh') return mine ? signedIn(new Response()) : reply(fail(401, 'Sign in again.'));
  if (action === 'out') {
    if (mine) await neon('/sign-out', {}, mine).catch(() => null);
    const headers = new Headers();
    for (const c of mine.split('; ').filter(Boolean)) headers.append('Set-Cookie', `${c.split('=')[0]}=; Path=/signin/api; Max-Age=0; Secure; HttpOnly; SameSite=Lax`);
    return Response.json({ ok: true }, { headers });
  }

  if (limited(req.headers.get('CF-Connecting-IP'))) return reply(fail(429, 'Too many tries. Wait a minute and try again.'));
  const sent = parse(await bodyOf(req));
  if (!sent) return reply(fail(400, action === 'confirm' || action === 'reset' ? 'Check the code: it has 6 numbers.' : 'Check the email address and password.'));
  const { email, password, code } = sent;
  const signUp = (pass: string) => neon('/sign-up/email', { email, password: pass, name: email.split('@')[0] });
  const sendCode = () => neon('/email-otp/send-verification-otp', { email, type: 'email-verification' });
  /** Signed in with the new account: the old password is no longer needed. */
  const forget = async () => void (await db()`DELETE FROM old_logins WHERE email = ${email}`);

  if (action === 'in' && password) {
    let res = await neon('/sign-in/email', { email, password });
    if (res.status === 401 && (await oldPassword(db(), email, password))) {
      // An account with this address that never got in (someone else's try, or a "forgot" left half way) makes room. One
      // that did get in has no old password left, so it can't come here.
      await db()`DELETE FROM neon_auth."user" WHERE lower(email) = ${email}`;
      const made = await signUp(password);
      if (!made.ok) return refused(made);
      await db()`UPDATE neon_auth."user" SET "emailVerified" = true WHERE lower(email) = ${email}`; // Supabase had confirmed it
      res = await neon('/sign-in/email', { email, password });
    }
    if (!res.ok) return refused(res);
    return (await Promise.all([signedIn(res), forget()]))[0];
  }
  if (action === 'up' && password) {
    await db()`DELETE FROM neon_auth."user" WHERE lower(email) = ${email} AND NOT "emailVerified"`; // the latest try counts
    const res = await signUp(password);
    if (!res.ok) return refused(res);
    // Says the same when the address already has an account, so nobody can find out who has one.
    const mail = await sendCode();
    return mail.ok ? Response.json({ error: 'Confirm your email address first.', code: 'confirm' }, { status: 403 }) : refused(mail);
  }
  if (action === 'resend') {
    const res = await sendCode();
    return res.ok ? reply({ ok: true }) : refused(res);
  }
  if (action === 'confirm' && code && password) {
    // The password first: someone else may have signed up with this address and be waiting for its owner to confirm it.
    const known = await neon('/sign-in/email', { email, password });
    if (known.status === 401) return reply(fail(401, 'Create the account again, then use the newest code.'));
    const res = await neon('/email-otp/verify-email', { email, otp: code });
    if (!res.ok) return refused(res);
    await forget();
    return signedIn(res);
  }
  if (action === 'forgot') {
    // Someone who hasn't signed in since Supabase has no account to reset yet: make one nobody knows the password of.
    const [waiting] = await db()`SELECT 1 FROM profiles WHERE lower(email) = ${email} AND auth_id IS NULL`;
    if (waiting) await signUp(crypto.randomUUID() + crypto.randomUUID());
    const res = await neon('/email-otp/request-password-reset', { email });
    return res.ok ? reply({ ok: true }) : refused(res);
  }
  if (action === 'reset' && code && password) {
    const res = await neon('/email-otp/reset-password', { email, otp: code, password });
    if (!res.ok) return refused(res);
    await forget();
    const back = await neon('/sign-in/email', { email, password });
    return back.ok ? signedIn(back) : refused(back);
  }
  return reply(fail(404, 'not found'));
}

/** Neon sets its cookie for use from other sites; ours stays on this one, and only goes to these routes. */
const ours = (c: string) =>
  [...c.split(/; */).filter((p) => !/^(path|samesite|domain|partitioned)\b/i.test(p)), 'Path=/signin/api', 'SameSite=Lax'].join('; ');

const oldPassword = async (sql: Sql, email: string, password: string) =>
  Date.now() < OLD_LOGINS_END && (await sql`SELECT 1 FROM old_logins WHERE email = ${email} AND password = crypt(${password}, password)`).length > 0;

/** Daily: after the last day, the old passwords nobody came back for are deleted. Their profiles stay: "Forgot password?" opens them. */
export const purgeOldLogins = async (sql: Sql, now = Date.now()) => {
  if (now >= OLD_LOGINS_END) await sql`DELETE FROM old_logins`;
};
