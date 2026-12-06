import { engine, seededRng } from '@cardtable/engine';
import { type GameIntent, type Intent, type RulesIntent, type Seat } from '@cardtable/schema';
import { heartsDef, spadesDef } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { Table } from './Table';
import { emptyRoom, roomReducer } from './useRoom';

afterEach(cleanup);
const SEATS = ['s1', 's2', 's3', 's4'];

/** An offline Hearts table driven through the in-process room. */
function game(seed = 3) {
  const seats: Seat[] = ['Ravi', 'Asha', 'Meera', 'Dev'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, heartsDef(100), seats, seededRng(seed), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  let n = 0;
  const send = (seat: string, intent: Intent) => {
    t.actAs(seat);
    t.send({ type: 'intent', reqId: `r${n++}`, intent });
    return view.error;
  };
  const as = (seat: string) => (t.actAs(seat), view);
  const hand = (seat: string) => as(seat).snapshot!.zones[`hand@${seat}`]!.cards.map((c) => ('id' in c ? c.id : '?'));
  const passAll = () => SEATS.forEach((s) => expect(send(s, { type: 'passCards', cards: hand(s).slice(0, 3) })).toBeNull());
  /** Every seat in turn plays the first card the room accepts, until the round number changes. */
  const playRound = () => {
    const round = as('s1').snapshot!.rules!.round;
    for (let guard = 0; guard < 60; guard++) {
      const s = as('s1').snapshot!;
      if (s.rules!.round !== round || s.phase === 'ended') return;
      const seat = s.turn!;
      expect(hand(seat).some((card) => send(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [card] } }) === null)).toBe(true);
    }
  };
  return { send, as, hand, passAll, playRound };
}

function show(view: ReturnType<ReturnType<typeof game>['as']>, viewer: string) {
  const send = vi.fn<(i: GameIntent) => void>();
  const sendRules = vi.fn<(i: RulesIntent) => void>();
  render(<Table def={view.snapshot!.def} snapshot={view.snapshot!} viewer={viewer} send={send} sendRules={sendRules} log={view.log} coach={false} />);
  return { sendRules };
}

describe('Hearts table', () => {
  it('pass panel: pick 3 of your cards and pass; then a waiting line; the strip says where', () => {
    const g = game();
    const { sendRules } = show(g.as('s1'), 's1');
    expect(screen.getByRole('status', { name: 'Round' }).textContent).toContain('Pass 3 to the left');
    const panel = screen.getByRole('dialog', { name: 'Pass 3 cards' });
    const chips = within(panel).getAllByRole('button', { pressed: false });
    expect(chips).toHaveLength(13);
    chips.slice(0, 3).forEach((c) => fireEvent.click(c));
    const go = within(panel).getByRole('button', { name: /^Pass / });
    fireEvent.click(go);
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'passCards', cards: expect.any(Array) });
    expect(sendRules.mock.lastCall![0]).toMatchObject({ cards: { length: 3 } });
    cleanup();
    expect(g.send('s1', { type: 'passCards', cards: g.hand('s1').slice(0, 3) })).toBeNull();
    show(g.as('s1'), 's1');
    expect(screen.getByText(/^Passed\. Waiting for /).textContent).toContain('Asha');
  });

  it('after a round: the summary (26 points lost in all) says the next pass; Scores names the target', () => {
    const g = game();
    g.passAll();
    // Mounted before the round ends, so the summary pops up when it does.
    const table = () => <Table def={g.as('s1').snapshot!.def} snapshot={g.as('s1').snapshot!} viewer="s1" send={vi.fn()} sendRules={vi.fn()} log={g.as('s1').log} coach={false} />;
    const { rerender } = render(table());
    g.playRound();
    rerender(table());
    const last = g.as('s1').snapshot!.rules!.history!.at(-1)!;
    expect(last.results.reduce((n, r) => n + r.points, 0) === -26 || last.results.some((r) => r.points === 0 && last.results.filter((x) => x.points === -26).length === 3)).toBe(true);
    const summary = screen.getByRole('dialog', { name: 'Round result' });
    expect(summary.textContent).toContain('Next: round 2. Pass 3 to the right.');
    fireEvent.click(within(summary).getByRole('button', { name: 'Next round' }));
    fireEvent.click(screen.getByRole('button', { name: 'Scores' }));
    expect(screen.getByRole('dialog', { name: 'Scores' }).textContent).toContain('Scores after 1 round · game ends at −100');
  });
});

describe('Spades table', () => {
  it('strip shows team bids and the target; your partner is marked; 0 is explained as nil', () => {
    const seats: Seat[] = ['Ravi', 'Asha', 'Meera', 'Dev'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
    const t = new InProcessTransport(engine, spadesDef(500), seats, seededRng(2), () => 0);
    let view = emptyRoom;
    t.onMessage((m) => (view = roomReducer(engine, view, m)));
    t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    t.actAs('s1');
    t.send({ type: 'intent', reqId: 'b1', intent: { type: 'bid', amount: 4 } });
    t.actAs('s2');
    show(view, 's2');
    const strip = screen.getByRole('status', { name: 'Round' }).textContent;
    expect(strip).toContain('Team bids 4 · 0');
    expect(strip).toContain('Game to 500');
    expect(screen.getByText('Partner').closest('.opponent')?.textContent).toContain('Dev');
    expect(screen.getByRole('group', { name: 'Your bid' }).textContent).toContain('0 = nil');
  });
});
