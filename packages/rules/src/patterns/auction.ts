import type { Card, SeatId, Suit } from '@cardtable/schema';
import { cardValue, face, isCode, strength } from '../cards';
import { type Run, cardsAt, emit, handZone, stepSeat, turnOrder } from '../eval';
import type { AuctionDef, TrickContract } from './contract';

// ---- auction (Kaali Teeri): bid → trump → partner cards → tricks → score ----

/** How long the auction winner has for trump and partner cards together; then the timeout picks for them. */
export const PICK_SECONDS = 60;

/** Partner cards by player count when the def doesn't say: 4 → 1, 5–7 → 2, 8+ → 3. */
export const defaultPartners = (players: number) => (players <= 4 ? 1 : players <= 7 ? 2 : 3);

/** Points on every card in play (the most anyone can bid). */
function deckPoints(run: Run) {
  return Object.values(run.state.zones).reduce((n, z) => n + z.cards.reduce((m, c) => m + cardValue(run.def, face(c.id), () => false), 0), 0);
}

export function startAuction(run: Run, def: AuctionDef) {
  const { rs, state } = run;
  const order = turnOrder(state);
  rs.phase = 'bid';
  rs.auction = {
    opening: def.opening, step: def.step, max: deckPoints(run), high: null, bidder: null, passed: [],
    partnerCount: Math.min(def.partners ?? defaultPartners(order.length), Math.max(1, order.length - 3)), partnerCards: [], partners: [], spent: [],
  };
  run.flow.turnTo(stepSeat(state, { ...rs, dir: 1 }, rs.dealer!, 1));
}

function auctionPass(run: Run, seat: SeatId) {
  run.rs.auction!.passed.push(seat);
  nextBidder(run, seat);
}

/** After a bid or pass by `seat`: the next bidder still in, the winner, or (nobody bid) a lower opening and a new auction. */
function nextBidder(run: Run, seat: SeatId) {
  const { rs, state } = run;
  const a = rs.auction!;
  const left = turnOrder(state).filter((s) => !a.passed.includes(s));
  if (a.bidder && (a.high === a.max || (left.length === 1 && left[0] === a.bidder))) {
    rs.phase = 'chooseTrump';
    rs.prompt = { kind: 'chooseTrump', seat: a.bidder };
    run.log.push(`${a.bidder} won the bid at ${a.high}`);
    return run.flow.turnTo(a.bidder);
  }
  if (!left.length) {
    a.opening = Math.max(a.step, a.opening - a.step);
    a.passed = [];
    run.log.push(`nobody bid: the opening bid drops to ${a.opening}`);
    return run.flow.turnTo(stepSeat(state, { ...rs, dir: 1 }, rs.dealer!, 1));
  }
  let next = stepSeat(state, rs, seat, 1);
  while (a.passed.includes(next)) next = stepSeat(state, rs, next, 1);
  run.flow.turnTo(next);
}

/** The suit `seat` holds most of (ties: ♠ ♥ ♦ ♣). */
function longestSuit(run: Run, seat: SeatId): Suit {
  const mine = cardsAt(run.state, { zone: handZone(run.def), seat });
  return (['S', 'H', 'D', 'C'] as Suit[]).reduce((best, s) => (mine.filter((c) => c.suit === s).length > mine.filter((c) => c.suit === best).length ? s : best));
}

/** The `n` cards worth most (then highest rank, trump first, ♠ ♥ ♦ ♣) that are in the deck and that `seat` holds no copy of. */
function bestCalls(run: Run, seat: SeatId, n: number): string[] {
  const mine = cardsAt(run.state, { zone: handZone(run.def), seat });
  const all = Object.values(run.state.zones).flatMap((z) => z.cards.map((c) => face(c.id)));
  const pool = [...new Map(all.filter((c) => c.suit && !mine.some((m) => m.rank === c.rank && m.suit === c.suit)).map((c) => [`${c.rank}${c.suit}`, c])).values()];
  const suit = (c: Card) => (c.suit === run.rs.trump ? -1 : 'SHDC'.indexOf(c.suit!));
  pool.sort((a, b) => cardValue(run.def, b, () => false) - cardValue(run.def, a, () => false) || strength(run.def, b.rank) - strength(run.def, a.rank) || suit(a) - suit(b));
  return pool.slice(0, n).map((c) => `${c.rank}${c.suit}`);
}

/** Auction winner's trump: then the partner-card prompt. */
function setTrump(run: Run, seat: SeatId, suit: Suit) {
  run.rs.trump = suit;
  run.rs.phase = 'chooseTrump';
  run.rs.prompt = { kind: 'callPartners', seat };
}

/** Auction winner's partner cards: then the winner leads. */
function setPartners(run: Run, seat: SeatId, codes: string[]) {
  run.rs.auction!.partnerCards = codes;
  run.rs.prompt = null;
  run.rs.phase = 'idle';
  run.flow.turnTo(seat);
}

export const auction: TrickContract = {
  name: 'auction',
  owns: (rs) => !!rs.auction,
  allowed: (state, _rs, seat) => (state.turn === seat ? [{ type: 'bid' }, { type: 'pass' }] : []),
  intent(run, seat, ri) {
    const { rs, state, def } = run;
    const a = rs.auction!;
    switch (ri.type) {
      case 'chooseTrump':
        run.log.push(`${seat} chose trump ${ri.suit}`);
        setTrump(run, seat, ri.suit);
        return null;
      case 'bid': {
        const least = a.high === null ? a.opening : a.high + a.step;
        if (ri.amount < least) return `bid at least ${least}`;
        if (ri.amount > a.max) return `the most you can bid is ${a.max}`;
        if ((ri.amount - a.opening) % a.step) return `bids go up in steps of ${a.step}`;
        a.high = ri.amount;
        a.bidder = seat;
        nextBidder(run, seat);
        return null;
      }
      case 'callPartners': {
        const codes = [...new Set(ri.cards)];
        if (codes.length !== a.partnerCount) return `call ${a.partnerCount} different partner card${a.partnerCount > 1 ? 's' : ''}`;
        const mine = cardsAt(state, { zone: handZone(def), seat });
        if (codes.some((code) => mine.some((c) => isCode(c, code)))) return 'call cards you do not hold';
        const inPlay = Object.values(state.zones).flatMap((z) => z.cards.map((c) => face(c.id)));
        if (!codes.every((code) => inPlay.some((c) => isCode(c, code)))) return 'that card is not in this deck';
        setPartners(run, seat, codes); // the bid winner leads
        return null;
      }
      case 'pass':
        if (rs.phase !== 'bid') return undefined;
        auctionPass(run, seat);
        return null;
      default:
        return undefined;
    }
  },
  /** Round end: the bid team (bidder + revealed partners) needs MORE than the bid. Made: bidder +2×bid, partners +bid. Missed: bidder −bid, opponents +bid. */
  score(run, p) {
    const { rs, def } = run;
    const a = rs.auction!;
    if (!a.bidder || a.high === null) return;
    const won = p.pattern === 'trick' ? p.wonZone : 'won';
    const each = def.zones.find((z) => z.id === won)?.owner === 'each';
    const took = (s: SeatId) => (each ? cardsAt(run.state, { zone: won, seat: s }) : []).reduce((n, c) => n + cardValue(def, c, () => false), 0);
    const team = [a.bidder, ...a.partners];
    const others = turnOrder(run.state).filter((s) => !team.includes(s));
    const made = team.reduce((n, s) => n + took(s), 0) > a.high;
    rs.winners = made ? team : others;
    run.log.push(made ? `the bid team made ${a.high}` : `the bid team missed ${a.high}`);
    const results = turnOrder(run.state).map((seat) => ({
      seat,
      points: seat === a.bidder ? (made ? 2 * a.high! : -a.high!) : team.includes(seat) ? (made ? a.high! : 0) : made ? 0 : a.high!,
    }));
    if (rs.rounds) return run.flow.recordRound(results);
    if (!def.counters.some((c) => c.id === 'score' && c.owner === 'each')) return;
    for (const r of results) if (r.points) emit(run, { type: 'counter', counter: { counter: 'score', seat: r.seat }, delta: r.points });
  },
  clock: (rs) => (rs.auction && rs.prompt ? { key: 'pick', seconds: PICK_SECONDS } : null),
  timeout(run) {
    const { rs } = run;
    const turn = run.state.turn!;
    if (rs.prompt) {
      // PICK_SECONDS ran out: the suit they hold most of, and the best cards they don't hold.
      const seat = rs.prompt.seat;
      if (rs.prompt.kind === 'chooseTrump') setTrump(run, seat, longestSuit(run, seat));
      const codes = bestCalls(run, seat, rs.auction!.partnerCount);
      run.log.push(`time ran out for ${seat}: trump ${rs.trump}, partner card${codes.length > 1 ? 's' : ''} ${codes.join(', ')}`);
      setPartners(run, seat, codes);
      return true;
    }
    if (rs.phase !== 'bid') return false;
    run.log.push(`time ran out for ${turn}: pass`);
    auctionPass(run, turn);
    return true;
  },
};
