import { engine } from '@cardtable/engine';
import type { ClientMsg, GameIntent, RedactedEvent, ServerMsg, Snapshot } from '@cardtable/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtures } from '../table/fixtures';
import { emptyRoom, roomReducer, shown } from '../table/useRoom';
import { WsTransport } from './ws';

class MockWS {
  static all: MockWS[] = [];
  readyState = 0;
  sent: ClientMsg[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  constructor(public url: string) {
    MockWS.all.push(this);
  }
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close() {
    this.drop();
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  recv(msg: ServerMsg) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop(code = 1006) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const rummy = fixtures[0]!;
const snap = (seq: number): Snapshot => ({ ...rummy.snapshot, seq });
const turn = (seq: number): RedactedEvent => ({ seq, at: 0, actor: null, kind: 'turn', seat: 's1' });
const welcome = (snapshot: Snapshot | null): ServerMsg => ({ type: 'welcome', seat: 's1', role: 'player', seatToken: 'tok2', snapshot });
const last = () => MockWS.all.at(-1)!;

/** Closed after each test: every open one answers the window's `online`. */
const made: WsTransport[] = [];
function make(opts: Partial<ConstructorParameters<typeof WsTransport>[0]> = {}) {
  const t = new WsTransport({ code: 'ABCDEF', seatToken: 'tok', server: 'http://srv', WebSocket: MockWS as unknown as typeof WebSocket, random: () => 1, ...opts });
  made.push(t);
  const got: ServerMsg[] = [];
  const statuses: string[] = [];
  t.onMessage((m) => got.push(m));
  t.onStatus((s) => statuses.push(s));
  return { t, got, statuses };
}

/** Connect and get welcomed with a snapshot at `seq`. */
function seated(seq = 5) {
  const r = make();
  last().open();
  last().recv(welcome(snap(seq)));
  return r;
}

beforeEach(() => {
  MockWS.all = [];
  vi.useFakeTimers();
});
afterEach(() => (made.splice(0).forEach((t) => t.close()), vi.useRealTimers()));

describe('WsTransport', () => {
  it('reports a message it cannot read once, without its contents, and keeps going', () => {
    const onUnreadable = vi.fn();
    const { got } = make({ onUnreadable });
    last().open();
    last().recv(welcome(snap(5)));
    const before = got.length;
    for (let i = 0; i < 2; i++) last().onmessage?.({ data: JSON.stringify({ type: 'event', event: { card: 'SECRET' } }) });
    last().onmessage?.({ data: 'not json' });
    expect(got.length).toBe(before);
    expect(onUnreadable).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onUnreadable.mock.calls)).not.toContain('SECRET');
    last().recv({ type: 'event', event: turn(6) });
    expect(got.length).toBe(before + 1);
  });

  it('says hello with the seat token on open and turns open on welcome', () => {
    const { got, statuses, t } = make({ onToken: (tok) => expect(tok).toBe('tok2') });
    expect(last().url).toBe('ws://srv/rooms/ABCDEF/ws');
    expect(t.status).toBe('connecting');
    last().open();
    expect(last().sent).toEqual([{ type: 'hello', roomCode: 'ABCDEF', seatToken: 'tok', lastSeq: 0 }]);
    last().recv(welcome(null));
    expect(statuses).toEqual(['open']);
    expect(got[0]).toMatchObject({ type: 'welcome' });
  });

  it('a new game in the room drops the old one: seq, unsent moves, and the next hello names the game', () => {
    const { t, got } = seated(5);
    last().drop();
    t.send({ type: 'intent', reqId: 'old', intent: { type: 'endTurn' } });
    vi.runOnlyPendingTimers();
    last().open();
    last().recv({ type: 'reset', game: 2 });
    last().recv({ ...welcome(null), game: 2 } as ServerMsg);
    expect(got.some((m) => m.type === 'reset')).toBe(true);
    expect(last().sent.filter((m) => m.type === 'intent')).toEqual([]);
    last().drop();
    vi.runOnlyPendingTimers();
    last().open();
    expect(last().sent[0]).toEqual({ type: 'hello', roomCode: 'ABCDEF', seatToken: 'tok2', lastSeq: 0, game: 2 });
  });

  it('asks to join by name when it has no token, then rejoins with the token it was given', () => {
    make({ seatToken: undefined, name: 'Asha' });
    last().open();
    expect(last().sent[0]).toEqual({ type: 'hello', roomCode: 'ABCDEF', name: 'Asha', lastSeq: 0 });
    last().recv(welcome(null));
    last().drop();
    vi.advanceTimersByTime(500);
    last().open();
    expect(last().sent[0]).toMatchObject({ seatToken: 'tok2' });
  });

  it('reconnects with exponential backoff and resumes from lastSeq', () => {
    const { statuses } = seated(5);
    last().recv({ type: 'event', event: turn(6) });
    last().drop();
    expect(statuses.at(-1)).toBe('connecting');
    vi.advanceTimersByTime(499);
    expect(MockWS.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(MockWS.all).toHaveLength(2);
    last().drop(); // fails again before opening: next wait doubles
    vi.advanceTimersByTime(999);
    expect(MockWS.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    last().open();
    expect(last().sent[0]).toEqual({ type: 'hello', roomCode: 'ABCDEF', seatToken: 'tok2', lastSeq: 6 });
  });

  it('backoff is full-jitter and capped', () => {
    expect(WsTransport.delay(0, () => 1)).toBe(500);
    expect(WsTransport.delay(3, () => 0.5)).toBe(2000);
    expect(WsTransport.delay(20, () => 1)).toBe(15_000);
  });

  it('resume with events: null welcome keeps state, missed events are passed on in order', () => {
    const { got } = seated(5);
    last().drop();
    vi.advanceTimersByTime(500);
    last().open();
    last().recv(welcome(null));
    last().recv({ type: 'event', event: turn(6) });
    last().recv({ type: 'event', event: turn(7) });
    expect(got.filter((m) => m.type === 'event').map((m) => (m as { event: RedactedEvent }).event.seq)).toEqual([6, 7]);
    const view = got.reduce((r, m) => roomReducer(engine, r, m), emptyRoom);
    expect(view.snapshot?.seq).toBe(7);
  });

  it('resume with snapshot: replaces state and continues from its seq', () => {
    const { got } = seated(5);
    last().drop();
    vi.advanceTimersByTime(500);
    last().open();
    last().recv(welcome(snap(300)));
    last().recv({ type: 'event', event: turn(301) });
    expect(last().sent.some((m) => m.type === 'resync')).toBe(false);
    const view = got.reduce((r, m) => roomReducer(engine, r, m), emptyRoom);
    expect(view.snapshot?.seq).toBe(301);
  });

  it('a gap sends one resync{fromSeq} and holds events until the stream is whole', () => {
    const { got } = seated(5);
    last().recv({ type: 'event', event: turn(7) });
    last().recv({ type: 'event', event: turn(8) });
    expect(last().sent.filter((m) => m.type === 'resync')).toEqual([{ type: 'resync', fromSeq: 5 }]);
    expect(got.some((m) => m.type === 'event')).toBe(false);
    last().recv({ type: 'event', event: turn(6) });
    last().recv({ type: 'event', event: turn(7) });
    expect(got.filter((m) => m.type === 'event')).toHaveLength(2);
  });

  it('events with no base state (game just started) ask for a full snapshot', () => {
    const r = make();
    last().open();
    last().recv(welcome(null));
    last().recv({ type: 'event', event: { seq: 1, at: 0, actor: null, kind: 'started', deckHash: 'h' } });
    expect(last().sent.at(-1)).toEqual({ type: 'resync', fromSeq: 0 });
    last().recv({ type: 'snapshot', snapshot: snap(30) });
    expect(r.got.at(-1)).toMatchObject({ type: 'snapshot' });
  });

  it('queues intents while offline, resends after welcome, and stops once acked', () => {
    const { t, got } = seated(5);
    last().drop();
    const intent: GameIntent = { type: 'endTurn' };
    t.send({ type: 'intent', reqId: 'q1', intent });
    vi.advanceTimersByTime(500);
    last().open();
    expect(last().sent).toHaveLength(1); // hello only until seated
    last().recv(welcome(null));
    expect(last().sent.at(-1)).toEqual({ type: 'intent', reqId: 'q1', intent });
    // The room had applied it before the drop: the missed event arrives, then the reqId replay (seq already held) acks it.
    last().recv({ type: 'event', event: turn(6) });
    last().recv({ type: 'event', event: turn(6), reqId: 'q1' });
    expect(got.at(-1)).toMatchObject({ reqId: 'q1' });
    last().drop();
    vi.advanceTimersByTime(500);
    last().open();
    last().recv(welcome(null));
    expect(last().sent.filter((m) => m.type === 'intent')).toHaveLength(0);
  });

  it('event-less room intents are confirmed by the lobby broadcast, so a reconnect never resends them', () => {
    const { t } = seated(5);
    const lobby: ServerMsg = { type: 'lobby', seats: [], pending: [], successor: 's2' };
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'setSuccessor', seat: 's2' } });
    t.send({ type: 'intent', reqId: 'r2', intent: { type: 'denyJoin', joinId: 'j1' } });
    last().recv(lobby);
    last().drop();
    vi.advanceTimersByTime(500);
    last().open();
    last().recv(welcome(null));
    expect(last().sent.filter((m) => m.type === 'intent')).toEqual([]);
  });

  it('a newer setSuccessor queued offline supersedes the older one; only the newest is resent', () => {
    const { t } = seated(5);
    last().drop();
    t.send({ type: 'intent', reqId: 'r1', intent: { type: 'setSuccessor', seat: 's2' } });
    t.send({ type: 'intent', reqId: 'r2', intent: { type: 'setSuccessor', seat: null } });
    vi.advanceTimersByTime(500);
    last().open();
    last().recv(welcome(null));
    expect(last().sent.filter((m) => m.type === 'intent')).toEqual([{ type: 'intent', reqId: 'r2', intent: { type: 'setSuccessor', seat: null } }]);
    last().recv({ type: 'lobby', seats: [], pending: [], successor: null });
    last().drop();
    vi.advanceTimersByTime(500);
    last().open();
    last().recv(welcome(null));
    expect(last().sent.filter((m) => m.type === 'intent')).toEqual([]);
  });

  it('a fatal error stops reconnecting', () => {
    const { t } = make();
    last().open();
    last().recv({ type: 'error', code: 'bad-token', message: 'bad-token' });
    vi.advanceTimersByTime(60_000);
    expect(MockWS.all).toHaveLength(1);
    expect(t.status).toBe('closed');
  });

  it('a 4000 close (removed/denied, error message lost) stops reconnecting too', () => {
    const { t } = seated(5);
    last().drop(4000);
    vi.advanceTimersByTime(60_000);
    expect(MockWS.all).toHaveLength(1);
    expect(t.status).toBe('closed');
  });

  it('coming back online retries at once instead of waiting out the backoff', () => {
    seated(5);
    last().drop();
    last().drop();
    window.dispatchEvent(new Event('online'));
    expect(MockWS.all).toHaveLength(2);
  });

  it('on another network, a socket that still looks open is replaced', () => {
    const { t } = seated(5);
    window.dispatchEvent(new Event('online'));
    expect(MockWS.all).toHaveLength(2);
    expect(t.status).toBe('connecting');
    document.dispatchEvent(new Event('visibilitychange')); // back in front: nothing to replace
    expect(MockWS.all).toHaveLength(2);
  });

  it('leaving the page hangs up at once, so the others see it; the Back button connects again', () => {
    const { t } = seated(5);
    const old = last();
    window.dispatchEvent(new Event('pagehide'));
    expect(old.readyState).toBe(3);
    vi.advanceTimersByTime(60_000);
    expect(MockWS.all).toHaveLength(1);
    window.dispatchEvent(new Event('pageshow'));
    expect(MockWS.all).toHaveLength(2);
    expect(t.status).toBe('connecting');
  });
});

describe('optimistic own moves (D2) over WsTransport', () => {
  const ace = { type: 'move', from: { zone: 'hand', seat: 's1' }, to: { zone: 'discard' }, cards: { ids: ['AS#0'] } } satisfies GameIntent;
  const cardsAt = (s: Snapshot | null, k: string) => s!.zones[k]!.cards;

  function live() {
    const { t, got } = seated(4);
    let view = got.reduce((r, m) => roomReducer(engine, r, m), emptyRoom);
    t.onMessage((m) => (view = roomReducer(engine, view, m)));
    const send = (reqId: string, intent: GameIntent) => {
      view = roomReducer(engine, view, { type: 'sent', reqId, intent });
      t.send({ type: 'intent', reqId, intent });
    };
    return { send, view: () => view };
  }

  it('shows a visible-card move at once and reconciles with the echoed event', () => {
    const { send, view } = live();
    send('m1', ace);
    expect(last().sent.at(-1)).toMatchObject({ type: 'intent', reqId: 'm1' });
    expect(cardsAt(shown(engine, view()), 'discard').at(-1)).toEqual({ id: 'AS#0', faceUp: true });
    expect(cardsAt(shown(engine, view()), 'hand@s1')).toHaveLength(12);
    expect(cardsAt(view().snapshot, 'hand@s1')).toHaveLength(13); // server truth untouched
    // Another player's move lands first: the prediction rebases on top of it.
    last().recv({ type: 'event', event: { seq: 5, at: 0, actor: 's3', kind: 'moved', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's3' }, positions: [51], cards: [{ hidden: true }] } });
    expect(cardsAt(shown(engine, view()), 'discard').at(-1)).toEqual({ id: 'AS#0', faceUp: true });
    last().recv({ type: 'event', reqId: 'm1', event: { seq: 6, at: 0, actor: 's1', kind: 'moved', from: ace.from, to: ace.to, positions: [0], cards: [{ id: 'AS#0', faceUp: true }] } });
    expect(view().pending).toEqual([]);
    expect(shown(engine, view())).toEqual(view().snapshot);
    expect(cardsAt(view().snapshot, 'discard').at(-1)).toEqual({ id: 'AS#0', faceUp: true });
  });

  it('rolls back on reject and shows the reason', () => {
    const { send, view } = live();
    send('m2', ace);
    last().recv({ type: 'reject', reqId: 'm2', reason: 'not your turn' });
    expect(view().pending).toEqual([]);
    expect(cardsAt(shown(engine, view()), 'hand@s1')).toHaveLength(13);
    expect(view().error).toBe('not your turn');
  });

  it('an own event that lands in a seq gap still acks once resync fills the gap', () => {
    const { send, view } = live();
    send('g1', { type: 'endTurn' });
    last().recv({ type: 'event', reqId: 'g1', event: turn(6) }); // seq 5 is missing
    expect(view().pending).toHaveLength(1);
    last().recv({ type: 'event', event: turn(5) }); // resync replays carry no reqId
    last().recv({ type: 'event', event: turn(6) });
    expect(view().snapshot?.seq).toBe(6);
    expect(view().pending).toEqual([]);
  });

  it('an own event that lands in a seq gap still acks once a snapshot covers it', () => {
    const { send, view } = live();
    send('g2', { type: 'endTurn' });
    last().recv({ type: 'event', reqId: 'g2', event: turn(9) });
    last().recv({ type: 'snapshot', snapshot: snap(9) });
    expect(view().pending).toEqual([]);
  });

  it('hidden-card intents (draw from a face-down pile) stay pending without a prediction', () => {
    const { send, view } = live();
    send('m3', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's1' }, cards: { top: 1 } });
    expect(view().pending).toHaveLength(1);
    expect(shown(engine, view())).toBe(view().snapshot);
  });
});
