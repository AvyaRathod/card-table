import type { StaffTable } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Staff, inOrder } from './Staff';

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const free = (id: string): StaffTable => ({ id, label: `Table ${id}`, seats: null, state: 'free', lockedUntil: null, openingCode: null, session: null });
const taken = (id: string, min: number, more: Partial<NonNullable<StaffTable['session']>> = {}): StaffTable => ({
  ...free(id),
  state: 'open',
  session: { id: `s${id}`, since: ago(min), openedBy: 'wifi', code: '4821', phones: [{ id: 'p1', name: 'Asha', connected: true }, { id: 'p2', name: 'Ben', connected: false }], remote: 0, game: null, playSeconds: 0, partySize: null, bill: null, loyalty: null, ...more },
});
const locked = (id: string): StaffTable => ({ ...free(id), state: 'locked', lockedUntil: ago(-15), openingCode: { code: '482113', until: ago(-15) } });

class Socket {
  static all: Socket[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  sent: string[] = [];
  constructor(public url: string) {
    Socket.all.push(this);
  }
  send(m: string) {
    this.sent.push(m);
  }
  close() {
    this.onclose?.();
  }
}
const replace = vi.fn();
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
let me: object;
let answer: (url: string) => Promise<Response>;
const fetch = vi.fn((url: string, _init?: RequestInit) => (url.endsWith('/me') ? reply(me) : url.endsWith('/ticket') ? reply({ ticket: 'tick' }) : answer(url)));
beforeEach(() => {
  Socket.all = [];
  me = { id: 'u', phone: 'a@b.c', role: 'player', cafes: [{ id: 'c1', name: 'Hop House', role: 'staff' }] };
  answer = () => reply({});
  fetch.mockClear();
  localStorage.setItem('cardtable.session', JSON.stringify({ access_token: 'tok', refresh_token: 'r', expires_at: Date.now() }));
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('WebSocket', Socket);
  history.replaceState(null, '', '/staff');
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear(), replace.mockReset()));

const tell = (tables: StaffTable[]) => act(async () => Socket.all.at(-1)!.onmessage!({ data: JSON.stringify({ type: 'floor', tables }) }));
async function live(tables: StaffTable[]) {
  render(<Staff />);
  await waitFor(() => expect(Socket.all).toHaveLength(1));
  act(() => Socket.all[0]!.onopen!());
  await tell(tables);
}
const posted = () => fetch.mock.calls.filter(([url]) => /\/tables\//.test(url)).map(([url, init]) => [url.replace(/.*\/tables\//, ''), JSON.parse(String(init!.body))]);

it('what needs someone comes first: bill asked for, bill ready, then open the longest, locked, free', () => {
  const bill = (status: 'requested' | 'ready') => ({ bill: { status, amount: null, currency: 'INR' } });
  expect(inOrder([free('1'), taken('2', 5), locked('3'), taken('4', 50), taken('5', 1, bill('ready')), taken('6', 2, bill('requested')), free('7')]).map((t) => t.id)).toEqual(['6', '5', '4', '2', '3', '1', '7']);
});

describe('/staff', () => {
  it('has one box to redeem an offer and one for paid bills, also after the list changed', async () => {
    await live([free('1')]);
    await tell([taken('1', 1)]);
    await tell([free('1')]);
    expect(screen.getAllByRole('heading', { name: 'Redeem an offer' })).toHaveLength(1);
    expect(screen.getAllByText('Correct a paid bill')).toHaveLength(1);
  });

  it('shows the tables live, in a part of the page that is never recorded', async () => {
    await live([free('1'), taken('2', 65, { game: 'charades' }), locked('3')]);
    expect(Socket.all[0]!.url).toMatch(/\/tables\/api\/staff-ws\?cafe=c1$/);
    expect(JSON.parse(Socket.all[0]!.sent[0]!)).toEqual({ type: 'hello', ticket: 'tick' });
    expect(screen.getByRole('main').classList).toContain('ph-no-capture');
    expect(screen.getByRole('heading', { name: 'Hop House' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Table 2/ }).textContent).toMatch(/1 h 5 min · 2 phones.*Playing Charades.*4821/);
    expect(screen.getByRole('button', { name: /Table 3/ }).textContent).toMatch(/Locked until.*482 113/);
    expect(screen.getByText('Free (1)')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Live');
  });

  it('says when the line is down, holds back actions meanwhile, and comes back with a new ticket', async () => {
    await live([free('1')]);
    fireEvent.click(screen.getByRole('button', { name: /Table 1/ }));
    act(() => Socket.all[0]!.close());
    expect(screen.getByRole('status').textContent).toMatch(/^Reconnecting/);
    expect((screen.getByRole('button', { name: 'Seat guests now' }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(Socket.all).toHaveLength(2), { timeout: 3000 });
    await tell([free('1')]);
    expect(screen.getByRole('status').textContent).toBe('Live');
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/ticket'))).toHaveLength(2);
  });

  it('restart and remove ask once, saying what will happen; a refusal is shown', async () => {
    await live([taken('2', 5)]);
    fireEvent.click(screen.getByRole('button', { name: /Table 2/ }));
    const sheet = () => within(screen.getByRole('dialog'));
    fireEvent.click(sheet().getByRole('button', { name: 'Remove Ben' }));
    expect(sheet().getByText(/table code changes/)).toBeTruthy();
    expect(posted()).toEqual([]);
    answer = () => reply({ error: 'That phone has left already.' }, 409);
    await act(async () => fireEvent.click(sheet().getByRole('button', { name: 'Remove' })));
    expect(sheet().getByRole('alert').textContent).toBe('That phone has left already.');
    fireEvent.click(sheet().getByRole('button', { name: 'Go back' }));
    answer = () => reply({});
    fireEvent.click(sheet().getByRole('button', { name: 'Restart the table' }));
    expect(sheet().getByText(/Every phone is put out/)).toBeTruthy();
    await act(async () => fireEvent.click(sheet().getByRole('button', { name: 'Restart' })));
    expect(posted()).toEqual([['2/remove', { phone: 'p2' }], ['2/restart', {}]]);
    await tell([locked('2')]);
    expect(sheet().getByText('482 113')).toBeTruthy();
  });

  it('a question about a group that has gone meanwhile is dropped', async () => {
    await live([taken('2', 5)]);
    fireEvent.click(screen.getByRole('button', { name: /Table 2/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Restart the table' }));
    await tell([taken('2', 0, { id: 'another' })]);
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Restart the table' })).toBeTruthy();
  });

  it('several cafes: a switcher; none: what to do', async () => {
    me = { ...me, cafes: [{ id: 'c1', name: 'Hop House', role: 'staff' }, { id: 'c2', name: 'Blue Door', role: 'admin' }] };
    await live([free('1')]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Cafe' }), { target: { value: 'c2' } });
    await waitFor(() => expect(Socket.all.at(-1)!.url).toMatch(/cafe=c2$/));
    expect(location.search).toBe('?cafe=c2');
    cleanup();
    me = { id: 'u', phone: 'a@b.c', role: 'player', cafes: [] };
    render(<Staff />);
    expect(await screen.findByText(/Ask your manager for an invite link/)).toBeTruthy();
  });

  it('a super admin opens any cafe by its id', async () => {
    me = { id: 'u', phone: 'a@b.c', role: 'admin', cafes: [] };
    history.replaceState(null, '', '/staff?cafe=c9');
    answer = () => reply({ id: 'c9', name: 'Far Cafe' });
    await live([free('1')]);
    expect(screen.getByRole('heading', { name: 'Far Cafe' })).toBeTruthy();
  });

  it('signed out: to the sign-in page and back here', async () => {
    localStorage.clear();
    vi.stubGlobal('location', { ...window.location, search: '?cafe=c1', replace });
    render(<Staff />);
    expect(replace).toHaveBeenCalledWith('/signin?next=%2Fstaff%3Fcafe%3Dc1');
  });
});
