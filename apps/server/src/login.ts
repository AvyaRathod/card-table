import type { Sql } from 'postgres';
import { bodyOf, fail, hashOf, newToken, reply } from './cafe-help';
import type { Env } from './index';
import { phoneNumber } from './loyalty';
import { networkHash } from './nearby';

// Sign-in with a mobile number and a texted code. Twilio Verify makes, sends and checks the code; who is signed in is in
// our own `sessions`: a cookie the page can't read, and a short token made from it that the page sends along. All POST:
// Where cafes have addresses of their own (SLUG.CAFE_DOMAIN), the cookie is for all of them: signed in once is signed in everywhere.
//   /signin/api/code {phone} · check {phone, code} · refresh · out
// Signed in = {token, expires, user, isNew?}; anything else = {error}. Never put a number or a code in a log or an error.

const COOKIE = '__Secure-banter';
const SESSION_MS = 180 * 86_400_000; // long, as every sign-in costs a text message; starts again with each visit
const TOKEN_MS = 60 * 60_000;
/** Every text message costs money, so each number gets only so many. Nothing else about signing in is limited here: wrong codes cost nothing, and Twilio stops them at 5 a code. */
const PER_HOUR = 5;
const PER_DAY = 10;

/** `seconds` 0 = signed out. With more than one address, also a cookie that pages can read and says only "signed in": theirs to ask for a token (auth/auth.ts). */
function cookies(env: Env, value: string, seconds: number): Headers {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const add = (name: string, v: string, max: number, rest: string) => headers.append('Set-Cookie', `${name}=${v}; ${rest}; Max-Age=${max}; Secure; SameSite=Lax`);
  if (!env.CAFE_DOMAIN) add(COOKIE, value, seconds, 'Path=/signin/api; HttpOnly');
  else {
    add(COOKIE, '', 0, 'Path=/signin/api; HttpOnly'); // the one for a single address, from before 2 January 2027; can go after July 2027
    add(COOKIE, value, seconds, `Domain=${env.CAFE_DOMAIN}; Path=/signin/api; HttpOnly`);
    add('banter-in', seconds ? '1' : '', seconds, `Domain=${env.CAFE_DOMAIN}; Path=/`);
  }
  return headers;
}

/** A short token for a signed-in cookie, and the cookie again with its time started over. */
async function signedIn(env: Env, sql: Sql, session: string, hash: string, userId: string, isNew = false): Promise<Response> {
  const token = newToken();
  const expires = Date.now() + TOKEN_MS;
  await sql`INSERT INTO sessions (hash, user_id, parent, expires_at) VALUES (${await hashOf(token)}, ${userId}::uuid, ${hash}, ${new Date(expires)})`;
  return Response.json(
    { token, expires: Math.floor(expires / 1000), user: userId, ...(isNew && { isNew }) },
    { headers: cookies(env, session, SESSION_MS / 1000) },
  );
}

/** Null = send it; otherwise why not. Counts this one first, so many at once can't slip through together. `network` is only noted, to see where misuse comes from. */
async function tooMany(sql: Sql, phone: string, network: string): Promise<string | null> {
  const [me] = await sql<{ id: string }[]>`INSERT INTO codes_sent (phone, network) VALUES (${phone}, ${network}) RETURNING id`;
  const [n] = await sql<{ just: number; hour: number; day: number }[]>`
    SELECT count(*) FILTER (WHERE sent_at > now() - interval '30 seconds')::int AS just, count(*) FILTER (WHERE sent_at > now() - interval '1 hour')::int AS hour, count(*)::int AS day
    FROM codes_sent WHERE phone = ${phone} AND sent_at > now() - interval '1 day' AND id <> ${me!.id}`;
  const why =
    n!.just ? 'We just sent a code. Wait half a minute before asking again.'
    : n!.day >= PER_DAY ? 'Too many codes asked for. Try again tomorrow.'
    : n!.hour >= PER_HOUR ? 'Too many codes asked for. Try again in an hour.'
    : null;
  if (why) await sql`DELETE FROM codes_sent WHERE id = ${me!.id}`; // not sent, so it doesn't count
  return why;
}

export async function loginApi(req: Request, env: Env, db: () => Sql, url: URL): Promise<Response> {
  // The cookie signs a request in, so only our own pages may send one.
  if (req.method !== 'POST' || req.headers.get('Origin') !== url.origin) return reply(fail(403, 'not allowed'));
  const action = url.pathname.slice('/signin/api/'.length);
  const mine = new RegExp(`(?:^|; *)${COOKIE}=([\\w-]{22})`).exec(req.headers.get('Cookie') ?? '')?.[1];

  if (action === 'refresh') {
    const hash = mine && (await hashOf(mine));
    const [row] = hash
      ? await db()<{ user_id: string }[]>`UPDATE sessions SET expires_at = ${new Date(Date.now() + SESSION_MS)} WHERE hash = ${hash} AND parent IS NULL AND expires_at > now() RETURNING user_id`
      : [];
    return row ? signedIn(env, db(), mine!, hash!, row.user_id) : reply(fail(401, 'Sign in again.'));
  }
  if (action === 'out') {
    if (mine) await db()`DELETE FROM sessions WHERE hash = ${await hashOf(mine)}`;
    return Response.json({ ok: true }, { headers: cookies(env, '', 0) });
  }
  if (action !== 'code' && action !== 'check') return reply(fail(404, 'not found'));

  const { TWILIO_VERIFY_URL: service, TWILIO_API_KEY: key, TWILIO_API_SECRET: secret } = env;
  if (!service || !key || !secret) return reply(fail(503, 'Sign-in is not set up yet.'));
  const sent = ((await bodyOf(req)) ?? {}) as { phone?: unknown; code?: unknown };
  // Indian numbers only: a text abroad can cost many times more, and that is what fraudsters look for.
  const phone = typeof sent.phone === 'string' && sent.phone.length < 40 ? phoneNumber(sent.phone, 'INR') : null;
  if (!phone?.startsWith('+91')) return reply(fail(400, 'Check the number: an Indian mobile number has 10 digits.'));
  const twilio = async (path: string, form: Record<string, string>) => {
    const res = await fetch(`${service}${path}`, { method: 'POST', headers: { Authorization: `Basic ${btoa(`${key}:${secret}`)}` }, body: new URLSearchParams(form) });
    return { status: res.status, body: ((await res.json().catch(() => null)) ?? {}) as { status?: string; code?: number } };
  };

  if (action === 'code') {
    const why = await tooMany(db(), phone, await networkHash(req.headers.get('CF-Connecting-IP'), env.NEARBY_SALT ?? 'cardtable-dev-salt'));
    if (why) return reply(fail(429, why));
    const r = await twilio('/Verifications', { To: phone, Channel: 'sms' });
    if (r.status < 300) return reply({ ok: true });
    console.error('twilio', r.status, r.body.code); // e.g. 401 = wrong key, 20003 = out of money or wrong key
    return reply(
      r.status === 429 || r.body.code === 60203 ? fail(429, 'Too many codes sent to this number. Wait 10 minutes.')
      : r.body.code === 60200 || r.body.code === 60205 ? fail(400, 'We can’t text that number. Check it, or use another.')
      : fail(502, 'We couldn’t send the code. Try again in a minute.'),
    );
  }

  const code = typeof sent.code === 'string' ? sent.code.trim() : '';
  if (!/^\d{6}$/.test(code)) return reply(fail(400, 'Check the code: it has 6 numbers.'));
  const r = await twilio('/VerificationCheck', { To: phone, Code: code });
  if (r.status === 404) return reply(fail(400, 'That code has run out. Ask for a new one.'));
  if (r.status === 429) return reply(fail(429, 'Too many wrong codes. Wait 10 minutes, then ask for a new one.'));
  if (r.status >= 300) return console.error('twilio', r.status, r.body.code), reply(fail(502, 'We couldn’t check the code. Try again.'));
  if (r.body.status !== 'approved') return reply(fail(400, 'That code is not right.'));

  const sql = db();
  const [made] = await sql<{ id: string }[]>`INSERT INTO profiles (phone) VALUES (${phone}) ON CONFLICT (phone) DO NOTHING RETURNING id`;
  const [user] = made ? [made] : await sql<{ id: string }[]>`SELECT id FROM profiles WHERE phone = ${phone}`;
  const session = newToken();
  const hash = await hashOf(session);
  await sql`INSERT INTO sessions (hash, user_id, expires_at) VALUES (${hash}, ${user!.id}::uuid, ${new Date(Date.now() + SESSION_MS)})`;
  return signedIn(env, sql, session, hash, user!.id, !!made);
}

/** Daily: sessions that have run out, and the numbers codes went to. */
export const cleanUpLogins = (sql: Sql) =>
  Promise.all([sql`DELETE FROM sessions WHERE expires_at < now()`, sql`DELETE FROM codes_sent WHERE sent_at < now() - interval '1 day'`]);
