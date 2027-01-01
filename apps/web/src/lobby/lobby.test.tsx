import 'fake-indexeddb/auto';
import type { ClientMsg, ServerMsg, Transport, TransportStatus } from '@cardtable/schema';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WsOptions } from '../net/ws';
import { setPref } from '../profile';
import { fixtures } from '../table/fixtures';
import { normalizeCode } from './api';
import { Create } from './Create';
import { db, getSeat, saveSeat, NO_STORAGE } from './db';
import { Join } from './Join';
import { NightSetup } from './Night';
import { randomGame } from './random';
import { Room } from './Room';

class FakeTransport implements Transport {
  status: TransportStatus = 'connecting';
  sent: ClientMsg[] = [];
  private msg = new Set<(m: ServerMsg) => void>();
  private st = new Set<(s: TransportStatus) => void>();
  constructor(public opts: WsOptions) {}
  send(m: ClientMsg) {
    this.sent.push(m);
  }
  onMessage(cb: (m: ServerMsg) => void) {
    this.msg.add(cb);
    return () => void this.msg.delete(cb);
  }
  onStatus(cb: (s: TransportStatus) => void) {
    this.st.add(cb);
    return () => void this.st.delete(cb);
  }
  close() {}
  /** The page has subscribed: anything emitted before that is lost. */
  get heard() {
    return this.msg.size > 0;
  }
  emit(m: ServerMsg) {
    if (m.type === 'welcome') {
      this.opts.onToken?.(m.seatToken);
      this.setStatus('open');
    }
    act(() => this.msg.forEach((cb) => cb(m)));
  }
  setStatus(s: TransportStatus) {
    this.status = s;
    act(() => this.st.forEach((cb) => cb(s)));
  }
  intents() {
    return this.sent.flatMap((m) => (m.type === 'intent' ? [m.intent] : []));
  }
}

/** Move the clock on without waiting. */
const later = (ms: number) => {
  const at = Date.now() + ms;
  vi.spyOn(Date, 'now').mockImplementation(() => at);
};

let transport: FakeTransport;
const connect = (o: WsOptions) => (transport = new FakeTransport(o));
const lobby = (pending: { joinId: string; name: string }[] = []): ServerMsg => ({
  type: 'lobby',
  seats: [
    { id: 's1', name: 'Ravi', role: 'gm', plays: true, connected: true },
    { id: 's2', name: 'Asha', role: 'player', plays: true, connected: false },
  ],
  pending,
});

beforeEach(async () => {
  transport = undefined as unknown as FakeTransport;
  localStorage.clear();
  await db.seats.clear();
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }) })); // the game picker

afterEach(() => (cleanup(), vi.unstubAllGlobals(), vi.restoreAllMocks()));

describe('room codes', () => {
  it('normalizes case and separators, rejects look-alikes and wrong lengths', () => {
    expect(normalizeCode(' abc-def ')).toBe('ABCDEF');
    expect(normalizeCode('ABCDE0')).toBeNull();
    expect(normalizeCode('ABCDEO')).toBeNull();
    expect(normalizeCode('ABCDE1')).toBeNull();
    expect(normalizeCode('ABCDEI')).toBeNull();
    expect(normalizeCode('ABCDE')).toBeNull();
  });
});

describe('create (GM)', () => {
  it('posts the chosen template, stores the GM token and opens the room', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ code: 'XYZ234', gmToken: 'gm-tok' }, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const onCreated = vi.fn();
    render(<Create onCreated={onCreated} />);
    expect(screen.queryByLabelText(/Solitaire/)).toBeNull(); // one player: not offered online
    fireEvent.click(screen.getByLabelText(/^Bluff/));
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: ' Ravi ' } });
    fireEvent.click(screen.getByLabelText(/only dealing/));
    fireEvent.change(screen.getByLabelText(/Turn timer/), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('XYZ234'));
    const [url, init] = fetch.mock.calls.find(([u]) => u.endsWith('/rooms'))!;
    expect(url).toBe('http://localhost:8787/rooms');
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({ game: 'bluff', options: {}, name: 'Ravi', plays: false, turnSeconds: 30 });
    expect(await getSeat('XYZ234')).toEqual({ code: 'XYZ234', name: 'Ravi', token: 'gm-tok', game: 'bluff' });
  });

  it('Kaali Teeri: a rounds stepper (default 5) and 1 or 2 decks; other games have no stepper', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ code: 'XYZ234', gmToken: 'gm-tok' }, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    render(<Create onCreated={() => {}} />);
    expect(screen.queryByRole('group', { name: 'Rounds' })).toBeNull(); // Scat, the first pick
    fireEvent.click(screen.getByLabelText(/Kaali Teeri/));
    const step = screen.getByRole('group', { name: 'Rounds' });
    expect(step.textContent).toContain('5');
    fireEvent.click(screen.getByRole('button', { name: 'Fewer rounds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fewer rounds' }));
    expect(step.textContent).toContain('3');
    fireEvent.click(screen.getByLabelText(/2 decks/));
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(fetch.mock.calls.some(([u]) => u.endsWith('/rooms'))).toBe(true));
    const body = JSON.parse(fetch.mock.calls.find(([u]) => u.endsWith('/rooms'))![1].body as string);
    expect(body).toMatchObject({ game: 'kaali-teeri', options: { decks: 2, rounds: 3, partners: 0 } });
  });

  it('Fill the Blank on shared cards: blocks Create until there are enough, then asks the server to snapshot them', async () => {
    let shared = 27;
    const fetch = vi.fn(async (url: string) =>
      url.endsWith('/cards') ? Response.json({ cards: Array.from({ length: shared }, (_, i) => ({ id: `c${i}`, text: `t${i}` })) }) : Response.json({ code: 'XYZ234', gmToken: 'gm-tok' }, { status: 201 }),
    );
    vi.stubGlobal('fetch', fetch);
    const { unmount } = render(<Create game="fill-blank" onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ravi' } });
    fireEvent.change(await screen.findByLabelText(/Answer cards/), { target: { value: 'shared' } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/at least 28/);
    expect((screen.getByRole('button', { name: 'Create room' }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    shared = 28;
    render(<Create game="fill-blank" onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ravi' } });
    fireEvent.change(screen.getByLabelText(/Answer cards/), { target: { value: 'shared' } });
    await screen.findByText(/Shared cards only \(28\)/);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    await waitFor(() => expect(fetch.mock.calls.some(([u]) => u.endsWith('/rooms'))).toBe(true));
    const [, init] = fetch.mock.calls.find(([u]) => u.endsWith('/rooms')) as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ game: 'fill-blank', options: { answers: 'shared' } });
  });

  it('shows the server error', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'could not allocate a room code' }, { status: 503 }));
    render(<Create onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ravi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create room' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not allocate/);
  });
});

describe('one phone, one room', () => {
  /** A server with these rooms; what was asked of it, in order. */
  const serve = (roles: Record<string, string | null>) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const [, code, what] = /\/rooms\/(\w+)\/(seat|quit)$/.exec(url) ?? [];
      if (what || url.endsWith('/rooms')) asked.push(what ? `${what} ${code} ${JSON.parse(init!.body as string).seatToken}` : 'create');
      if (what === 'seat') return Response.json({ role: roles[code!] ?? null });
      if (what === 'quit') return (roles[code!] = null), Response.json({ ok: true });
      return Response.json({ code: 'NEW234', gmToken: 'new-tok' }, { status: 201 });
    });
    return asked;
  };
  const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

  for (const [what, button, page] of [
    ['a room', 'Create room', (done: (code: string) => void) => <Create onCreated={done} />],
    ['a game night', 'Make the room', (done: (code: string) => void) => <NightSetup onCreated={done} />],
  ] as const)
    it(`${what}: asks first when this phone hosts one already; cancel keeps it, closing it makes the new one`, async () => {
      await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'old-tok' });
      await saveSeat({ code: 'GGGGGG', name: 'Ravi', token: 'gone-tok' }); // over long ago: forgotten, not asked about
      await saveSeat({ code: 'HHHHHH', name: 'Ravi' }); // only asked to join
      setPref('lastRoom', { code: 'ABCDEF', at: Date.now() });
      const asked = serve({ ABCDEF: 'host' });
      const done = vi.fn();
      render(page(done));
      fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ravi' } });
      press(button);
      const box = await screen.findByRole('dialog', { name: 'You are already in a room' });
      expect(box.textContent).toMatch(/close room ABCDEF and create a new one\?/);
      expect(within(box).getByRole('link', { name: /Go back to room/ }).getAttribute('href')).toBe('/room#ABCDEF');
      press('Cancel');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(asked).not.toContain('create');
      expect([await getSeat('GGGGGG'), (await getSeat('ABCDEF'))?.token]).toEqual([undefined, 'old-tok']);
      press(button);
      await screen.findByRole('dialog');
      press('Close it and create a new one');
      await waitFor(() => expect(done).toHaveBeenCalledWith('NEW234'));
      expect(asked.slice(-2)).toEqual(['quit ABCDEF old-tok', 'create']);
      expect(await getSeat('ABCDEF')).toBeUndefined();
      expect(JSON.parse(localStorage.getItem('cardtable.prefs')!).lastRoom).toBeUndefined();
    });

  it('a guest leaves rather than closes; a room at a cafe’s table can only be gone back to', async () => {
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'tok' });
    const roles: Record<string, string | null> = { ABCDEF: 'player' };
    const asked = serve(roles);
    render(<NightSetup onCreated={() => {}} />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Ravi' } });
    press('Make the room');
    expect((await screen.findByRole('dialog')).textContent).toMatch(/leave room ABCDEF/);
    expect(screen.getByRole('button', { name: 'Leave it and create a new one' })).toBeTruthy();
    press('Cancel');
    roles.ABCDEF = 'table';
    press('Make the room');
    expect((await screen.findByRole('dialog')).textContent).toMatch(/Leave the table first/);
    expect(screen.queryByRole('button', { name: /create a new one/ })).toBeNull();
    expect(asked.filter((a) => !a.startsWith('seat'))).toEqual([]);
  });
});

describe('join (player)', () => {
  it('rejects a code with look-alike characters', async () => {
    const onJoin = vi.fn();
    render(<Join onJoin={onJoin} />);
    fireEvent.change(screen.getByLabelText('Room code'), { target: { value: 'ABC10O' } });
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Asha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask to join' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/no 0, O, 1 or I/);
    expect(onJoin).not.toHaveBeenCalled();
  });

  it('accepts a lower-case code from the link and remembers the name', async () => {
    const onJoin = vi.fn();
    render(<Join onJoin={onJoin} initialCode="xyz234" />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Asha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask to join' }));
    await waitFor(() => expect(onJoin).toHaveBeenCalledWith('XYZ234'));
    expect(await getSeat('XYZ234')).toEqual({ code: 'XYZ234', name: 'Asha' });
  });
});

describe('room', () => {
  it('GM lobby: code, share link + QR, approve/deny, start; then the live table with GM controls', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    expect(transport.opts).toMatchObject({ code: 'XYZ234', seatToken: 'gm-tok' });
    transport.emit({ type: 'welcome', seat: 's1', role: 'gm', seatToken: 'gm-tok', snapshot: null });
    transport.emit(lobby([{ joinId: 'j1', name: 'Meera' }, { joinId: 'j2', name: 'Spam' }]));

    expect(screen.getByLabelText('Room code').textContent).toBe('XYZ234');
    expect(screen.queryByText(/\/join#XYZ234/)).toBeNull(); // no raw URL, just Copy/Share/QR
    fireEvent.click(screen.getByRole('button', { name: 'Show QR' })); // two are here already: the code is folded away
    expect(await screen.findByAltText(/QR code/)).toBeTruthy();
    // The host's lobby carries the nearby-players section in its slot.
    expect(document.getElementById('nearby-slot')?.textContent).toMatch(/Show me to people on this network/);
    expect(screen.getByText(/offline/).closest('li')!.textContent).toMatch(/Asha/);
    fireEvent.change(screen.getByLabelText(/host role goes to/), { target: { value: 's2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Let Meera in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deny Spam' })); // too fast after the last answer: dropped
    later(400);
    fireEvent.click(screen.getByRole('button', { name: 'Deny Spam' }));
    expect(screen.queryByRole('button', { name: 'Remove Ravi' })).toBeNull(); // not the host's own seat
    fireEvent.click(screen.getByRole('button', { name: 'Remove Asha' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
    expect(transport.intents()).toEqual([
      { type: 'setAutoJoin', on: true }, // the default
      { type: 'setSuccessor', seat: 's2' },
      { type: 'approveJoin', joinId: 'j1' },
      { type: 'denyJoin', joinId: 'j2' },
      { type: 'remove', seat: 's2' },
      { type: 'start' },
    ]);

    const rummy = fixtures[0]!;
    const snapshot = { ...rummy.snapshot, seats: rummy.snapshot.seats.map((s) => ({ ...s, role: s.id === 's1' ? ('gm' as const) : ('player' as const) })) };
    transport.emit({ type: 'snapshot', snapshot });
    expect(screen.getAllByText("Dev's turn").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(transport.intents().at(-1)).toEqual({ type: 'pause' });

    transport.emit({ type: 'event', event: { seq: 5, at: 0, actor: 's1', kind: 'phase', phase: 'paused' } });
    expect(screen.getByRole('dialog', { name: 'Paused' })).toBeTruthy();

    transport.setStatus('connecting');
    expect(screen.getByText('Reconnecting…').getAttribute('role')).toBe('status');

    transport.emit({ type: 'reject', reqId: 'x', reason: 'not your turn' });
    expect(screen.getByRole('alert').textContent).toBe("It's not your turn yet. It's Dev's turn.");
  });

  it('auto accept off: join requests stack as toasts, in the lobby and over a game, until each is answered', async () => {
    setPref('autoAccept', false);
    await saveSeat({ code: 'XYZ234', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's1', role: 'gm', seatToken: 'gm-tok', snapshot: null });
    const three = [{ joinId: 'j1', name: 'Meera' }, { joinId: 'j2', name: 'Kabir' }, { joinId: 'j3', name: 'Zoya' }];
    transport.emit(lobby(three));
    expect(transport.intents()).toEqual([{ type: 'setAutoJoin', on: false }]);
    const toasts = () => within(screen.getByRole('region', { name: 'Waiting to join' })).getAllByRole('listitem').map((x) => x.querySelector('strong')!.textContent);
    expect(toasts()).toEqual(['Meera', 'Kabir', 'Zoya']);

    // The game starts: they are still there, over the table.
    const rummy = fixtures[0]!;
    transport.emit({ type: 'snapshot', snapshot: { ...rummy.snapshot, seats: rummy.snapshot.seats.map((s) => ({ ...s, role: s.id === 's1' ? ('gm' as const) : ('player' as const) })) } });
    expect(toasts()).toHaveLength(3);
    expect(screen.getAllByText('wants to join after this game')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Let Kabir in' }));
    expect(toasts()).toEqual(['Meera', 'Zoya']);
    later(400);
    fireEvent.click(screen.getByRole('button', { name: 'Let all 2 in' }));
    expect(screen.queryByRole('region', { name: 'Waiting to join' })).toBeNull();
    expect(transport.intents().slice(1)).toEqual(['j2', 'j1', 'j3'].map((joinId) => ({ type: 'approveJoin', joinId })));
    // The room refused: nobody is lost, the toasts come back.
    transport.emit({ type: 'reject', reqId: 'x', reason: 'no such join request' });
    expect(toasts()).toEqual(['Meera', 'Kabir', 'Zoya']);
  });

  it('auto accept: the lobby switch tells the room; players have neither switch nor toasts', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's1', role: 'gm', seatToken: 'gm-tok', snapshot: null });
    transport.emit(lobby());
    fireEvent.click(screen.getByLabelText(/Auto accept people/));
    await waitFor(() => expect(transport.intents()).toEqual([{ type: 'setAutoJoin', on: true }, { type: 'setAutoJoin', on: false }]));
    cleanup();

    await saveSeat({ code: 'XYZ234', name: 'Asha', token: 'p-tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport.opts.seatToken).toBe('p-tok'));
    await waitFor(() => expect(transport.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's2', role: 'player', seatToken: 'p-tok', snapshot: null });
    transport.emit(lobby([{ joinId: 'j1', name: 'Meera' }]));
    expect(screen.queryByLabelText(/Auto accept people/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Waiting to join' })).toBeNull();
    expect(transport.intents()).toEqual([]);
  });

  it('joiner: asks by name, waits, stores the seat token on welcome, then waits for start', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Asha' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    expect(transport.opts).toMatchObject({ seatToken: undefined, name: 'Asha' });
    expect(screen.getByRole('status').textContent).toMatch(/Waiting for the host to let you in/);
    transport.emit({ type: 'welcome', seat: 's2', role: 'player', seatToken: 'seat-tok', snapshot: null });
    transport.emit(lobby());
    expect(screen.getByText(/Waiting for the host to start/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start game' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    await waitFor(async () => expect((await getSeat('XYZ234'))?.token).toBe('seat-tok'));
    // No game named yet: the joiner picks from the list.
    expect(screen.getByRole('button', { name: 'Bluff' })).toBeTruthy();
    // The room names a known game: its name and its how-to-play, no list.
    transport.emit({ ...lobby(), game: { id: 'bluff', name: 'Bluff' } } as ServerMsg);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Bluff');
    expect(screen.getByRole('button', { name: 'Read the rules' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hearts' })).toBeNull();
    // A custom game: its name, plus the list as a fallback.
    transport.emit({ ...lobby(), game: { id: 'house', name: 'House rules' } } as ServerMsg);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('House rules');
    expect(screen.getByRole('button', { name: 'Hearts' })).toBeTruthy();
  });

  it('player: once the host starts, a starting screen (not the lobby) until the table arrives', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Asha' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's2', role: 'player', seatToken: 'seat-tok', snapshot: null });
    transport.emit({ ...lobby(), game: { id: 'bluff', name: 'Bluff' } } as ServerMsg);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Bluff');
    transport.emit({ ...lobby(), game: { id: 'bluff', name: 'Bluff' }, playing: true } as ServerMsg);
    expect(screen.getByRole('status').textContent).toMatch(/Starting Bluff/);
    expect(screen.getByText(/At the table: Ravi, Asha/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Read the rules' })).toBeNull();
    // Seated at a cafe's table mid-game: no table comes, so they wait in the lobby.
    expect(await screen.findByText(/you play from the next game/, {}, { timeout: 4800 })).toBeTruthy();
    const snap = fixtures[0]!.snapshot;
    transport.emit({ type: 'snapshot', snapshot: { ...snap, phase: 'playing' } });
    expect(screen.queryByText(/Starting Bluff/)).toBeNull();
  });

  it('player let in while a game is on: straight to the lobby, then the host is picking, never "waiting to be let in"', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Asha' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    expect(screen.getByText(/Waiting for the host to let you in/)).toBeTruthy();
    transport.emit({ type: 'welcome', seat: 's2', role: 'player', seatToken: 'seat-tok', snapshot: null });
    transport.emit({ ...lobby(), game: { id: 'bluff', name: 'Bluff' }, playing: true } as ServerMsg);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lobby');
    expect(screen.getByText(/You’re in! They’re playing Bluff/)).toBeTruthy();
    transport.emit({ ...lobby(), game: { id: 'bluff', name: 'Bluff' }, over: true } as ServerMsg);
    expect(screen.getByRole('status').textContent).toMatch(/is picking the next game/);
    transport.emit({ ...lobby(), game: { id: 'scat', name: 'Scat' } } as ServerMsg);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Scat');
    transport.emit({ ...lobby(), game: { id: 'scat', name: 'Scat' }, playing: true } as ServerMsg);
    expect(screen.getByRole('status').textContent).toMatch(/Starting Scat/);
  });

  it('player with the GM offline: votes for a new GM; a short vote shows as info, not an error', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Ravi', token: 'tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's1', role: 'player', seatToken: 'tok', snapshot: fixtures[0]!.snapshot }); // fixture GM is s2 (Asha)
    vi.useFakeTimers();
    transport.emit(lobby()); // Asha offline
    expect(screen.getByText(/Asha \(host\) lost connection/)).toBeTruthy(); // the room takes no votes for the first minute
    expect(screen.queryByRole('button', { name: 'Vote' })).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    vi.useRealTimers();
    expect(screen.getByRole('region', { name: 'Vote for a new host' }).textContent).toMatch(/Asha \(host\) is still away/);
    fireEvent.change(screen.getByLabelText('New host'), { target: { value: 's3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vote' }));
    const sent = transport.sent.at(-1) as Extract<ClientMsg, { type: 'intent' }>;
    expect(sent.intent).toEqual({ type: 'handover', seat: 's3' });
    transport.emit({ type: 'reject', reqId: sent.reqId, reason: 'vote recorded (1/3)' });
    expect(screen.getByText('Vote recorded (1/3)').getAttribute('role')).toBe('status');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('GM lobby: Copy link shows "Copied ✓" for a moment, then reverts', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await saveSeat({ code: 'XYZ234', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's1', role: 'gm', seatToken: 'gm-tok', snapshot: null });
    transport.emit(lobby());
    vi.useFakeTimers();
    try {
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })));
      expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/join#XYZ234$/));
      expect(screen.getByRole('button', { name: 'Copied ✓' })).toBeTruthy();
      act(() => vi.advanceTimersByTime(1500));
      expect(screen.getByRole('button', { name: 'Copy link' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('after a game: the host plays again or picks another; the others are told to wait; the room then shows the lobby again', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="ABCDEF" connect={connect} />);
    await screen.findByText('Connecting…');
    await waitFor(() => expect(transport?.heard).toBe(true));
    const snapshot = { ...fixtures[2]!.snapshot, phase: 'ended' as const };
    const host = snapshot.seats.find((s) => s.role === 'gm')!;
    transport.emit({ type: 'welcome', seat: host.id, role: 'gm', seatToken: 'gm-tok', snapshot: { ...snapshot, phase: 'playing' } });
    transport.emit({ type: 'snapshot', snapshot });
    expect(screen.getByRole('region', { name: 'Game over' })).toBeTruthy(); // a page, not a dialog
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Change game' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(fetch.mock.calls[0]![0]).toBe('http://localhost:8787/rooms/ABCDEF/next');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({ gmToken: 'gm-tok' });
    transport.emit({ type: 'reset', game: 2 });
    transport.emit({ ...lobby(), seats: [{ ...host, connected: true }] } as ServerMsg);
    expect(screen.getByRole('button', { name: 'Start game' })).toBeTruthy();

    const guest = snapshot.seats.find((s) => s.role !== 'gm')!;
    transport.emit({ type: 'welcome', seat: guest.id, role: 'player', seatToken: 't', snapshot });
    expect(screen.queryByRole('button', { name: 'Change game' })).toBeNull();
    expect(screen.getByText(`${host.name} picks the next game.`)).toBeTruthy();
    const calls = fetch.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Go to the lobby' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lobby');
    expect(screen.getByRole('list', { name: 'In the room' }).textContent).toContain(host.name);
    expect(screen.queryByRole('button', { name: 'Pick a game' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /See the leaderboard/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(screen.getByText('You’re in for the next game.')).toBeTruthy();
    expect(fetch.mock.calls.length).toBe(calls); // only the host moves the room on
    transport.emit({ type: 'reset', game: 3 });
    transport.emit({ ...lobby(), seats: [{ ...host, connected: true }, { ...guest, connected: true }] } as ServerMsg);
    expect(screen.queryByRole('heading', { name: 'Lobby' })).toBeNull();
  });

  it('coming back to a room after a game: the lobby, with a way home and to the leaderboard', async () => {
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="ABCDEF" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    const snapshot = { ...fixtures[2]!.snapshot, phase: 'ended' as const };
    const host = snapshot.seats.find((s) => s.role === 'gm')!;
    transport.emit({ type: 'welcome', seat: host.id, role: 'gm', seatToken: 'gm-tok', snapshot });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lobby');
    expect(screen.getByRole('link', { name: '← Home' }).getAttribute('href')).toBe('/');
    fireEvent.click(screen.getByRole('button', { name: /See the leaderboard/ }));
    expect(screen.getByRole('region', { name: 'Game over' })).toBeTruthy();
  });

  it('a player can leave a game night: the room is told and the seat is forgotten; the host has End night instead', async () => {
    vi.stubGlobal('confirm', () => true);
    await saveSeat({ code: 'ABCDEF', name: 'Asha', token: 'tok' });
    render(<Room code="ABCDEF" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    const night = { games: [], scores: [], ended: false };
    transport.emit({ type: 'welcome', seat: 's1', role: 'player', seatToken: 'tok', snapshot: null });
    const base = lobby() as Extract<ServerMsg, { type: 'lobby' }>;
    const as = (role: 'gm' | 'player') => transport.emit({ ...base, night, seats: base.seats.map((s) => (s.id === 's1' ? { ...s, role } : s)) });
    as('gm');
    expect(screen.queryByRole('button', { name: 'Leave game night' })).toBeNull();
    as('player');
    fireEvent.click(screen.getByRole('button', { name: 'Leave game night' }));
    expect(transport.sent.at(-1)).toMatchObject({ intent: { type: 'leave' } });
    expect(screen.getByText('Leaving…')).toBeTruthy();
    transport.emit({ type: 'error', code: 'denied', message: 'left the room' });
    await waitFor(async () => expect(await getSeat('ABCDEF')).toBeUndefined());
  });

  it('confetti only on the winner’s phone', async () => {
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'tok' });
    const { container } = render(<Room code="ABCDEF" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    const base = fixtures[2]!.snapshot;
    const [a, b] = base.seats;
    const over = { ...base, phase: 'ended' as const, rules: { ...base.rules!, winners: [a!.id] } };
    for (const [seat, pops] of [[a!, 1], [b!, 0]] as const) {
      transport.emit({ type: 'welcome', seat: seat.id, role: seat.role, seatToken: 'tok', snapshot: { ...base, phase: 'playing' } });
      transport.emit({ type: 'snapshot', snapshot: over });
      fireEvent.click(screen.getByRole('button', { name: 'See results' }));
      expect(container.querySelectorAll('.confetti')).toHaveLength(pops);
    }
  });

  it('the host changes the game from the leaderboard: the list opens over the lobby, and closing it stays there', async () => {
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="ABCDEF" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    const snapshot = { ...fixtures[2]!.snapshot, phase: 'ended' as const };
    const host = snapshot.seats.find((s) => s.role === 'gm')!;
    transport.emit({ type: 'welcome', seat: host.id, role: 'gm', seatToken: 'gm-tok', snapshot: { ...snapshot, phase: 'playing' } });
    transport.emit({ type: 'snapshot', snapshot });
    fireEvent.click(screen.getByRole('button', { name: 'Change game' }));
    expect(screen.getByRole('heading', { name: 'Lobby' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pick a game' })).toBeTruthy();
  });

  it('a game won in front of you leaves the table in view first: the winner in a bar, the panel 8 seconds later or on tap', async () => {
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'tok' });
    render(<Room code="ABCDEF" connect={connect} />);
    await screen.findByText('Connecting…');
    await waitFor(() => expect(transport?.heard).toBe(true));
    const over = fixtures.find((f) => f.name === 'Bluff: game over')!.snapshot;
    const show = (snapshot: typeof over) => transport.emit({ type: 'welcome', seat: 's1', role: 'player', seatToken: 'tok', snapshot });
    const playing = { ...over, phase: 'playing' as const, rules: { ...over.rules!, phase: 'play' as const, winners: [] } };
    const panel = () => screen.queryByRole('region', { name: 'Standings' });
    vi.useFakeTimers();
    try {
      show(playing);
      show(over);
      expect(screen.getByText('🏆 Meera wins!')).toBeTruthy();
      expect(panel()).toBeNull();
      act(() => vi.advanceTimersByTime(7900));
      expect(panel()).toBeNull();
      act(() => vi.advanceTimersByTime(200));
      expect(panel()).toBeTruthy();
      expect(screen.queryByText('🏆 Meera wins!')).toBeNull();

      show(playing); // played again: the next win waits too
      show(over);
      expect(panel()).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'See results' }));
      expect(panel()).toBeTruthy();

      show(playing); // set rounds: the look comes before the last round's scores, not again when the host then ends the game
      show({ ...playing, rules: { ...playing.rules, phase: 'summary', rounds: 2, round: 2 } });
      expect(screen.getByText('Last round over')).toBeTruthy();
      act(() => vi.advanceTimersByTime(8000));
      expect(screen.queryByText('Last round over')).toBeNull();
      show(over);
      expect(panel()).toBeTruthy();

      show(playing); // ended by the host, nobody won: nothing to look at
      show({ ...over, rules: { ...over.rules!, winners: [] } });
      expect(screen.getByRole('region', { name: 'Game over' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('game night: no game yet, a random one, wins so far, and the final leaderboard on every phone', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('confirm', () => true);
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="ABCDEF" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's1', role: 'gm', seatToken: 'gm-tok', snapshot: null });
    const none = { games: [], scores: [], ended: false };
    transport.emit({ ...lobby(), night: none } as ServerMsg);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Game night');
    expect(screen.queryByRole('button', { name: 'Start game' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Pick a game' })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('cardtable.prefs')!).lastRoom.code).toBe('ABCDEF');
    fireEvent.click(screen.getByRole('button', { name: /Random game/ }));
    await waitFor(() => expect(fetch.mock.calls.some(([u]) => u.endsWith('/rooms/ABCDEF/next'))).toBe(true));
    const sent = JSON.parse(String(fetch.mock.calls.find(([u]) => u.endsWith('/next'))![1]!.body));
    expect(sent).toMatchObject({ gmToken: 'gm-tok', game: expect.any(String) });

    const night = { games: [{ name: 'Bluff', winners: ['s2'] }], scores: [{ seat: 's2', name: 'Asha', wins: 1, played: 1 }, { seat: 's1', name: 'Ravi', wins: 0, played: 1 }], ended: false };
    transport.emit({ ...lobby(), game: { id: 'bluff', name: 'Bluff' }, night } as ServerMsg);
    expect(screen.getByRole('region', { name: 'Played so far' }).textContent).toContain('Won by Asha');
    expect(screen.getByRole('region', { name: 'Tonight so far' }).textContent).toMatch(/1.*Asha.*1 win.*2.*Ravi \(you\).*0 wins/);
    expect(screen.getByText('Bluff is for 3–8 players. You have 2.')).toBeTruthy();
    expect(screen.getByText('Waiting for 1 more…')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Need 1 more player' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'End game night' }));
    expect(transport.intents().at(-1)).toEqual({ type: 'endNight' });
    transport.emit({ ...lobby(), night: { ...night, ended: true } } as ServerMsg);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Asha wins the night');
    expect(screen.getByRole('region', { name: 'Games played' }).textContent).toContain('Won by Asha');
    await waitFor(() => expect(JSON.parse(localStorage.getItem('cardtable.prefs')!).lastRoom).toBeUndefined());
  });

  it('Join: a browser that blocks storage gets told, not a dead button', async () => {
    const get = vi.spyOn(db.seats, 'get').mockRejectedValue(new Error('blocked'));
    const onJoin = vi.fn();
    render(<Join onJoin={onJoin} initialCode="ABCDEF" />);
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Asha' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask to join' }));
    expect((await screen.findByRole('alert')).textContent).toBe(NO_STORAGE);
    expect(onJoin).not.toHaveBeenCalled();
    get.mockRestore();
  });

  it('removing someone in the lobby does not leave "Sending…" on the table for the whole game', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Ravi', token: 'gm-tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's1', role: 'gm', seatToken: 'gm-tok', snapshot: null });
    transport.emit(lobby());
    fireEvent.click(screen.getByRole('button', { name: 'Remove Asha' }));
    transport.emit(lobby());
    const snap = fixtures[0]!.snapshot;
    transport.emit({ type: 'snapshot', snapshot: { ...snap, phase: 'playing', seats: snap.seats.map((x) => ({ ...x, role: x.id === 's1' ? 'gm' : 'player' })) } });
    expect(screen.queryByText('Sending…')).toBeNull();
    // The host menu covers the players: a tap on the table puts it away.
    const menu = document.querySelector<HTMLDetailsElement>('details.host')!;
    menu.open = true;
    fireEvent.pointerDown(menu.querySelector('.host-panel')!);
    expect(menu.open).toBe(true);
    fireEvent.pointerDown(document.body);
    expect(menu.open).toBe(false);
  });

  it('a random game fits the group, is not switched off, and avoids what was just played', () => {
    localStorage.setItem('cardtable.prefs', JSON.stringify({ offGames: ['mafia'] }));
    for (let i = 0; i < 40; i++) {
      const g = randomGame(2, [], 'spades', () => i / 40)!.game;
      expect(['mafia', 'spades', 'bluff', 'klondike']).not.toContain(g); // off, just played, needs 3, solo
    }
    expect(randomGame(500)).toBeNull();
  });

  it('Create for a room changes its game: no name to type, the seat token goes along', async () => {
    const fetch = vi.fn(async (url: string, _init?: RequestInit) => (url.endsWith('/next') ? Response.json({ error: 'only the host can start the next game' }, { status: 403 }) : Response.json({})));
    vi.stubGlobal('fetch', fetch);
    await saveSeat({ code: 'ABCDEF', name: 'Ravi', token: 'gm-tok' });
    render(<Create game="bluff" room="ABCDEF" onCreated={() => {}} />);
    expect(screen.queryByLabelText('Your name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play this next' }));
    expect((await screen.findByText(/Could not change the game/)).textContent).toContain('only the host');
    const call = fetch.mock.calls.find(([u]) => u.endsWith('/rooms/ABCDEF/next'))!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({ gmToken: 'gm-tok', game: 'bluff', options: {} });
  });

  it('removed by the host in the lobby: a friendly line, not an error', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Asha', token: 'tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's2', role: 'player', seatToken: 'tok', snapshot: null });
    transport.emit(lobby());
    transport.emit({ type: 'error', code: 'denied', message: 'removed by the GM' });
    expect(screen.getByText('The host removed you.')).toBeTruthy();
    expect(screen.queryByText(/removed by the GM/)).toBeNull();
  });

  it('removed mid-game: says so and forgets the seat', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Asha', token: 'tok' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'welcome', seat: 's1', role: 'player', seatToken: 'tok', snapshot: fixtures[0]!.snapshot });
    transport.emit({ type: 'error', code: 'denied', message: 'denied' });
    expect(screen.getByText('The host removed you.')).toBeTruthy();
    await waitFor(async () => expect(await getSeat('XYZ234')).toBeUndefined());
  });

  it('denied: says so and forgets the join request', async () => {
    await saveSeat({ code: 'XYZ234', name: 'Asha' });
    render(<Room code="XYZ234" connect={connect} />);
    await waitFor(() => expect(transport?.heard).toBe(true));
    transport.emit({ type: 'error', code: 'denied', message: 'denied' });
    expect(screen.getByText("The host didn't let you in.")).toBeTruthy();
    await waitFor(async () => expect(await getSeat('XYZ234')).toBeUndefined());
  });

  it('not joined on this device: links to the join page', async () => {
    render(<Room code="XYZ234" connect={connect} />);
    expect((await screen.findByRole('link', { name: 'Join room XYZ234' })).getAttribute('href')).toBe('/join#XYZ234');
  });
});
