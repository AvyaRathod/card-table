import type { SeatId } from '@cardtable/schema';
import { strength } from '../cards';
import { type Run, cardsAt, emit, handZone, moveCards, turnOrder } from '../eval';
import type { TrickContract } from './contract';

// ---- German Whist: 13 tricks for cards (the winner takes the face-up one, the loser the next one unseen), then 13 that
// count. Fixed zones `draw` (the stock) and `up` (its turned-up card); the first one turned up names trump. ----

const DRAW = { zone: 'draw' };
const UP = { zone: 'up' };

export function startWhist(run: Run) {
  run.rs.trump = cardsAt(run.state, UP).at(-1)?.suit ?? null;
  run.rs.whist = { stage: 'collect', won: {} };
}

/** `winner` took a trick: it counts in the second half; in the first, both draw and the next card turns up. */
export function whistTrick(run: Run, winner: SeatId) {
  const w = run.rs.whist!;
  if (w.stage === 'final') {
    w.won[winner] = (w.won[winner] ?? 0) + 1;
    return;
  }
  const hand = handZone(run.def);
  moveCards(run, UP, { zone: hand, seat: winner }, 1, false);
  for (const s of turnOrder(run.state)) if (s !== winner) moveCards(run, DRAW, { zone: hand, seat: s }, 1, false);
  moveCards(run, DRAW, UP, 1, true);
  if (!cardsAt(run.state, UP).length) {
    w.stage = 'final';
    run.log.push('the stock is gone: every trick counts from here');
  }
}

export const whist: TrickContract = {
  name: 'whist',
  owns: (rs) => !!rs.whist,
  allowed: () => [], // no bidding
  intent: () => undefined,
  /** 13 tricks count, so two players can't tie. */
  score(run) {
    const won = run.rs.whist!.won;
    const order = turnOrder(run.state);
    const best = Math.max(...order.map((s) => won[s] ?? 0));
    run.rs.gameWinners = run.rs.winners = order.filter((s) => (won[s] ?? 0) === best);
  },
  /** One player can't go on alone. */
  event(run, e) {
    if (e.kind === 'seatRemoved' && turnOrder(run.state).length < 2) run.flow.endRound();
  },
  /** Time ran out: the lowest card they may play is played for them (skipping a turn would leave the hands uneven). */
  timeout(run) {
    const seat = run.state.turn;
    if (run.rs.phase !== 'play' || !seat) return false;
    const from = { zone: handZone(run.def), seat };
    const to = { zone: 'trick' };
    const rank = (c: { rank: Parameters<typeof strength>[1]; suit: string | null }) => strength(run.def, c.rank) + (c.suit === run.rs.trump ? 20 : 0);
    const low = cardsAt(run.state, from)
      .filter((c) => !run.flow.legalFailures(seat, to, [c]).length)
      .sort((a, b) => rank(a) - rank(b))[0];
    if (!low) return false;
    run.log.push(`time ran out for ${seat}: their lowest card was played`);
    emit(run, { type: 'move', from, to, cards: { ids: [low.id] } }, seat);
    return true;
  },
};
