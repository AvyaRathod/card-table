import { createExecutionContext, env } from 'cloudflare:test';
import postgres from 'postgres';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { PER_DAY, cleanUpLogins } from '../src/login';
import { ADMIN_ID, BASE } from './helpers';

const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1, onnotice: () => {} });
const NEW = '+919812345678';
const ADMIN = '+919000000001'; // test/setup.ts
const CODE = '123456';

/** Twilio Verify, as its documentation says it answers. */
let waiting: Set<string>;
const twilio = vi.fn(async (url: string, init: RequestInit) => {
  expect(new Headers(init.headers).get('Authorization')).toBe(`Basic ${btoa('SKtest:secret')}`);
  const form = init.body as URLSearchParams;
  const to = form.get('To')!;
  if (url === `${env.TWILIO_VERIFY_URL}/Verifications`) return expect(form.get('Channel')).toBe('sms'), waiting.add(to), Response.json({ status: 'pending' }, { status: 201 });
  if (!waiting.has(to)) return Response.json({ code: 20404 }, { status: 404 });
  return form.get('Code') === CODE ? (waiting.delete(to), Response.json({ status: 'approved' })) : Response.json({ status: 'pending' });
});

const visit = (path: string, init: RequestInit = {}, on: object = env) => worker.fetch(new Request(`${BASE}${path}`, init), on as typeof env, createExecutionContext());
const post = (action: string, body: object = {}, headers: Record<string, string> = {}, on?: object) =>
  visit(`/signin/api/${action}`, { method: 'POST', body: JSON.stringify(body), headers: { Origin: new URL(BASE).origin, 'CF-Connecting-IP': crypto.randomUUID(), ...headers } }, on);
type In = { token: string; expires: number; user: string; isNew?: boolean };
const me = (token: string) => visit('/me', { headers: { Authorization: `Bearer ${token}` } });
const signIn = async (phone: string) => {
  expect((await post('code', { phone })).status).toBe(200);
  const res = await post('check', { phone, code: CODE });
  expect(res.status).toBe(200);
  return { ...((await res.json()) as In), cookie: res.headers.get('Set-Cookie')! };
};

beforeEach(async () => {
  waiting = new Set();
  twilio.mockClear();
  vi.stubGlobal('fetch', twilio);
  await sql`TRUNCATE codes_sent, sessions`;
  await sql`DELETE FROM profiles WHERE phone = ${NEW}`;
});
afterAll(async () => (vi.unstubAllGlobals(), await sql`DELETE FROM profiles WHERE phone = ${NEW}`, await sql.end()));

it('a new number gets a player account; the same number, however it is typed, gets the same one', async () => {
  const first = await signIn('098123 45678');
  expect(first.isNew).toBe(true);
  expect(await (await me(first.token)).json()).toMatchObject({ id: first.user, phone: NEW, role: 'player' });
  await sql`TRUNCATE codes_sent`;
  const again = await signIn('+91 98123-45678');
  expect([again.user, again.isNew]).toEqual([first.user, undefined]);
  expect(await (await me((await signIn(ADMIN)).token)).json()).toMatchObject({ id: ADMIN_ID, role: 'admin' });
});

it('a wrong, used or missing code signs nobody in', async () => {
  expect((await post('check', { phone: NEW, code: CODE })).status).toBe(400); // none was sent
  await post('code', { phone: NEW });
  expect((await post('check', { phone: NEW, code: '000000' })).status).toBe(400);
  expect((await post('check', { phone: ADMIN, code: CODE })).status).toBe(400); // right code, another number
  expect((await post('check', { phone: NEW, code: '12' })).status).toBe(400);
  expect(await sql`SELECT 1 FROM sessions`).toHaveLength(0);
  expect((await post('check', { phone: NEW, code: CODE })).status).toBe(200);
  expect((await post('check', { phone: NEW, code: CODE })).status).toBe(400);
});

it('the cookie gives new tokens, is no token itself, and signing out ends them all', async () => {
  const { token, cookie } = await signIn(NEW);
  expect(cookie).toMatch(/; Path=\/signin\/api; HttpOnly; Max-Age=15552000; Secure; SameSite=Lax$/);
  const kept = { Cookie: `other=1; ${cookie.split(';')[0]}` };
  expect((await me(cookie.split(/[=;]/)[1]!)).status).toBe(401);
  expect((await post('refresh', {}, { Cookie: `__Secure-banter=${token}` })).status).toBe(401);
  const next = (await (await post('refresh', {}, kept)).json()) as In;
  expect([(await me(token)).status, (await me(next.token)).status]).toEqual([200, 200]); // another tab may still use the old one
  expect((await post('out', {}, kept)).headers.get('Set-Cookie')).toContain('Max-Age=0');
  expect([(await me(token)).status, (await me(next.token)).status, (await post('refresh', {}, kept)).status]).toEqual([401, 401, 401]);
  expect(await sql`SELECT 1 FROM sessions`).toHaveLength(0);
});

it('with addresses for cafes, one sign-in is for all of them, and signing out ends it on all', async () => {
  const cafes = { ...env, CAFE_DOMAIN: 'games.test' };
  await post('code', { phone: NEW });
  const set = (await post('check', { phone: NEW, code: CODE }, {}, cafes)).headers.getSetCookie();
  expect(set).toHaveLength(3);
  expect(set[0]).toMatch(/^__Secure-banter=; Path=\/signin\/api; HttpOnly; Max-Age=0/);
  expect(set[1]).toMatch(/^__Secure-banter=[\w-]{22}; Domain=games\.test; Path=\/signin\/api; HttpOnly; Max-Age=15552000; Secure/);
  expect(set[2]).toBe('banter-in=1; Domain=games.test; Path=/; Max-Age=15552000; Secure; SameSite=Lax');
  const out = (await post('out', {}, { Cookie: set[1]!.split(';')[0]! }, cafes)).headers.getSetCookie();
  expect(out.map((c) => [c.split(';')[0], c.includes('Max-Age=0')])).toEqual([['__Secure-banter=', true], ['__Secure-banter=', true], ['banter-in=', true]]);
  expect(await sql`SELECT 1 FROM sessions`).toHaveLength(0);
});

it('texts only Indian mobile numbers, for our own pages, when it is set up', async () => {
  for (const phone of ['+12025550123', '12345', '+911234567890', '', 5, undefined]) expect((await post('code', { phone })).status).toBe(400);
  expect((await post('code', { phone: NEW }, { Origin: 'https://evil.test' })).status).toBe(403);
  expect((await visit('/signin/api/code')).status).toBe(403);
  expect((await post('code', { phone: NEW }, {}, { ...env, TWILIO_API_SECRET: undefined })).status).toBe(503);
  expect(twilio).not.toHaveBeenCalled();
});

it('stops paying for codes: again too soon, too many for a number, a network or a day', async () => {
  const older = (phone: string, n: number, network = 'n') => sql`INSERT INTO codes_sent (phone, network, sent_at) SELECT ${phone}, ${network}, now() - interval '5 minutes' FROM generate_series(1, ${n}::int)`;
  expect((await post('code', { phone: NEW })).status).toBe(200);
  expect((await post('code', { phone: NEW })).status).toBe(429);
  await sql`TRUNCATE codes_sent`;
  await older(NEW, 5);
  expect((await post('code', { phone: NEW })).status).toBe(429);
  expect((await post('code', { phone: ADMIN })).status).toBe(200);
  await sql`TRUNCATE codes_sent`;
  const at = { 'CF-Connecting-IP': '203.0.113.9' };
  await post('code', { phone: NEW }, at);
  await sql`INSERT INTO codes_sent (phone, network) SELECT 'x', network FROM codes_sent, generate_series(1, 19)`;
  expect((await post('code', { phone: ADMIN }, at)).status).toBe(429);
  expect((await post('code', { phone: ADMIN })).status).toBe(200);
  await older('y', PER_DAY);
  expect((await post('code', { phone: '+919812345679' })).status).toBe(429);
  expect(twilio).toHaveBeenCalledTimes(4);
});

it('says why when Twilio refuses, and the daily clean-up forgets old numbers and sessions', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const [status, code, ours] of [[400, 60205, 400], [429, 60203, 429], [401, 20003, 502]]) {
    twilio.mockResolvedValueOnce(Response.json({ code }, { status }));
    await sql`TRUNCATE codes_sent`;
    expect((await post('code', { phone: NEW })).status).toBe(ours);
  }
  await signIn(ADMIN);
  await sql`UPDATE codes_sent SET sent_at = now() - interval '2 days'`;
  await sql`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE parent IS NOT NULL`;
  await cleanUpLogins(sql);
  expect([(await sql`SELECT 1 FROM codes_sent`).length, (await sql`SELECT 1 FROM sessions`).length]).toEqual([0, 1]);
});
