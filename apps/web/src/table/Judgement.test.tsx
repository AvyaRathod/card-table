import { engine, seededRng } from '@cardtable/engine';
import { type GameIntent, type Intent, type RulesIntent, type Seat, parseCardId } from '@cardtable/schema';
import { type JudgementOptions, judgementDef } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { FinalStandings } from './Judgement';
import { Table } from './Table';
import { emptyRoom, roomReducer } from './useRoom';

afterEach(cleanup);
const names = ['Ravi', 'Asha', 'Meera', 'Dev'];

/** An offline Judgement table driven through the in-process room, as pass-and-play does. */
function game(opts: JudgementOptions = {}, seed = 4) {
  const seats: Seat[] = names.map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
  const t = new InProcessTransport(engine, judgementDef(opts), seats, seededRng(seed), () => 0);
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
  /** Every seat in turn plays its first legal card until the round number changes. */
  const playRound = () => {
    const round = as('s1').snapshot!.rules!.round;
    for (let guard = 0; guard < 40; guard++) {
      const s = as('s1').snapshot!;
      if (s.rules!.round !== round || s.phase === 'ended') return;
      const seat = s.turn!;
      const cards = as(seat).snapshot!.zones[`hand@${seat}`]!.cards.map((c) => ('id' in c ? c.id : '?'));
      const led = view.snapshot!.zones.trick!.cards[0];
      const suit = led && 'id' in led ? parseCardId(led.id).suit : null;
      const card = cards.find((c) => parseCardId(c).suit === suit) ?? cards[0]!;
      expect(send(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [card] } })).toBeNull();
    }
  };
  return { send, as, playRound };
}

function show(view: ReturnType<ReturnType<typeof game>['as']>, viewer: string) {
  const send = vi.fn<(i: GameIntent) => void>();
  const sendRules = vi.fn<(i: RulesIntent) => void>();
  render(<Table def={view.snapshot!.def} snapshot={view.snapshot!} viewer={viewer} send={send} sendRules={sendRules} log={view.log} coach={false} />);
  return { sendRules };
}
const guide = () => screen.getByRole('status', { name: 'What to do now' }).textContent;

describe('Judgement table', () => {
  it('strip, bid chips 0…cards; the dealer’s forbidden number is greyed out and explained', () => {
    const g = game();
    const { sendRules } = show(g.as('s1'), 's1');
    const strip = screen.getByRole('status', { name: 'Round' }).textContent;
    expect(strip).toContain('Round 1 of 8');
    expect(strip).toContain('7 cards');
    expect(strip).toContain('Trump ♠');
    const chips = screen.getByRole('group', { name: 'Your bid' });
    expect(within(chips).getAllByRole('button').map((b) => b.textContent)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
    expect(within(chips).getAllByRole('button').some((b) => (b as HTMLButtonElement).disabled)).toBe(false);
    fireEvent.click(within(chips).getByRole('button', { name: 'Bid 2' }));
    expect(sendRules).toHaveBeenLastCalledWith({ type: 'bid', amount: 2 });
    expect(guide()).toMatch(/how many of the 7 tricks will you win/);
    cleanup();

    // The room refuses passing and the dealer's hook number.
    for (const s of ['s1', 's2', 's3']) expect(g.send(s, { type: 'bid', amount: 2 })).toBeNull();
    expect(g.send('s4', { type: 'pass' })).not.toBeNull();
    expect(g.send('s4', { type: 'bid', amount: 1 })).toMatch(/dealer can't bid 1/);

    show(g.as('s4'), 's4');
    const dealer = screen.getByRole('group', { name: 'Your bid' });
    expect(within(dealer).getByRole('button', { name: "Can't bid 1" })).toHaveProperty('disabled', true);
    expect(within(dealer).getByRole('button', { name: 'Bid 0' })).toHaveProperty('disabled', false);
    expect(dealer.textContent).toContain('Not 1: the others bid 6, and 6 + 1 = 7 cards. Someone has to miss.');
    expect(guide()).toMatch(/You deal, so you bid last\. Tap a number \(not 1\)/);
    // Others' tiles: their bids.
    expect(screen.getAllByText('bid 2 · won 0')).toHaveLength(3);
    cleanup();

    show(g.as('s2'), 's2');
    expect(screen.queryByRole('group', { name: 'Your bid' })).toBeNull();
    expect(guide()).toMatch(/Bidding: waiting for Dev/);
  });

  it('round end: the summary shows who made their bid; Scores opens the sheet; the next round has a new trump and fewer cards', () => {
    const g = game({ rounds: 'down', maxCards: 3 });
    for (const [s, n] of [['s1', 1], ['s2', 0], ['s3', 1], ['s4', 0]] as const) expect(g.send(s, { type: 'bid', amount: n })).toBeNull();
    show(g.as('s1'), 's1');
    expect(screen.getByText(/You: /).textContent).toContain('bid 1 · won 0 · 0 pts');
    cleanup();
    // Mounted before the round ends, so the summary pops up when it does.
    const view = () => g.as('s1');
    const { rerender } = render(<Table def={view().snapshot!.def} snapshot={view().snapshot!} viewer="s1" send={vi.fn()} sendRules={vi.fn()} log={view().log} coach={false} />);
    g.playRound();
    rerender(<Table def={view().snapshot!.def} snapshot={view().snapshot!} viewer="s1" send={vi.fn()} sendRules={vi.fn()} log={view().log} coach={false} />);
    const snap = view().snapshot!;
    const sheet = snap.rules!.bids!.history[0]!;
    const summary = screen.getByRole('dialog', { name: 'Round result' });
    expect(summary.textContent).toContain('Round 1 done');
    for (const r of sheet.results) expect(summary.textContent).toContain(r.points ? `✓ +${r.points}` : '✗ 0');
    expect(summary.textContent).toContain('Next: round 2 of 3, 2 cards, trump ♦');
    fireEvent.click(within(summary).getByRole('button', { name: 'Next round' }));
    expect(screen.queryByRole('dialog', { name: 'Round result' })).toBeNull();
    expect(screen.getByRole('status', { name: 'Round' }).textContent).toMatch(/Round 2 of 3.*2 cards.*Trump ♦/);

    fireEvent.click(screen.getByRole('button', { name: 'Scores' }));
    const board = screen.getByRole('dialog', { name: 'Scores' });
    expect(board.textContent).toContain('Scores after 1 of 3 rounds');
    const total = within(board).getByText('Total').closest('tr')!;
    expect([...total.querySelectorAll('td')].slice(1).map((td) => Number(td.textContent))).toEqual(sheet.results.map((r) => r.points));
  });

  it('blind round: your card stays face down until every bid is in', () => {
    const g = game({ rounds: 'taash', maxCards: 1 }); // 1 card, then a blind 1-card round
    for (const s of ['s1', 's2', 's3']) g.send(s, { type: 'bid', amount: 0 });
    g.send('s4', { type: 'bid', amount: 0 });
    g.playRound();
    show(g.as('s2'), 's2');
    expect(screen.getByRole('status', { name: 'Round' }).textContent).toContain('Blind round: bid before you look');
    const hand = screen.getByRole('region', { name: 'your hand' });
    expect(hand.querySelector('svg[role="img"]')?.getAttribute('aria-label') ?? '').not.toMatch(/[♠♥♦♣]/);
    cleanup();
    for (const s of ['s2', 's3', 's4']) g.send(s, { type: 'bid', amount: 0 });
    g.send('s1', { type: 'bid', amount: 0 });
    show(g.as('s2'), 's2');
    expect(screen.getByRole('region', { name: 'your hand' }).querySelector('svg[role="img"]')?.getAttribute('aria-label')).toMatch(/[♠♥♦♣]/);
  });

  it('final standings: everyone by total, the winner named, the whole score sheet', () => {
    const g = game({ rounds: 'down', maxCards: 1 });
    for (const s of ['s1', 's2', 's3']) g.send(s, { type: 'bid', amount: 0 });
    g.send('s4', { type: 'bid', amount: 0 });
    g.playRound();
    const v = g.as('s1');
    expect(v.snapshot!.phase).toBe('ended');
    render(<FinalStandings snap={v.snapshot!} viewer="s1" b={v.snapshot!.rules!.bids!} />);
    const winners = v.snapshot!.rules!.winners;
    expect(winners).toHaveLength(3); // three bid 0 and took none: 10 each
    const list = screen.getAllByRole('listitem');
    expect(list.map((li) => li.textContent)).toEqual(expect.arrayContaining([expect.stringMatching(/^1st.*10 pts$/), expect.stringMatching(/^4th.*0 pts$/)]));
    expect(screen.getByText(/share the win/)).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Score sheet' }).textContent).toContain('Total');
  });
});
