import { createExecutionContext, env } from 'cloudflare:test';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { OLD_LOGINS_END, purgeOldLogins } from '../src/login';
import { BASE, accessToken } from './helpers';

const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, onnotice: () => {} });
const OLD_ID = '00000000-0000-4000-8000-00000000e001';
const OLD = { email: 'old-owner@example.com', password: 'kept-from-before' };
const CODE = '123456';
const passwords = new Map<string, string>(); // the stand-in's, by email

/** Neon Auth as it answered on the dev branch (1 January 2027); its accounts are in neon_auth."user", like the real ones. */
async function neon(url: string, init: RequestInit): Promise<Response> {
  const path = url.slice(env.NEON_AUTH_URL!.length);
  const b = JSON.parse(String(init.body ?? '{}')) as { email: string; password: string; otp: string };
  const no = (status: number, code: string) => Response.json({ code, message: code }, { status });
  const [user] = b.email ? await sql<{ id: string; emailVerified: boolean }[]>`SELECT * FROM neon_auth."user" WHERE email = ${b.email}` : [];
  const session = (id: string) => Response.json({}, { headers: { 'Set-Cookie': `__Secure-neon-auth.session_token=${id}; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=None; Partitioned` } });
  const verified = (email: string) => sql`UPDATE neon_auth."user" SET "emailVerified" = true WHERE email = ${email}`;
  if (path === '/sign-up/email') {
    if (!user) await sql`INSERT INTO neon_auth."user" (email) VALUES (${b.email})`, passwords.set(b.email, b.password);
    return Response.json({ token: null });
  }
  if (path === '/sign-in/email') {
    if (!user || passwords.get(b.email) !== b.password) return no(401, 'INVALID_EMAIL_OR_PASSWORD');
    return user.emailVerified ? session(user.id) : no(403, 'EMAIL_NOT_VERIFIED');
  }
  if (path === '/email-otp/verify-email') return b.otp !== CODE || !user ? no(400, 'INVALID_OTP') : (await verified(b.email), session(user.id));
  if (path === '/email-otp/reset-password') return b.otp !== CODE || !user ? no(400, 'INVALID_OTP') : (passwords.set(b.email, b.password), await verified(b.email), Response.json({ success: true }));
  if (path === '/get-session') {
    const id = /session_token=([^;]+)/.exec(new Headers(init.headers).get('Cookie') ?? '')?.[1];
    const [who] = await sql`SELECT * FROM neon_auth."user" WHERE id = ${id!}::uuid`;
    return Response.json({}, who ? { headers: { 'set-auth-jwt': await accessToken(id, { email: who.email, emailVerified: who.emailVerified }) } } : {});
  }
  return Response.json({ success: true });
}

const visit = (path: string, init: RequestInit = {}) => worker.fetch(new Request(`${BASE}${path}`, init), env, createExecutionContext());
const post = (action: string, body: object = {}, headers: Record<string, string> = {}) =>
  visit(`/signin/api/${action}`, { method: 'POST', body: JSON.stringify(body), headers: { Origin: new URL(BASE).origin, 'CF-Connecting-IP': crypto.randomUUID(), ...headers } });
const me = async (res: Response) => (await visit('/me', { headers: { Authorization: `Bearer ${((await res.json()) as { token: string }).token}` } })).json();
const oldLogins = async () => (await sql`SELECT email FROM old_logins`).map((r) => r.email);

beforeEach(async () => {
  vi.useRealTimers();
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => neon(url, init)));
  passwords.clear();
  await sql`DELETE FROM neon_auth."user"`;
  await sql`DELETE FROM old_logins`;
  await sql`DELETE FROM profiles WHERE email LIKE ${'%old-owner@%'} OR email LIKE ${'new-%'}`;
  await sql`INSERT INTO profiles (id, email, role) VALUES (${OLD_ID}::uuid, ${OLD.email}, 'admin')`;
  await sql`INSERT INTO old_logins VALUES (${OLD.email}, crypt(${OLD.password}, gen_salt('bf', 4)))`;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await sql`DELETE FROM profiles WHERE id = ${OLD_ID}::uuid`;
  await sql.end();
});

describe('accounts from before Neon', () => {
  it('the old password signs in, keeps the account, and is then deleted', async () => {
    expect((await post('in', { ...OLD, password: 'a wrong one' })).status).toBe(401);
    expect(await oldLogins()).toEqual([OLD.email]);
    const res = await post('in', { ...OLD, email: ' Old-Owner@Example.com ' });
    expect(res.status).toBe(200);
    expect(await me(res)).toMatchObject({ id: OLD_ID, email: OLD.email, role: 'admin' });
    expect(await oldLogins()).toEqual([]);
    expect(await me(await post('in', OLD))).toMatchObject({ id: OLD_ID });
  });

  it("someone else signing up with the address doesn't get the account, or stop its owner", async () => {
    expect((await post('up', { email: OLD.email, password: 'the-strangers' })).status).toBe(403);
    expect((await post('in', { email: OLD.email, password: 'the-strangers' })).status).toBe(403);
    // Even the right code doesn't confirm a password its owner didn't choose.
    expect((await post('confirm', { email: OLD.email, password: 'the-owners-own', code: CODE })).status).toBe(401);
    expect(await me(await post('in', OLD))).toMatchObject({ id: OLD_ID });
    expect((await post('in', { email: OLD.email, password: 'the-strangers' })).status).toBe(401);
  });

  it('an unconfirmed address opens no profile', async () => {
    const res = await visit('/me', { headers: { Authorization: `Bearer ${await accessToken(crypto.randomUUID(), { email: OLD.email, emailVerified: false })}` } });
    expect(res.status).toBe(401);
  });

  it('forgot password: the emailed code opens the same account; the old password stops working', async () => {
    expect((await post('forgot', { email: OLD.email })).status).toBe(200);
    expect((await post('reset', { email: OLD.email, code: '000000', password: 'brand-new-1' })).status).toBe(400);
    expect(await me(await post('reset', { email: OLD.email, code: CODE, password: 'brand-new-1' }))).toMatchObject({ id: OLD_ID, role: 'admin' });
    expect((await post('in', OLD)).status).toBe(401);
  });

  it('asking for a code and then remembering the old password still works', async () => {
    await post('forgot', { email: OLD.email });
    expect(await me(await post('in', OLD))).toMatchObject({ id: OLD_ID });
  });

  it('after 10 January 2027 in India old passwords are refused and deleted; "forgot" still opens the account', async () => {
    expect(new Date(OLD_LOGINS_END).toISOString()).toBe('2027-01-10T18:30:00.000Z');
    await purgeOldLogins(sql, OLD_LOGINS_END - 1);
    expect(await oldLogins()).toEqual([OLD.email]);
    vi.spyOn(Date, 'now').mockReturnValue(OLD_LOGINS_END);
    expect((await post('in', OLD)).status).toBe(401);
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => neon(url, init)));
    await purgeOldLogins(sql, OLD_LOGINS_END);
    expect(await oldLogins()).toEqual([]);
    await post('forgot', { email: OLD.email });
    expect(await me(await post('reset', { email: OLD.email, code: CODE, password: 'brand-new-1' }))).toMatchObject({ id: OLD_ID });
  });
});

describe('new accounts', () => {
  const NEW = { email: 'new-player@example.com', password: 'long-enough' };
  it('sign up, confirm with the code, and get a player profile; the cookie stays ours', async () => {
    const up = await post('up', NEW);
    expect([up.status, await up.json()]).toEqual([403, { error: 'Confirm your email address first.', code: 'confirm' }]);
    const res = await post('confirm', { ...NEW, code: CODE });
    const cookie = res.headers.get('Set-Cookie')!;
    expect(cookie).toMatch(/HttpOnly; Secure; Path=\/signin\/api; SameSite=Lax$/);
    expect(cookie).not.toMatch(/Partitioned|SameSite=None/);
    expect(await me(res)).toMatchObject({ email: NEW.email, role: 'player' });
    const kept = { Cookie: `other=1; ${cookie.split(';')[0]}` };
    expect(await me(await post('refresh', {}, kept))).toMatchObject({ email: NEW.email });
    expect((await post('refresh')).status).toBe(401);
    expect((await post('out', {}, kept)).headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('only our own pages may ask, with sensible fields, and not too often', async () => {
    expect((await post('in', NEW, { Origin: 'https://evil.test' })).status).toBe(403);
    expect((await visit('/signin/api/in')).status).toBe(403);
    for (const bad of [{}, { email: 'nope', password: 'x' }, { email: NEW.email, password: 5 }]) expect((await post('in', bad)).status).toBe(400);
    expect((await post('confirm', { ...NEW, code: '12' })).status).toBe(400);
    const tries = await Promise.all(Array.from({ length: 31 }, () => post('resend', { email: NEW.email }, { 'CF-Connecting-IP': '203.0.113.9' })));
    expect(tries.filter((r) => r.status === 429)).toHaveLength(1);
  });
});
