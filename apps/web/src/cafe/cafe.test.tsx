import 'fake-indexeddb/auto';
import type { CafePublic, ClientMsg, GuestMsg, ServerMsg, TableLook, TableSeat, Transport } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Home } from '../home/Home';
import { getContent, refreshContent } from '../lobby/content';
import { db, getSeat, saveSeat } from '../lobby/db';
import { randomGame } from '../lobby/random';
import { Room } from '../lobby/Room';
import { getProfile, setName, setPref } from '../profile';
import Play from '../app/(app)/play/page';
import { CafePage } from './CafePage';
import { CafeShell } from './CafeShell';
import { getCafe, rememberCafe } from './look';
import { scanId } from './scan';
import { type Seat, VISIT_MS, leaveTable, nav, sendTable, tableSeat, writeSeat } from './seat';
import { TableBar, stayText } from './TableBar';
import { TableScan } from './TableScan';

const setTheme = vi.hoisted(() => vi.fn());
vi.mock('../theme/theme', async (actual) => ({ ...(await actual<typeof import('../theme/theme')>()), setTheme }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {} }), usePathname: () => location.pathname }));

const UUID = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const TOKEN = 'abcdefghijklmnopqrstuv';
const PHONE = 'phonephonephonephone12';
const cafe: CafePublic = { id: 'c1', slug: 'hop-house', name: 'Hop House', logo: null, theme: null, welcome: 'Good to see you', games: { hidden: ['hearts'], featured: ['trivia', 'bluff'] } };
const other: CafePublic = { ...cafe, id: 'c2', slug: 'other', name: 'Other Cafe', games: { hidden: [], featured: [] } };
const wifi = { name: 'HopHouse-Guest', password: 'letmein99' };
const looks = (l: Partial<TableLook> = {}): TableLook => ({ cafe, table: { id: 't7', label: 'Table 7' }, state: 'free', wifi: null, onWifi: false, canLocate: true, ...l });
const seated: TableSeat = { cafeId: 'c1', tableId: 't7', label: 'Table 7', phone: PHONE, code: '4821', room: { code: 'XYZ234', seatToken: 'seat-tok', host: true } };
const seat = (s: Partial<Seat> = {}): Seat => ({ cafeId: 'c1', tableId: 't7', label: 'Table 7', phone: PHONE, code: '4821', room: 'XYZ234', host: false, cafe, at: Date.now(), ...s });
const live = (m: Partial<Extract<GuestMsg, { type: 'table' }>> = {}): GuestMsg => ({ type: 'table', label: 'Table 7', since: new Date(Date.now() - 65 * 60_000).toISOString(), code: '9034', phones: 3, roomCode: 'XYZ234', rooms: [{ code: 'XYZ234', host: 'Asha', people: ['Asha'], game: null }], night: { games: [], scores: [], ended: false }, me: 'p1', wifi, bill: null, offers: [], loyalty: null, ...m });

type Answer = unknown | ((body: Record<string, unknown>) => unknown);
/** The server's answers by the end of the path; a Response is sent as it is, 'offline' fails. Anything else is a 404. */
let answers: Record<string, Answer>;
let calls: { url: string; body: Record<string, unknown> }[];
const bodies = (path: string) => calls.filter((c) => c.url.endsWith(path)).map((c) => c.body);
const refuse = (status: number, body: object = {}) => Response.json({ error: 'no', ...body }, { status });

class Socket {
  static all: Socket[] = [];
  readyState = 0;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: object) => void) | null = null;
  constructor(public url: string) {
    Socket.all.push(this);
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    act(() => this.onopen?.());
  }
  say(m: GuestMsg) {
    act(() => this.onmessage?.({ data: JSON.stringify(m) }));
  }
  lose() {
    this.readyState = 3;
    act(() => this.onclose?.({}));
  }
}
const socket = () => Socket.all.at(-1)!;

let go: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('cardtable.consent', '{"experience":true}');
  setPref('askedName', true);
  await db.seats.clear();
  history.replaceState(null, '', '/');
  answers = {};
  calls = [];
  Socket.all = [];
  setTheme.mockClear();
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : {};
    calls.push({ url, body });
    const key = Object.keys(answers).find((k) => url.endsWith(k));
    const a = key === undefined ? refuse(404) : answers[key];
    const r = typeof a === 'function' ? a(body) : a;
    if (r === 'offline') throw new TypeError('failed');
    return r instanceof Response ? r.clone() : Response.json(r);
  });
  go = vi.spyOn(nav, 'go').mockImplementation(() => {});
});
afterEach(() => (cleanup(), vi.useRealTimers(), vi.unstubAllGlobals(), vi.restoreAllMocks()));

const scan = (hash = `#${TOKEN}`) => {
  history.replaceState(null, '', `/t${hash}`);
  return render(<TableScan />);
};
const place = (where: object | number) =>
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: vi.fn((ok: (p: object) => void, no: (e: object) => void) => (typeof where === 'number' ? no({ code: where }) : ok({ coords: where }))) } }));
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tap = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));

describe('scanning a table', () => {
  it('takes the token out of the address, and a reload still knows it', async () => {
    answers['/look'] = looks();
    const { unmount } = scan();
    expect(location.href).not.toContain(TOKEN);
    await screen.findByText('Table 7 at Hop House');
    expect(bodies('/look')).toEqual([{ token: TOKEN, scan: UUID }]);
    expect(JSON.stringify(localStorage)).not.toContain(TOKEN);
    unmount();
    render(<TableScan />);
    await screen.findByText('Table 7 at Hop House');
    expect(bodies('/look')[1]).toEqual({ token: TOKEN }); // a reload is no scan
    expect(screen.getByRole('link', { name: /Just play/ }).getAttribute('href')).toBe('/');
    expect(getCafe()?.name).toBe('Hop House'); // "Just play" keeps the look
  });

  it('on the cafe’s Wi-Fi: opens at once, keeps the seat and goes to the room', async () => {
    answers = { '/look': looks({ onWifi: true, wifi }), '/open': seated };
    scan();
    await screen.findByText(/on the cafe’s Wi-Fi ✓/);
    type('Your name', 'Asha');
    tap('Open this table');
    await waitFor(() => expect(go).toHaveBeenCalledWith('/room#XYZ234', true));
    expect(bodies('/open')[0]).toMatchObject({ token: TOKEN, name: 'Asha', proof: { by: 'wifi' } });
    expect(bodies('/open')[0]!.device).not.toBe(getProfile().id);
    expect(bodies('/open')[0]!.scan).toBe(bodies('/look')[0]!.scan);
    expect(await getSeat('XYZ234')).toEqual({ code: 'XYZ234', name: 'Asha', token: 'seat-tok' });
    expect(tableSeat()).toMatchObject({ phone: PHONE, room: 'XYZ234', code: '4821' });
    expect(getProfile().name).toBe('Asha');
  });

  it('asks for the location only after the button that says why', async () => {
    place({ latitude: 1, longitude: 2, accuracy: 30 });
    answers = { '/look': looks(), '/open': seated };
    setName('Asha');
    scan();
    const button = await screen.findByRole('button', { name: 'Check you’re at Hop House' });
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(go).toHaveBeenCalled());
    expect(bodies('/open')[0]!.proof).toEqual({ by: 'location', lat: 1, lng: 2, accuracy: 30 });
  });

  it.each([
    ['refused', 1],
    ['not found', 2],
  ])('location %s: a code from staff gets them in', async (_, error) => {
    place(error);
    answers = { '/look': looks(), '/open': seated };
    setName('Asha');
    scan();
    fireEvent.click(await screen.findByRole('button', { name: /Check you’re at/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('a member of staff for a code');
    expect(bodies('/open')).toEqual([]);
    type(/Code from staff/, '123 456');
    tap('Open this table');
    await waitFor(() => expect(go).toHaveBeenCalled());
    expect(bodies('/open')[0]!.proof).toEqual({ by: 'code', code: '123456' });
  });

  it('too far away: says so and offers the staff code; a wrong one says ask again', async () => {
    place({ latitude: 1, longitude: 2, accuracy: 30 });
    answers = { '/look': looks(), '/open': () => refuse(403, { need: 'presence' }) };
    setName('Asha');
    scan();
    fireEvent.click(await screen.findByRole('button', { name: /Check you’re at/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t tell that you’re at Hop House');
    type(/Code from staff/, '111111');
    tap('Open this table');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Ask staff for a new one'));
    expect(go).not.toHaveBeenCalled();
  });

  it('shows the Wi-Fi, and "check again" finds the phone on it', async () => {
    answers['/look'] = looks({ wifi });
    scan();
    const box = await screen.findByRole('region', { name: 'Free Wi-Fi' });
    expect(box.className).toContain('ph-no-capture');
    expect(box.textContent).toContain('letmein99');
    tap('Joined? Check again');
    await screen.findByText(/isn’t on HopHouse-Guest yet. You can also go on without it/);
    answers['/look'] = looks({ wifi, onWifi: true });
    tap('Joined? Check again');
    await screen.findByRole('button', { name: 'Open this table' });
  });

  it('coming back from the phone’s settings looks again by itself', async () => {
    answers['/look'] = looks({ wifi });
    scan();
    await screen.findByRole('region', { name: 'Free Wi-Fi' });
    answers['/look'] = looks({ wifi, onWifi: true });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await screen.findByText(/on the cafe’s Wi-Fi ✓/);
    expect(bodies('/look').map((b) => 'scan' in b)).toEqual([true, false]);
  });

  it('a table in use: the 4-digit code joins; a wrong one can be tried again', async () => {
    answers = { '/look': looks({ state: 'open' }), '/join': (b: { code: string }) => (b.code === '4821' ? { ...seated, room: { ...seated.room, host: false } } : refuse(403)) };
    setName('Ravi');
    scan();
    const code = (await screen.findByLabelText(/Table code/)) as HTMLInputElement;
    expect(code.closest('.ph-no-capture')).toBeTruthy();
    type(/Table code/, '1111');
    tap('Join this table');
    expect((await screen.findByRole('alert')).textContent).toContain('That code isn’t right');
    expect(code.value).toBe('');
    type(/Table code/, '4821');
    tap('Join this table');
    await waitFor(() => expect(go).toHaveBeenCalledWith('/room#XYZ234', true));
    expect(bodies('/join').at(-1)).toMatchObject({ token: TOKEN, name: 'Ravi', code: '4821', scan: bodies('/look')[0]!.scan });
  });

  it('too many tries: waits as long as the server says', async () => {
    answers = { '/look': looks({ state: 'open' }), '/join': () => refuse(429, { waitSeconds: 272 }) };
    setName('Ravi');
    scan();
    await screen.findByLabelText(/Table code/);
    type(/Table code/, '1111');
    tap('Join this table');
    await screen.findByText('Too many tries.');
    expect(screen.getByText('4:32')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Join this table' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a locked table takes only a code from staff', async () => {
    answers = { '/look': looks({ state: 'locked', onWifi: true }), '/open': seated };
    setName('Asha');
    scan();
    await screen.findByText(/Staff have just reset this table/);
    expect(screen.queryByRole('button', { name: /without a code|location/ })).toBeNull();
    type(/Code from staff/, '654321');
    tap('Open this table');
    await waitFor(() => expect(bodies('/open')[0]!.proof).toEqual({ by: 'code', code: '654321' }));
  });

  it('someone else opened it first: asks for their code', async () => {
    answers = { '/look': looks({ onWifi: true }), '/open': () => refuse(409) };
    setName('Asha');
    scan();
    await screen.findByRole('button', { name: 'Open this table' });
    answers['/look'] = looks({ onWifi: true, state: 'open' });
    tap('Open this table');
    await screen.findByText('Someone at your table has just opened it.');
    expect(screen.getByLabelText(/Table code/)).toBeTruthy();
  });

  it.each([
    ['an unknown QR or a paused cafe', () => refuse(404), /isn’t active right now/],
    ['a server error', () => refuse(500), /couldn’t open this table/],
    ['no network', 'offline', /seem to be offline/],
  ])('%s: says so, and never a dead end', async (_, answer, title) => {
    answers['/look'] = answer;
    scan();
    await screen.findByRole('heading', { name: title });
    expect(screen.getByRole('link', { name: /Just play/ })).toBeTruthy();
  });

  it('back online, it tries again by itself', async () => {
    answers['/look'] = 'offline';
    scan();
    await screen.findByRole('heading', { name: /offline/ });
    answers['/look'] = looks();
    act(() => void window.dispatchEvent(new Event('online')));
    await screen.findByText('Table 7 at Hop House');
    // The scan that didn't get through is sent again under its number; once it has, it isn't.
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(bodies('/look')).toHaveLength(3));
    const [first, second, third] = bodies('/look');
    expect(first!.scan).toEqual(UUID);
    expect(second!.scan).toBe(first!.scan);
    expect(third).toEqual({ token: TOKEN });
  });

  it('no QR in the link: says what to scan', async () => {
    scan('#rubbish');
    await screen.findByRole('heading', { name: 'Scan the QR on your table' });
    expect(calls).toEqual([]);
  });

  it('already at this table: straight back into the room', async () => {
    writeSeat(seat());
    answers = { '/look': looks({ state: 'yours' }), '/tables/api/room': { room: { code: 'NEWRMS', seatToken: 'tok2', host: false } } };
    scan();
    await waitFor(() => expect(go).toHaveBeenCalledWith('/room#NEWRMS', true));
    expect(bodies('/look')).toEqual([{ token: TOKEN, phone: PHONE, scan: UUID }]);
    expect((await getSeat('NEWRMS'))?.token).toBe('tok2');
    expect(tableSeat()?.room).toBe('NEWRMS');
  });

  it('taken out of the game by the host: says so, and the table code lets them sit down again', async () => {
    writeSeat(seat());
    answers = { '/look': looks({ state: 'yours' }), '/tables/api/room': () => refuse(410), '/leave': { ok: true } };
    scan();
    await screen.findByRole('heading', { name: 'The host took you out of the game' });
    answers['/look'] = looks({ state: 'open' });
    tap('Sit down again');
    await screen.findByLabelText(/Table code/);
    expect(tableSeat()).toBeNull();
  });

  it('already at another table: leave it first', async () => {
    writeSeat(seat({ tableId: 't1', label: 'Table 1', cafeId: 'c2', cafe: other }));
    answers = { '/look': looks(), '/leave': { ok: true } };
    scan();
    await screen.findByRole('heading', { name: 'You’re still at Table 1' });
    expect(getCafe()?.name).toBe('Other Cafe');
    tap('Leave Table 1 and sit here');
    await screen.findByText('Table 7 at Hop House');
    expect(bodies('/leave')).toEqual([{ cafeId: 'c2', phone: PHONE }]);
    expect(tableSeat()).toBeNull();
    expect(getCafe()?.name).toBe('Hop House');
  });

  it('that stay is over: the old seat goes, and the table can be opened again', async () => {
    writeSeat(seat());
    answers['/look'] = looks();
    scan();
    await screen.findByRole('button', { name: /Check you’re at/ });
    expect(tableSeat()).toBeNull();
  });
});

describe('the live link of a table', () => {
  const shell = () => render(<CafeShell>page</CafeShell>);

  it('a visitor without a table asks nothing and opens no socket', async () => {
    shell();
    render(<Home />);
    await waitFor(() => expect(calls.length).toBe(2));
    expect(calls.map((c) => new URL(c.url).pathname + new URL(c.url).search).sort()).toEqual(['/content', '/games']);
    expect(Socket.all).toEqual([]);
    expect(setTheme).toHaveBeenCalledWith(null, null);
    expect(screen.getByText('Banter')).toBeTruthy();
    expect(screen.queryByText(/Powered by/)).toBeNull();
  });

  it('one socket for the whole page; the bar opens the sheet with code, stay, phones and Wi-Fi', async () => {
    writeSeat(seat());
    shell();
    render(<Home />);
    expect(Socket.all).toHaveLength(1);
    expect(socket().url).toMatch(/^ws:.*\/tables\/api\/ws\?cafe=c1$/);
    socket().open();
    expect(socket().sent).toEqual([{ type: 'hello', phone: PHONE }]);
    expect(screen.getByRole('button', { name: /Table 7 · code 4821/ })).toBeTruthy();
    socket().say(live());
    fireEvent.click(screen.getByRole('button', { name: /Table 7 · code 9034/ }));
    const sheet = screen.getByRole('dialog', { name: 'Table 7' });
    expect(sheet.className).toContain('ph-no-capture');
    expect(sheet.textContent).toContain('9034');
    expect(sheet.textContent).toContain('Here for 1 h 5 min · 3 phones at this table');
    expect(sheet.textContent).toContain('letmein99');
    vi.stubGlobal('confirm', () => true);
    answers['/leave'] = { ok: true };
    fireEvent.click(within(sheet).getByRole('button', { name: 'Leave table' }));
    await waitFor(() => expect(go).toHaveBeenCalledWith('/'));
    expect([tableSeat(), getCafe()]).toEqual([null, null]);
    expect(socket().readyState).toBe(3);
  });

  it('comes back after a lost connection, sleep and a change of network, and says again which game is on', () => {
    vi.useFakeTimers();
    writeSeat(seat());
    shell();
    sendTable({ type: 'solo', game: 'bluff' });
    socket().open();
    expect(socket().sent.at(-1)).toEqual({ type: 'solo', game: 'bluff' });
    socket().lose();
    act(() => void vi.advanceTimersByTime(20_000));
    expect(Socket.all).toHaveLength(2);
    // Off one network and on another: the old socket still looks open.
    socket().open();
    const old = socket();
    act(() => void window.dispatchEvent(new Event('online')));
    expect([Socket.all.length, old.readyState]).toEqual([3, 3]);
    // Asleep for a minute.
    socket().open();
    const see = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    vi.advanceTimersByTime(60_000);
    see.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(Socket.all).toHaveLength(4);
    socket().open();
    sendTable({ type: 'solo', game: null });
    expect(socket().sent).toEqual([{ type: 'hello', phone: PHONE }, { type: 'solo', game: 'bluff' }, { type: 'solo', game: null }]);
  });

  it('going to another page hangs up; the Back button connects again', () => {
    writeSeat(seat());
    shell();
    const old = socket();
    old.open();
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect([Socket.all.length, old.readyState]).toEqual([1, 3]);
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
    expect(Socket.all).toHaveLength(2);
  });

  it.each([
    ['paid', 'Thank you!'],
    ['restarted', 'Staff restarted this table'],
    ['removed', 'You are no longer at this table'],
  ] as const)('%s: a short note, and the phone is released', (why, title) => {
    writeSeat(seat());
    shell();
    socket().open();
    socket().say(live());
    socket().say({ type: 'over', why });
    expect(screen.getByRole('status').textContent).toContain(title);
    expect(tableSeat()).toBeNull();
    expect(socket().readyState).toBe(3);
    tap('OK');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('leaving a table that has already ended works; without a network it says no', async () => {
    writeSeat(seat());
    answers['/leave'] = 'offline';
    await expect(leaveTable()).rejects.toMatchObject({ status: 0 });
    expect(tableSeat()).not.toBeNull();
    answers['/leave'] = () => refuse(403);
    await leaveTable();
    expect(tableSeat()).toBeNull();
  });
});

describe('whose look and games', () => {
  it('the table first, else a cafe page of the last 12 hours, else nobody', () => {
    rememberCafe(cafe);
    writeSeat(seat({ cafeId: 'c2', cafe: other }));
    expect(getCafe()?.id).toBe('c2');
    const soon = Date.now() + VISIT_MS - 1000;
    vi.spyOn(Date, 'now').mockReturnValue(soon);
    expect(getCafe()?.id).toBe('c2');
    vi.spyOn(Date, 'now').mockReturnValue(soon + 2000);
    expect([tableSeat(), getCafe()]).toEqual([null, null]);
  });

  it('the shell wears the newest look, and lets go of a cafe that is gone', async () => {
    const theme = { v: 1, page: '#ffffff' } as unknown as CafePublic['theme'];
    rememberCafe(cafe);
    answers['/by-id/c1'] = { ...cafe, theme, logo: 'img1' };
    const first = render(<CafeShell>page</CafeShell>);
    await waitFor(() => expect(setTheme).toHaveBeenLastCalledWith(theme, expect.stringMatching(/\/cafes\/api\/images\/img1$/)));
    first.unmount();
    delete answers['/by-id/c1'];
    render(<CafeShell>page</CafeShell>);
    await waitFor(() => expect(setTheme).toHaveBeenLastCalledWith(null, null));
  });

  it('the home list hides and features the cafe’s games; "Random game" never picks a hidden one', async () => {
    rememberCafe(cafe);
    render(<Home />);
    await screen.findByText('Picked by Hop House');
    expect(screen.queryByRole('button', { name: /^Hearts/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Hearts' })).toBeNull();
    const names = [...document.querySelectorAll('.bt-grid .bt-tile strong')].map((x) => x.textContent);
    expect(names.slice(0, 2)).toEqual(['Team Trivia', 'Bluff']);
    expect(screen.getByText('Good to see you')).toBeTruthy();
    expect(screen.getByText('Powered by Banter')).toBeTruthy();
    for (let r = 0; r < 1; r += 0.02) expect(randomGame(4, [], undefined, () => r)?.game).not.toBe('hearts');
    fireEvent.click(document.querySelector('.bt-grid .bt-tile')!);
    expect(within(screen.getByRole('dialog')).getByText('Picked by Hop House')).toBeTruthy();
  });

  it('at a table, an online game is played in the table’s room', async () => {
    writeSeat(seat({ host: true }));
    render(<Home />);
    fireEvent.click(document.querySelector('.bt-grid .bt-tile')!);
    expect(screen.getByRole('link', { name: /Play at your table/ }).getAttribute('href')).toBe('/create?t=trivia&room=XYZ234');
    expect(screen.queryByText('Play online with friends')).toBeNull();
  });

  it('a cafe’s packs are never seen after leaving it, nor in a room that isn’t the cafe’s', async () => {
    const pack = (id: string) => ({ id, game: 'trivia', name: id, about: '', prompts: [], answers: [] });
    answers = { '/content': { packs: [pack('shared')] }, '/content?cafe=c1': { packs: [pack('shared'), pack('house')] } };
    await refreshContent();
    rememberCafe(cafe);
    expect(Object.keys(getContent()!)).toEqual(['shared']);
    await refreshContent();
    expect(Object.keys(getContent()!)).toEqual(['shared', 'house']);
    history.replaceState(null, '', '/create?t=trivia');
    expect(Object.keys(getContent()!)).toEqual(['shared']);
    writeSeat(seat());
    history.replaceState(null, '', '/create?t=trivia&room=XYZ234');
    expect(Object.keys(getContent()!)).toEqual(['shared', 'house']);
    history.replaceState(null, '', '/');
    writeSeat(null);
    expect(Object.keys(getContent()!)).toEqual(['shared']);
    rememberCafe(other);
    expect(Object.keys(getContent()!)).toEqual(['shared']);
  });

  it('/c: the home page as the cafe’s; an unknown one and no network say so', async () => {
    answers['/by-slug/hop-house'] = cafe;
    history.replaceState(null, '', '/c#hop-house');
    const a = render(<CafePage />);
    await screen.findByText('Hop House');
    expect(screen.queryByText(/code/i, { selector: '.table-bar *' })).toBeNull();
    a.unmount();
    sessionStorage.removeItem('cardtable.cafe');
    history.replaceState(null, '', '/c#nobody');
    const b = render(<CafePage />);
    await screen.findByRole('heading', { name: /isn’t available/ });
    b.unmount();
    answers['/by-slug/hop-house'] = 'offline';
    history.replaceState(null, '', '/c#hop-house');
    render(<CafePage />);
    await screen.findByRole('button', { name: 'Try again' });
  });

  it('a tagged link is counted once and leaves the address; what else was there stays', async () => {
    answers = { '/by-slug/hop-house': cafe, '/scans': 'offline' }; // uncounted is no reason not to open
    history.replaceState(null, '', '/c?via=abcd2345&ref=x#hop-house');
    const a = render(<CafePage />);
    await screen.findByText('Hop House');
    expect(bodies('/cafes/api/scans')).toEqual([{ link: 'abcd2345', scan: UUID }]);
    expect(location.pathname + location.search).toBe('/hop-house?ref=x');
    a.unmount();
    history.replaceState(null, '', '/c?via=Nonsense!#hop-house');
    render(<CafePage />);
    await screen.findByText('Hop House');
    expect(location.pathname + location.search).toBe('/hop-house');
    expect(bodies('/cafes/api/scans')).toHaveLength(1);
  });
});

describe('the rooms at a table', () => {
  const one = { code: 'XYZ234', host: 'Asha', people: ['Asha', 'Ben', 'Chitra'], game: null };
  const two = { code: 'TWQ234', host: 'Dev', people: ['Dev', 'Eve'], game: 'Bluff' };
  const home = (rooms: (typeof one | typeof two)[], roomCode = 'XYZ234') => {
    writeSeat(seat());
    render(<Home />);
    socket().open();
    socket().say(live({ rooms, roomCode }));
  };
  const noJoin = () => {
    expect(screen.queryByText(/Already have a code/)).toBeNull();
    expect(screen.queryByText('Game night')).toBeNull();
  };

  it('one room: home says which, without a code box or a game night button', () => {
    setPref('lastRoom', { code: 'OLDRMS', at: Date.now() });
    home([one]);
    noJoin();
    expect(screen.getByText('You’re in Asha’s room')).toBeTruthy();
    expect(screen.queryByText(/You were in room/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Join/ })).toBeNull();
  });

  it('two rooms: both are listed, and the other can be joined', async () => {
    answers['/tables/api/room'] = { room: { code: 'TWQ234', seatToken: 'tok2', host: false } };
    home([one, { ...two, game: null }]);
    expect(screen.getByRole('region', { name: 'Rooms at your table' }).textContent).toContain('Dev, Eve · in the lobby');
    tap('Join Dev’s room');
    await waitFor(() => expect(go).toHaveBeenCalledWith('/room#TWQ234', false));
    expect(bodies('/tables/api/room')).toEqual([{ cafeId: 'c1', phone: PHONE, to: 'TWQ234' }]);
    expect(tableSeat()?.room).toBe('TWQ234');
  });

  it('a room with a game on can’t be joined', () => {
    home([one, two]);
    expect(screen.queryByRole('button', { name: /^Join/ })).toBeNull();
    expect(screen.getByText('Game on')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start another room' })).toBeTruthy();
  });

  it('in a game: no other room until they leave it', async () => {
    vi.stubGlobal('confirm', () => true);
    answers['/tables/api/room'] = { room: null };
    home([one, two], 'TWQ234');
    expect(screen.queryByRole('button', { name: /^Join|Start another room/ })).toBeNull();
    tap('Leave game');
    await waitFor(() => expect(go).toHaveBeenCalledWith('/', false));
    expect(bodies('/tables/api/room')).toMatchObject([{ to: 'none' }]);
    expect(tableSeat()?.room).toBeNull();
  });

  it('a visitor of the cafe who isn’t at a table is told to scan it', () => {
    rememberCafe(cafe);
    render(<Home />);
    noJoin();
    expect(screen.getByRole('button', { name: 'Scan your table’s QR' })).toBeTruthy();
  });

  it('once the stay is over, its leaderboard', () => {
    writeSeat(seat());
    render(<CafeShell>page</CafeShell>);
    socket().open();
    socket().say(live());
    socket().say({ type: 'over', why: 'paid', night: { games: [{ name: 'Bluff', winners: ['p1'] }], scores: [{ seat: 'p1', name: 'Asha', wins: 1, played: 1 }], ended: true } });
    expect(screen.getByText('Asha: 1 win')).toBeTruthy();
  });
});

describe('the number of a scan', () => {
  it('is the same for an hour, one for each code, and old ones go', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_000_000 });
    const first = scanId(TOKEN);
    expect(first).toEqual(UUID);
    expect(scanId('abcd2345')).not.toBe(first);
    vi.advanceTimersByTime(59 * 60_000);
    expect(scanId(TOKEN)).toBe(first);
    vi.advanceTimersByTime(60_000);
    expect(scanId(TOKEN)).not.toBe(first);
    expect(Object.keys(JSON.parse(localStorage.getItem('cardtable.scans')!))).toHaveLength(1);
    expect(localStorage.getItem('cardtable.scans')).not.toContain(TOKEN);
  });
  it('storage blocked: a new one every time', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(scanId(TOKEN)).toEqual(UUID);
    expect(scanId(TOKEN)).not.toBe(scanId(TOKEN));
  });
});

describe('the room of a table', () => {
  let emit: (m: ServerMsg) => void;
  let subs = new Set<(m: ServerMsg) => void>();
  const connect = () => {
    subs = new Set();
    emit = (m) => act(() => subs.forEach((cb) => cb(m)));
    return { status: 'open', send(_: ClientMsg) {}, close() {}, onMessage: (cb: (m: ServerMsg) => void) => (subs.add(cb), () => void subs.delete(cb)), onStatus: () => () => {} } as Transport;
  };
  const enter = async (night: boolean) => {
    history.replaceState(null, '', '/room#XYZ234');
    await saveSeat({ code: 'XYZ234', name: 'Asha', token: 'tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(subs.size).toBeGreaterThan(0)); // "Connecting…" shows a moment before it listens
    emit({ type: 'welcome', seat: 's1', role: 'gm', seatToken: 'tok', snapshot: null });
    emit({ type: 'lobby', seats: [{ id: 's1', name: 'Asha', role: 'gm', plays: true, connected: true }], pending: [], ...(night && { night: { games: [], scores: [], ended: false } }) });
  };
  const asked = () => calls.filter((c) => c.url.includes('of-room')).length;

  it('shows the table code in large type to the group, and asks nobody whose room it is', async () => {
    writeSeat(seat());
    await enter(true);
    expect(screen.getByRole('region', { name: 'Table code' }).textContent).toContain('4821');
    expect(screen.getByText('Powered by Banter')).toBeTruthy();
    expect(asked()).toBe(0);
  });

  it('the host can start another room but not end the night, and wins are the whole table’s', async () => {
    writeSeat(seat());
    render(<CafeShell>page</CafeShell>);
    await enter(true);
    const table = Socket.all.find((x) => x.url.includes('/tables/'))!; // people nearby has one too
    table.open();
    table.say(live({ rooms: [{ code: 'XYZ234', host: 'Asha', people: ['Asha', 'Ben'], game: null }], night: { games: [{ name: 'Bluff', winners: ['p2'] }], scores: [{ seat: 'p2', name: 'Dev', wins: 1, played: 1 }, { seat: 'p1', name: 'Asha', wins: 0, played: 1 }], ended: false } }));
    expect(screen.queryByRole('button', { name: 'End game night' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Start another room' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Tonight so far' }).textContent).toMatch(/Dev.*1 win.*Asha \(you\)/);
  });

  it('a friend who came by the room link gets the look, but no table', async () => {
    answers['/of-room/XYZ234'] = { cafe };
    await enter(true);
    await screen.findByText('Powered by Banter');
    expect(getCafe()?.id).toBe('c1');
    expect(screen.queryByText(/4821/)).toBeNull();
    history.replaceState(null, '', '/');
    expect(getCafe()).toBeNull();
  });

  it('an ordinary room asks nothing', async () => {
    await enter(false);
    expect(asked()).toBe(0);
    expect(screen.queryByText(/Powered by/)).toBeNull();
  });

  it('the room closed: the way back to the table’s game', async () => {
    writeSeat(seat());
    await enter(true);
    answers['/tables/api/room'] = { room: { code: 'NEWRMS', seatToken: 'tok2', host: true } };
    emit({ type: 'error', code: 'room-closed', message: 'closed' });
    tap('Go to your table’s game');
    await waitFor(() => expect(go).toHaveBeenCalled());
    expect(tableSeat()).toMatchObject({ room: 'NEWRMS', host: true });
  });
});

it('a game on one phone is counted while it is played at a table', async () => {
  writeSeat(seat());
  render(<CafeShell>page</CafeShell>);
  socket().open();
  history.replaceState(null, '', '/play?t=bluff&p=4');
  const { unmount } = render(<Play />);
  await waitFor(() => expect(socket().sent.at(-1)).toEqual({ type: 'solo', game: 'bluff' }));
  expect(screen.queryByText(/code 4821/)).toBeNull(); // never where a turn is played
  unmount();
  expect(socket().sent.at(-1)).toEqual({ type: 'solo', game: null });
});

it('says how long a table has been open', () => {
  const now = Date.parse('2026-12-30T20:00:00Z');
  expect(['2026-12-30T19:25:00Z', '2026-12-30T18:55:00Z', '2026-12-30T20:00:05Z'].map((s) => stayText(s, now))).toEqual(['35 min', '1 h 5 min', '0 min']);
});

describe('the loyalty programme', () => {
  const loyalty = (l: object = {}) => ({ me: null, members: 0, share: 'split' as const, spend: 1000, currency: 'INR', ...l });
  const at = (l: object = {}) => {
    writeSeat(seat());
    render(<TableBar />);
    socket().open();
    socket().say(live({ since: '2026-12-30T10:00:00.000Z', loyalty: loyalty(l) }));
  };

  const signedIn = () => localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 't', expires_at: Date.now() / 1000 + 3600, user: 'u1' }));

  it('signed out: asks once a stay to sign in, then a newcomer for a name', async () => {
    const session = { token: 't', expires: Date.now() / 1000 + 3600, user: 'u1' };
    answers = { '/signin/api/code': { ok: true }, '/signin/api/check': session, '/loyalty/join': (b: Record<string, unknown>) => (b.name ? { ok: true } : { needName: true }) };
    at();
    type(/Mobile number/, '98765 43210');
    tap('Text me a code');
    await screen.findByLabelText('Code');
    type('Code', '123456');
    tap('Sign in');
    await screen.findByLabelText('Your name');
    type('Your name', 'Asha');
    tap('Join');
    await screen.findByText(/This visit’s points/);
    expect(bodies('/loyalty/join')).toMatchObject([{ phone: PHONE }, { name: 'Asha' }]);
    tap('OK');
    expect(screen.queryByRole('dialog')).toBeNull();
    socket().say(live({ since: '2026-12-30T10:00:00.000Z', loyalty: loyalty() }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a signed-in member is recognised without a question; a signed-in newcomer only joins', async () => {
    signedIn();
    answers = { '/loyalty/join': { ok: true } };
    at();
    await vi.waitFor(() => expect(localStorage.getItem('cardtable.loyaltyAsked')).toBeTruthy());
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    localStorage.removeItem('cardtable.loyaltyAsked');
    answers = { '/loyalty/join': { needName: true } };
    at();
    await screen.findByLabelText('Your name');
    expect(screen.queryByLabelText(/Mobile number/)).toBeNull();
  });

  it('two members choose who gets the points; a lone one isn’t asked', () => {
    answers['/loyalty/share'] = { ok: true };
    at({ me: { name: 'Asha', points: 240 }, members: 1 });
    tap(/Table 7/);
    expect(screen.getByText('240 points')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    socket().say(live({ loyalty: loyalty({ me: { name: 'Asha', points: 240 }, members: 2 }) }));
    fireEvent.click(screen.getByRole('radio', { name: /Lucky draw/ }));
    expect(bodies('/loyalty/share')).toMatchObject([{ how: 'random' }]);
  });

  it('is not mentioned where the cafe has none', () => {
    writeSeat(seat());
    render(<TableBar />);
    socket().open();
    socket().say(live());
    expect(screen.queryByRole('dialog')).toBeNull();
    tap(/Table 7/);
    expect(screen.queryByText(/points/)).toBeNull();
  });

  it('a paid bill says what this phone got', () => {
    writeSeat(seat());
    render(<CafeShell>page</CafeShell>);
    socket().open();
    socket().say(live());
    socket().say({ type: 'over', why: 'paid', loyalty: { mine: 0, drawn: 'Ben' } });
    expect(screen.getByText(/Ben won the draw this time/)).toBeTruthy();
  });
});
