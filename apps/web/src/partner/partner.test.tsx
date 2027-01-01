import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AGREEMENT, PLAIN_QR, QrStyle, RESERVED_SLUGS, type CafeSettings } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SignInPage from '../app/(app)/signin/page';
import { Cafes, slugOf } from '../admin/Cafes';
import { Invite } from './Invite';
import { Partner } from './Partner';
import { nextNumber } from './Tables';
import { LOOKS } from './looks';

const A = '00000000-0000-4000-8000-0000000ca00a';
const B = '00000000-0000-4000-8000-0000000ca00b';
const settings = (more: Partial<CafeSettings> = {}): CafeSettings => ({
  id: A, slug: 'hop-house', status: 'active', role: 'admin', name: 'Hop House', timezone: 'Asia/Kolkata', currency: 'INR', welcome: '', website: '', contact: '', theme: null, logoId: null, loyaltyOn: false, loyaltySpend: 1000, loyaltyOpen: false, showBillAmount: true, place: null, radiusM: 150, wifi: null, wifiOnCard: false, qrStyle: null, ...more,
});
const table = (n: number) => ({ id: `t${n}`, label: `Table ${n}`, seats: null, position: n, token: `token-${n}` });

type Call = { method: string; path: string; body: any };
type Answer = (c: Call) => unknown;
class Refused { constructor(public status: number, public error: string) {} }
let calls: Call[] = [];
/** A fake server: `on['PATCH /partner/api/…']` answers a call; anything else has a quiet default. */
function server(on: Record<string, unknown | Answer> = {}, cafe = settings(), me: object = { id: 'u', phone: 'owner@example.com', name: 'Olive', role: 'player', cafes: [{ id: A, name: 'Hop House', role: 'admin' }] }) {
  calls = [];
  const base = `/partner/api/${A}`;
  const defaults: Record<string, unknown> = {
    'GET /me': me, [`GET ${base}`]: cafe, [`GET ${base}/tables`]: { tables: [] }, [`GET ${base}/networks`]: { networks: [], here: false }, [`GET ${base}/people`]: { members: [], invites: [] }, [`GET ${base}/games`]: { hidden: [], featured: [] }, 'GET /games': { off: [] },
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const c: Call = { method: init?.method ?? 'GET', path: u.pathname + u.search, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body };
    calls.push(c);
    const key = `${c.method} ${c.path}`;
    const a = key in on ? on[key] : defaults[key];
    const r = typeof a === 'function' ? (a as Answer)(c) : a;
    if (r instanceof Refused) return new Response(JSON.stringify({ error: r.error }), { status: r.status });
    return r === undefined ? new Response('{"error":"not found"}', { status: 404 }) : new Response(JSON.stringify(r));
  }));
}
const sent = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path).map((c) => c.body);
const signedIn = () => localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600 }));
const click = async (name: string | RegExp, role = 'button') => {
  const el = await screen.findByRole(role, { name });
  await act(async () => void fireEvent.click(el));
};
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const openTab = async (name: string) => {
  render(<Partner />);
  fireEvent.click(await screen.findByRole('tab', { name }));
};
const alertText = async () => (await screen.findByRole('alert')).textContent;

const replace = vi.fn();
const confirm = vi.fn(() => true);
const at = (hash = '') => vi.stubGlobal('location', { ...window.location, origin: 'https://cards.test', host: 'cards.test', pathname: '/partner', hash, replace });
beforeEach(() => (signedIn(), at(), vi.stubGlobal('confirm', confirm)));
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear(), replace.mockReset(), confirm.mockReset().mockReturnValue(true)));

const P = `/partner/api/${A}`;

describe('who gets in', () => {
  it('signed out: to the sign-in, and back to the same cafe', () => {
    localStorage.clear();
    at(`#${A}`);
    server();
    render(<Partner />);
    expect(replace).toHaveBeenCalledWith(`/signin?next=${encodeURIComponent(`/partner#${A}`)}`);
  });
  it('a player on no team is told how to get in; staff are sent to the live tables', async () => {
    server({}, settings(), { id: 'u', phone: 'p@example.com', role: 'player' });
    render(<Partner />);
    expect(await screen.findByText(/isn’t on any cafe’s team/)).toBeTruthy();
    cleanup();
    server({}, settings({ role: 'staff' }), { id: 'u', phone: 's@example.com', role: 'player', cafes: [{ id: A, name: 'Hop House', role: 'staff' }] });
    render(<Partner />);
    expect((await screen.findByRole('link', { name: 'Live tables' })).getAttribute('href')).toBe(`/staff?cafe=${A}`);
    expect(screen.queryByRole('tab')).toBeNull();
  });
  it('offline: says so, and Try again works', async () => {
    server();
    const ok = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('down'))));
    render(<Partner />);
    expect(await alertText()).toBe('Could not reach the server.');
    vi.stubGlobal('fetch', ok);
    await click('Try again');
    expect(await screen.findByRole('heading', { name: 'Hop House' })).toBeTruthy();
  });
  it('someone in two cafes switches between them; a super admin opens any cafe by its id', async () => {
    const two = { id: 'u', phone: 'o@example.com', role: 'player', cafes: [{ id: A, name: 'Hop House', role: 'admin' }, { id: B, name: 'Blue Door', role: 'admin' }] };
    const b = `/partner/api/${B}`;
    const blue = { [`GET ${b}`]: settings({ id: B, name: 'Blue Door' }), [`GET ${b}/tables`]: { tables: [] }, [`GET ${b}/networks`]: { networks: [], here: false }, [`GET ${b}/people`]: { members: [], invites: [] } };
    server(blue, settings(), two);
    render(<Partner />);
    // Both at once first; then one, and from there straight to the other.
    const list = await screen.findByRole('list', { name: 'Your cafes' });
    expect(within(list).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Hop House', 'Blue Door']);
    await click('Open Hop House');
    fireEvent.change(await screen.findByLabelText('Cafe'), { target: { value: B } });
    expect(await screen.findByRole('heading', { name: 'Blue Door' })).toBeTruthy();
    await click('See all your cafes');
    expect(await screen.findByRole('list', { name: 'Your cafes' })).toBeTruthy();
    cleanup();
    at(`#${B}`);
    server(blue, settings(), { id: 'x', phone: 'admin@example.com', role: 'admin', cafes: [] });
    render(<Partner />);
    expect(await screen.findByRole('heading', { name: 'Blue Door' })).toBeTruthy();
  });
});

describe('setup', () => {
  it('lists what is left, leads there, and goes away once done', async () => {
    server({ [`GET ${P}/tables`]: { tables: [table(1)] } });
    render(<Partner />);
    const step = async (t: string) => (await screen.findByText(t)).closest('li')!;
    expect(within(await step('Add your tables and print their QR cards')).getByRole('img', { name: 'Done' })).toBeTruthy();
    expect(within(await step('Say where your cafe is')).getByRole('img', { name: 'Not done yet' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hide this list' })).toBeNull();
    await click('Do this: Say where your cafe is');
    expect(screen.getByRole('tab', { name: 'Cafe details' }).getAttribute('aria-selected')).toBe('true');
    cleanup();
    server({ [`GET ${P}/tables`]: { tables: [table(1)] } }, settings({ place: { lat: 1, lng: 2 } }));
    render(<Partner />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hide this list' }));
    expect(screen.queryByRole('tab', { name: 'Setup' })).toBeNull();
  });
});

describe('look', () => {
  it('starts from a ready-made look; a hard-to-read colour stops Publish until its one-tap fix; nothing is sent before Publish', async () => {
    server({ [`PATCH ${P}`]: (c: Call) => settings(c.body) });
    await openTab('Look');
    await click('Daylight');
    type('Text', '#fafafa');
    expect(await alertText()).toMatch(/text is hard to read/);
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true);
    await click('Fix it for me');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sent('PATCH', P)).toEqual([]);
    await click('Publish');
    const { theme } = sent('PATCH', P)[0];
    expect(theme).toMatchObject({ page: LOOKS.find((l) => l.name === 'Daylight')!.theme.page, poweredBy: true });
    expect(theme.text).not.toBe('#fafafa');
    expect(screen.getByRole('status').textContent).toMatch(/^Published/);
    await click('Back to Banter’s look');
    expect(sent('PATCH', P)[1]).toEqual({ theme: null });
  });
  it('takes a typed colour code; asks before leaving unsaved changes', async () => {
    server({}, settings({ theme: LOOKS[0]!.theme }));
    await openTab('Look');
    type('Main button, colour code', 'FFAA00');
    expect((screen.getByLabelText('Main button') as HTMLInputElement).value).toBe('#ffaa00');
    confirm.mockReturnValue(false);
    await click('Games', 'tab');
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByRole('tab', { name: 'Look' }).getAttribute('aria-selected')).toBe('true');
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    confirm.mockReturnValue(true);
    await click('Games', 'tab');
    expect(screen.getByRole('tab', { name: 'Games' }).getAttribute('aria-selected')).toBe('true');
  });
});

it('games: hide, feature and order, then Save; the server’s refusal shows', async () => {
  let full = true;
  server({ 'GET /games': { off: ['bluff'] }, [`PUT ${P}/games`]: (c: Call) => (full ? new Refused(400, 'no such game') : c.body) });
  await openTab('Games');
  await click('Show Golf first');
  await click('Show Hearts first');
  await click('Move Hearts up');
  await click('Spades', 'switch');
  await waitFor(() => expect(screen.queryByRole('switch', { name: 'Bluff' })).toBeNull()); // off everywhere
  await click('Save');
  expect(await alertText()).toBe('no such game');
  full = false;
  await click('Save');
  expect(sent('PUT', `${P}/games`)[1]).toEqual({ hidden: ['spades'], featured: ['hearts', 'golf'] });
  // Hiding a featured game stops featuring it.
  await click('Hearts', 'switch');
  await click('Save');
  expect(sent('PUT', `${P}/games`)[2]).toEqual({ hidden: ['spades', 'hearts'], featured: ['golf'] });
});

it('question packs: through the cafe’s own address, never the super admin’s', async () => {
  server({ [`GET ${P}/packs`]: { packs: [] } });
  await openTab('Question packs');
  expect(await screen.findByText(/None for Fill the Blank yet/)).toBeTruthy();
  expect(calls.some((c) => c.path.startsWith('/admin/api'))).toBe(false);
});

describe('tables', () => {
  it('adds many at once, numbered on from the last', async () => {
    expect(nextNumber([{ label: 'Table 4' }, { label: 'Bar 9' }, { label: 'table 12' }])).toBe(13);
    server({ [`GET ${P}/tables`]: { tables: [table(1), table(2)] }, [`POST ${P}/tables`]: { tables: [1, 2, 3, 4, 5].map(table) } });
    await openTab('Tables');
    fireEvent.change(await screen.findByLabelText('Number of tables'), { target: { value: '3' } });
    await click('Add Table 3 to 5');
    expect(sent('POST', `${P}/tables`)).toEqual([{ labels: ['Table 3', 'Table 4', 'Table 5'] }]);
    expect(screen.getByRole('button', { name: 'Edit Table 5' })).toBeTruthy();
  });
  it('prints a card for each table, holding its own address, and the Wi-Fi only when asked for', async () => {
    const create = vi.spyOn((await import('qrcode')).default, 'create');
    const wifi = { name: 'Hop;House', password: 'hops-and-malt' };
    for (const wifiOnCard of [false, true]) {
      server({ [`GET ${P}/tables`]: { tables: [table(1), table(2)] } }, settings({ wifi, wifiOnCard }));
      await openTab('Tables');
      await screen.findByRole('button', { name: 'Edit Table 1' });
      create.mockClear(); // the preview of how codes look made one too
      await click('Print all QR cards');
      expect(await screen.findByRole('img', { name: 'QR code for Table 2' })).toBeTruthy();
      expect(screen.getByRole('dialog').className).toContain('ph-no-capture');
      expect(create.mock.calls.map((c) => c[0])).toEqual(['https://cards.test/t#token-1', 'https://cards.test/t#token-2', ...(wifiOnCard ? ['WIFI:T:WPA;S:Hop\\;House;P:hops-and-malt;;'] : [])]);
      cleanup();
    }
  });
  it('a new QR warns that the printed card stops working, then prints the new one', async () => {
    server({ [`GET ${P}/tables`]: { tables: [table(1)] }, [`POST ${P}/tables/t1/new-qr`]: { ...table(1), token: 'fresh' } });
    await openTab('Tables');
    await click('Edit Table 1');
    confirm.mockReturnValueOnce(false);
    await click('New QR code');
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/stops working straight away/));
    expect(sent('POST', `${P}/tables/t1/new-qr`)).toEqual([]);
    await click('New QR code');
    expect(await screen.findByRole('dialog', { name: 'Table cards to print' })).toBeTruthy();
  });
  it('how codes look: a colour too light to scan can’t be saved until its one-tap fix; saving sends the style, plain sends none', async () => {
    server({ [`GET ${P}/tables`]: { tables: [table(1)] }, [`PATCH ${P}`]: (c: Call) => settings(c.body) });
    await openTab('Tables');
    fireEvent.click(await screen.findByText('How your codes look'));
    const save = () => screen.getByRole('button', { name: 'Save how codes look' }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    const src = async () => ((await screen.findByRole('img', { name: 'Preview of a table’s QR code' })) as HTMLImageElement).src;
    const plain = await src();
    type('Colour', '#ffcc00');
    expect(await alertText()).toMatch(/too light/);
    expect(save().disabled).toBe(true);
    await click('Use this darker one');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(within(screen.getByRole('group', { name: 'Small squares' })).getByRole('radio', { name: 'Circles' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Three big corners' })).getByRole('radio', { name: 'Rounded' }));
    await waitFor(async () => expect(await src()).not.toBe(plain));
    expect((screen.getByLabelText(/^Your logo in the middle/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Add it under Cafe details first/)).toBeTruthy();
    // Opening and closing another form leaves these changes guarded.
    await click('Edit Table 1');
    await click('Cancel');
    confirm.mockReturnValueOnce(false);
    await click('Games', 'tab');
    expect(confirm).toHaveBeenCalledOnce();
    await click('Save how codes look');
    const { qrStyle } = sent('PATCH', P)[0];
    expect(QrStyle.parse(qrStyle)).toMatchObject({ dots: 'circle', corners: 'rounded', logo: false });
    expect(screen.getByRole('status').textContent).toMatch(/already printed keep working.*print one and scan it/);
    await click('Back to plain');
    await click('Save how codes look');
    expect(sent('PATCH', P)[1]).toEqual({ qrStyle: null });
  });
  it('a logo that can’t be loaded: the cards still get their codes, and both screens say the logo is left out', async () => {
    server({ [`GET ${P}/tables`]: { tables: [table(1)] } }, settings({ logoId: 'gone', qrStyle: { ...PLAIN_QR, logo: true } }));
    await openTab('Tables');
    expect(await alertText()).toMatch(/logo could not be loaded/);
    await click('Print all QR cards');
    const cards = await screen.findByRole('dialog', { name: 'Table cards to print' });
    expect(await within(cards).findByRole('img', { name: 'QR code for Table 1' })).toBeTruthy();
    expect(within(cards).getByRole('alert').textContent).toMatch(/left out/);
  });
  it('one table’s code as a file, named after the cafe and the table', async () => {
    const files: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { files.push(this.download); });
    const made = vi.fn((_: Blob) => 'blob:1');
    Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() });
    server({ [`GET ${P}/tables`]: { tables: [table(7)] } });
    await openTab('Tables');
    await click('Edit Table 7');
    await click('Download the QR code for Table 7 as SVG');
    await waitFor(() => expect(files).toEqual(['hop-house-table-7.svg']));
    expect(made.mock.calls[0]![0].type).toBe('image/svg+xml');
  });
});

describe('cafe details', () => {
  it('sends only what changed; the place comes from this phone or pasted coordinates', async () => {
    server({ [`PATCH ${P}`]: (c: Call) => settings(c.body) });
    vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition: (ok: PositionCallback) => ok({ coords: { latitude: 12.97161234, longitude: 77.5946, accuracy: 12 } } as GeolocationPosition) } });
    await openTab('Cafe details');
    await click('Use my location now');
    expect(screen.getByText('12.97161, 77.59460')).toBeTruthy();
    type(/paste coordinates/, 'the corner');
    await click('Use');
    expect(await alertText()).toMatch(/don’t look like coordinates/);
    type(/paste coordinates/, '13.5, 78.25');
    await click('Use');
    type(/^Welcome line/, 'Hello');
    await click('Save');
    expect(sent('PATCH', P)).toEqual([{ welcome: 'Hello', place: { lat: 13.5, lng: 78.25 } }]);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('signed out half way: what was typed stays, with a way to sign in', async () => {
    server({ [`PATCH ${P}`]: new Refused(401, 'sign in') });
    await openTab('Cafe details');
    type('Cafe name', 'New name');
    await click('Save');
    expect(await alertText()).toMatch(/signed out/);
    expect((screen.getByLabelText('Cafe name') as HTMLInputElement).value).toBe('New name');
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('Wi-Fi', () => {
  it('saves the guest network; an emptied name takes it away; the whole page stays out of recordings', async () => {
    server({ [`PATCH ${P}`]: (c: Call) => settings(c.body) });
    await openTab('Wi-Fi');
    expect(screen.getByText(/never the one your till or office uses/)).toBeTruthy();
    type('Guest Wi-Fi name', 'Hop Guest');
    type('Password', 'hops-and-malt');
    await click('Save');
    expect(sent('PATCH', P)).toEqual([{ wifi: { name: 'Hop Guest', password: 'hops-and-malt' } }]);
    expect(screen.getByRole('main').closest('.ph-no-capture')).toBeTruthy();
    type('Guest Wi-Fi name', '');
    await click('Save');
    expect(sent('PATCH', P)[1]).toEqual({ wifi: null });
  });
  it('“This phone is on our Wi-Fi” asks first, then saves; at five there is no button', async () => {
    const net = (n: number) => ({ id: `n${n}`, label: `Net ${n}`, addedAt: '2026-12-30T10:00:00.000Z' });
    server({ [`POST ${P}/networks`]: { networks: [net(1)], here: true } });
    await openTab('Wi-Fi');
    const button = await screen.findByRole('button', { name: 'This phone is on our Wi-Fi' });
    confirm.mockReturnValueOnce(false);
    fireEvent.click(button);
    expect(sent('POST', `${P}/networks`)).toEqual([]);
    await act(async () => fireEvent.click(button));
    expect(sent('POST', `${P}/networks`)).toEqual([{ label: 'Guest Wi-Fi' }]);
    expect(screen.getByText(/on a saved network now/)).toBeTruthy();
    cleanup();
    server({ [`GET ${P}/networks`]: { networks: [1, 2, 3, 4, 5].map(net), here: false } });
    await openTab('Wi-Fi');
    expect(await screen.findByText(/You’ve saved 5/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'This phone is on our Wi-Fi' })).toBeNull();
  });
});

it('people: an invite link to copy, removing someone, and the last admin refused in the server’s words', async () => {
  const members = [{ userId: 'u', account: 'owner@example.com', role: 'admin', you: true }, { userId: 's', account: 'sam@example.com', role: 'staff', you: false }];
  server({
    [`GET ${P}/people`]: { members, invites: [] },
    [`POST ${P}/invites`]: { token: 'abc123', expiresAt: '2027-01-06T10:00:00.000Z' },
    [`DELETE ${P}/people/s`]: { members: members.slice(0, 1), invites: [] },
    [`DELETE ${P}/people/u`]: new Refused(409, 'a cafe needs at least one admin'),
  });
  await openTab('People');
  await screen.findByText('sam@example.com');
  await click('Invite staff');
  expect(sent('POST', `${P}/invites`)).toEqual([{ role: 'staff' }]);
  expect((screen.getByLabelText(/^Invite link/) as HTMLInputElement).value).toBe('https://cards.test/invite#abc123');
  await click('Remove sam@example.com');
  expect(screen.queryByText('sam@example.com')).toBeNull();
  await click('Leave Hop House');
  expect(await alertText()).toBe('a cafe needs at least one admin');
});

describe('invite', () => {
  const look = (state: string, role = 'staff', agree = false) => ({ 'POST /cafes/api/invites/look': { cafe: 'Hop House', role, state, agree } });
  it('signed out: keeps the invite on the phone, takes it out of the address, and leads to an account', async () => {
    localStorage.removeItem('cardtable.session');
    at('#tok-1');
    const tidy = vi.spyOn(history, 'replaceState');
    server(look('open'));
    render(<Invite />);
    expect((await screen.findByRole('link', { name: 'Sign in' })).getAttribute('href')).toBe('/signin');
    expect(screen.getByText(/invited as staff/)).toBeTruthy();
    expect(localStorage.getItem('cardtable.invite')).toBe('tok-1');
    expect(tidy).toHaveBeenCalledWith(null, '', '/partner');
  });
  it('back from signing in, without the token in the address: joins, forgets the invite, goes to the right page', async () => {
    localStorage.setItem('cardtable.invite', 'tok-1');
    server({ ...look('open', 'admin'), 'POST /cafes/api/invites/accept': { id: A, name: 'Hop House', role: 'admin' } });
    render(<Invite />);
    await screen.findByText('Signed in as owner@example.com.');
    await click('Join Hop House');
    expect(sent('POST', '/cafes/api/invites/accept')).toEqual([{ token: 'tok-1' }]);
    expect(replace).toHaveBeenCalledWith(`/partner#${A}`);
    expect(localStorage.getItem('cardtable.invite')).toBeNull();
  });
  it('a cafe’s first admin reads and signs the agreement before anything else; it outlives signing in', async () => {
    localStorage.removeItem('cardtable.session');
    at('#tok-1');
    const on = { ...look('open', 'admin', true), 'POST /cafes/api/invites/accept': { id: A, name: 'Hop House', role: 'admin' } };
    server(on);
    render(<Invite />);
    const agree = (await screen.findByRole('button', { name: 'I agree' })) as HTMLButtonElement;
    expect(agree.disabled).toBe(true);
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await click('Save as PDF');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Agreement' })).getByRole('button', { name: 'Save as PDF' }));
    expect(print).toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Back' }));
    type(/^Your full name/, ' Asha Rao ');
    await click('I agree');
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy();
    cleanup();
    signedIn();
    at('');
    server(on);
    render(<Invite />);
    await click('Join Hop House');
    expect(sent('POST', '/cafes/api/invites/accept')).toEqual([{ token: 'tok-1', agree: { version: AGREEMENT.version, name: 'Asha Rao' } }]);
    expect(localStorage.getItem('cardtable.agreed')).toBeNull();
  });
  it('/signin opened with nothing else: the waiting invite still comes next, before any other page', async () => {
    localStorage.setItem('cardtable.invite', 'tok-1');
    server();
    render(<SignInPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/invite'));
    cleanup();
    replace.mockReset();
    localStorage.removeItem('cardtable.invite');
    render(<SignInPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/partner'));
  });
  it('used, expired or unknown: says so and stops waiting; no signal keeps it', async () => {
    for (const [answer, text] of [[look('used'), /already been used/], [look('expired'), /has run out/], [{}, /doesn’t work/]] as const) {
      localStorage.setItem('cardtable.invite', 'tok-1');
      server(answer);
      render(<Invite />);
      expect(await alertText()).toMatch(text);
      expect(localStorage.getItem('cardtable.invite')).toBeNull();
      cleanup();
    }
    localStorage.setItem('cardtable.invite', 'tok-1');
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('down'))));
    render(<Invite />);
    expect(await alertText()).toBe('Could not reach the server.');
    expect(localStorage.getItem('cardtable.invite')).toBe('tok-1');
  });
});

it('a cafe has a Loyalty page only while loyalty is switched on for everyone', async () => {
  for (const loyaltyOpen of [false, true]) {
    server({}, settings({ loyaltyOpen }));
    render(<Partner />);
    await screen.findByRole('tab', { name: 'Offers' });
    expect(!!screen.queryByRole('tab', { name: 'Loyalty' })).toBe(loyaltyOpen);
    cleanup();
  }
});

it('super admin’s cafes: add one with an address made from its name, invite its owner, pause it', async () => {
  expect([slugOf('Café Ünïque & Co'), slugOf('Joe’s  Bar!'), slugOf('-- ')]).toEqual(['cafeuniqueco', 'joesbar', '']);
  const row = { id: A, slug: 'joesbar', name: 'Joe’s Bar', status: 'active', tables: 0, admins: 0, createdAt: '' };
  server({
    'GET /admin/api/cafes': { cafes: [] },
    'GET /admin/api/loyalty': { on: false },
    'PUT /admin/api/loyalty': (c: Call) => c.body,
    'POST /admin/api/cafes': (c: Call) => (c.body.slug === 'joesbar' ? new Refused(409, 'that address is taken') : { ...row, slug: c.body.slug }),
    [`POST ${P}/invites`]: { token: 'abc123', expiresAt: '2027-01-06T10:00:00.000Z' },
    [`PATCH /admin/api/cafes/${A}`]: (c: Call) => ({ ...row, status: c.body.status }),
  });
  render(<Cafes />);
  await screen.findByText(/No cafes yet/);
  const loyalty = screen.getByRole<HTMLInputElement>('checkbox', { name: /^Loyalty programme/ });
  await waitFor(() => expect([loyalty.checked, loyalty.disabled]).toEqual([false, false]));
  fireEvent.click(loyalty);
  await waitFor(() => expect(loyalty.checked).toBe(true));
  expect(sent('PUT', '/admin/api/loyalty')).toEqual([{ on: true }]);
  type('Name', 'Joe’s Bar');
  fireEvent.change(screen.getByLabelText('Time zone'), { target: { value: 'Europe/Berlin' } });
  fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'EUR' } });
  await click('Add cafe');
  expect(await alertText()).toBe('that address is taken');
  type(/^Its address/, 'joes-berlin');
  await click('Add cafe');
  expect(sent('POST', '/admin/api/cafes')[1]).toEqual({ name: 'Joe’s Bar', slug: 'joes-berlin', timezone: 'Europe/Berlin', currency: 'EUR' });
  await click('Invite link for Joe’s Bar');
  expect(sent('POST', `${P}/invites`)).toEqual([{ role: 'admin' }]);
  expect((screen.getByLabelText(/^Invite link: cafe admin/) as HTMLInputElement).value).toContain('/invite#abc123');
  expect(screen.getByRole('link', { name: 'Open Joe’s Bar' }).getAttribute('href')).toBe(`/partner#${A}`);
  await click('Pause Joe’s Bar');
  expect(sent('PATCH', `/admin/api/cafes/${A}`)).toEqual([{ status: 'paused' }]);
  expect(screen.getByRole('button', { name: 'Turn on Joe’s Bar' })).toBeTruthy();
});

it('no cafe can take the address of one of our own pages', () => {
  const app = join(process.cwd(), 'src/app');
  const pages = ['(app)', '(site)'].flatMap((g) => readdirSync(join(app, g), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.length > 2).map((d) => d.name));
  expect(pages).toContain('staff');
  expect(pages.filter((p) => !RESERVED_SLUGS.includes(p))).toEqual([]);
});
