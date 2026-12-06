import type { CardId, SeatId } from '@cardtable/schema';
import { strength } from '../cards';
import { type Run, cardsAt, emit, handZone, turnOrder } from '../eval';
import type { HeartsDef, TrickContract } from './contract';

// ---- Hearts: pass 3 cards (left, right, across, none, repeating) → tricks → score (negative) → next deal, until
// someone reaches -target. Leading the 2♣ and not leading hearts until broken are the game's legal rules. ----

const DIRS = ['left', 'right', 'across', 'none'] as const;
const STEP = { left: 1, right: -1, across: 2 } as const;
/** Hearts in a round (13) + the Q♠ (13). */
const MOON = 26;

/** A new deal: where the cards go this round; no passing every 4th round (then play starts at once). */
export function startHearts(run: Run, def: HeartsDef): boolean {
  const { rs } = run;
  // shortcut: no fixed number of rounds; one more than now keeps the machine dealing until score() names winners.
  rs.rounds = rs.round + 1;
  const pass = DIRS[(rs.round - 1) % DIRS.length]!;
  rs.hearts = { target: def.target, pass, passed: [], chosen: {}, received: {} };
  if (pass === 'none') return false;
  rs.phase = 'bid';
  return true;
}

/** Everyone has chosen: the cards change hands together, then the 2♣ leads. */
function exchange(run: Run) {
  const h = run.rs.hearts!;
  const order = turnOrder(run.state);
  const hand = handZone(run.def);
  const step = STEP[h.pass as keyof typeof STEP];
  for (const [i, s] of order.entries()) {
    const to = order[(((i + step) % order.length) + order.length) % order.length]!;
    const ids = h.chosen[s] ?? [];
    const held = run.state.zones[`${hand}@${s}`]?.cards ?? [];
    emit(run, { type: 'move', from: { zone: hand, seat: s }, to: { zone: hand, seat: to }, cards: { at: ids.map((id) => held.findIndex((c) => c.id === id)) }, faceUp: false });
    h.received[to] = ids;
  }
  h.chosen = {};
  run.rs.phase = 'idle';
  run.log.push(`cards passed ${h.pass}`);
  run.flow.firstLead();
}

function choose(run: Run, seat: SeatId, ids: CardId[]) {
  const h = run.rs.hearts!;
  h.chosen[seat] = ids;
  h.passed = [...h.passed, seat];
  if (turnOrder(run.state).every((s) => h.passed.includes(s))) exchange(run);
}

export const hearts: TrickContract = {
  name: 'hearts',
  owns: (rs) => !!rs.hearts,
  allowed: (state, rs, seat) => (rs.phase === 'bid' && turnOrder(state).includes(seat) && !rs.hearts!.passed.includes(seat) ? [{ type: 'passCards' }] : []),
  intent(run, seat, ri) {
    if (ri.type !== 'passCards') return undefined;
    const held = cardsAt(run.state, { zone: handZone(run.def), seat }).map((c) => c.id);
    if (new Set(ri.cards).size !== 3 || !ri.cards.every((id) => held.includes(id))) return 'pick 3 cards from your hand';
    choose(run, seat, ri.cards);
    return null;
  },
  /** Round end: -1 a heart, -13 the Q♠; all 26 = everyone else -26. Someone at -target ends the game. */
  score(run, p) {
    const { rs, state } = run;
    const won = p.pattern === 'trick' ? p.wonZone : 'won';
    const order = turnOrder(state);
    const taken = (s: SeatId) => cardsAt(state, { zone: won, seat: s }).reduce((n, c) => n + (c.suit === 'H' ? 1 : c.suit === 'S' && c.rank === 'Q' ? 13 : 0), 0);
    const moon = order.find((s) => taken(s) === MOON);
    if (moon) run.log.push(`${moon} shot the moon`);
    run.flow.recordRound(order.map((s) => ({ seat: s, points: moon ? (s === moon ? 0 : -MOON) : -taken(s) })));
    const total = (s: SeatId) => (rs.history ?? []).reduce((n, h) => n + (h.results.find((r) => r.seat === s)?.points ?? 0), 0);
    if (!order.some((s) => total(s) <= -rs.hearts!.target)) return;
    const best = Math.max(...order.map(total));
    rs.gameWinners = rs.winners = order.filter((s) => total(s) === best);
  },
  /** Time ran out while passing: whoever hasn't chosen passes their 3 highest cards. */
  timeout(run) {
    const { rs } = run;
    if (rs.phase !== 'bid' || !rs.hearts) return false;
    for (const s of turnOrder(run.state)) {
      if (rs.hearts.passed.includes(s) || rs.phase !== 'bid') continue;
      const high = cardsAt(run.state, { zone: handZone(run.def), seat: s })
        .sort((a, b) => strength(run.def, b.rank) - strength(run.def, a.rank))
        .slice(0, 3)
        .map((c) => c.id);
      run.log.push(`time ran out for ${s}: passed their 3 highest cards`);
      choose(run, s, high);
    }
    return true;
  },
};

