import type { GameDef, RulesView, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, cardsAt, handZone, stepSeat, turnOrder } from '../eval';
import type { BidsDef, TrickContract } from './contract';

// ---- exact bids (Judgement / Kachuful): bid tricks → play → score → next deal, for `byRound` rounds ----

/** Rounds in the game: the length of the deal's `byRound` list (1 without one). */
const roundsOf = (def: GameDef) => def.setup.reduce((n, s) => ('deal' in s && s.deal.byRound ? Math.max(n, s.deal.byRound.length) : n), 1);

/** The one bid `seat` may not make: the dealer, last to bid, can't make the bids add up to the cards (the hook rule). */
export function hookBan(b: Pick<NonNullable<RulesView['bids']>, 'bids' | 'cards' | 'spades'>, dealer: SeatId | null, seat: SeatId): number | null {
  if (seat !== dealer || b.spades) return null;
  const n = b.cards - Object.entries(b.bids).reduce((t, [s, v]) => (s === seat ? t : t + v), 0);
  return n >= 0 && n <= b.cards ? n : null;
}

/** `taash`: made 0/1 = 10, made n = 10n; missed bid 0 = -5, missed 1 = -10, missed n = -10n. `tenPlusBid`: made = 10 + bid, missed = 0. */
export const bidPoints = (scoring: BidsDef['scoring'], bid: number, won: number) =>
  scoring === 'tenPlusBid' ? (bid === won ? 10 + bid : 0) : bid === won ? (bid <= 1 ? 10 : 10 * bid) : bid === 0 ? -5 : -10 * bid;

export function startBids(run: Run, def: BidsDef) {
  const { rs, state } = run;
  // shortcut: Spades has no fixed number of rounds; one more than now keeps the machine dealing until score() names winners.
  if (def.spades) rs.rounds = rs.round + 1;
  rs.rounds ??= roundsOf(run.def);
  rs.phase = 'bid';
  const order = turnOrder(state);
  const spades = def.spades && { target: def.spades.target, teams: [0, 1].map((t) => order.filter((_, i) => i % 2 === t)) };
  rs.bids = { cards: cardsAt(state, { zone: handZone(run.def), seat: rs.dealer! }).length, blind: !!def.blindLast && rs.round === rs.rounds, bids: {}, won: {}, ...(spades ? { spades } : {}) };
  run.flow.turnTo(stepSeat(state, { ...rs, dir: 1 }, rs.dealer!, 1));
}

/** Record a bid; the dealer's is the last, then the seat after the dealer leads. */
function placeBid(run: Run, seat: SeatId, amount: number) {
  const { rs } = run;
  rs.bids!.bids[seat] = amount;
  run.log.push(`${seat} bid ${amount}`);
  if (seat === rs.dealer) {
    rs.phase = 'idle';
    return run.flow.firstLead();
  }
  run.flow.turnTo(stepSeat(run.state, { ...rs, dir: 1 }, seat, 1));
}

export const bids: TrickContract = {
  name: 'bids',
  owns: (rs) => !!rs.bids,
  allowed: (state, _rs, seat) => (state.turn === seat ? [{ type: 'bid' }] : []),
  intent(run, seat, ri) {
    if (ri.type !== 'bid') return undefined;
    const { rs } = run;
    const b = rs.bids!;
    if (ri.amount > b.cards) return `bid 0 to ${b.cards}`;
    if (ri.amount === hookBan(b, rs.dealer, seat)) return `the dealer can't bid ${ri.amount}: the bids would add up to ${b.cards}`;
    placeBid(run, seat, ri.amount);
    return null;
  },
  /** Round end: each seat's points for the round. */
  score(run, p) {
    const b = run.rs.bids!;
    if (b.spades) return spadesScore(run, b.spades);
    const scoring = p.pattern === 'trick' ? p.bids?.scoring : undefined;
    const results = turnOrder(run.state).map((seat) => {
      const bid = b.bids[seat] ?? 0;
      const won = b.won[seat] ?? 0;
      return { seat, bid, won, points: bidPoints(scoring, bid, won) };
    });
    run.flow.recordRound(results, { cards: b.cards });
  },
  timeout(run) {
    const { rs } = run;
    if (rs.phase !== 'bid') return false;
    const turn = run.state.turn!;
    const amount = hookBan(rs.bids!, rs.dealer, turn) === 0 ? 1 : 0;
    run.log.push(`time ran out for ${turn}: bid ${amount}`);
    placeBid(run, turn, amount);
    return true;
  },
};

type Team = SeatId[];
type Results = NonNullable<RulesState['history']>[number]['results'];

/** A team's round: its bid (nil bids don't add), tricks, nil bonuses and bags (tricks over a made bid). */
function teamRound(team: Team, results: Results) {
  const of = (s: SeatId) => results.find((r) => r.seat === s);
  const bid = team.reduce((n, s) => n + (of(s)?.bid ?? 0), 0);
  const won = team.reduce((n, s) => n + (of(s)?.won ?? 0), 0);
  const nil = team.reduce((n, s) => n + (of(s)?.bid === 0 ? ((of(s)?.won ?? 0) === 0 ? NIL : -NIL) : 0), 0);
  return { points: (won >= bid ? 10 * bid + (won - bid) : -10 * bid) + nil, bags: won >= bid ? won - bid : 0 };
}
const NIL = 100;
/** Bags that cost 100 points. */
const BAGS = 10;

/** Spades: both partners score the team's points; every 10th bag costs 100. Past the target the higher total wins. */
function spadesScore(run: Run, sp: NonNullable<NonNullable<RulesView['bids']>['spades']>) {
  const { rs } = run;
  const b = rs.bids!;
  const order = turnOrder(run.state);
  const results: Results = order.map((seat) => ({ seat, bid: b.bids[seat] ?? 0, won: b.won[seat] ?? 0, points: 0 }));
  const past = rs.history ?? [];
  for (const team of sp.teams) {
    const bagsBefore = past.reduce((n, h) => n + teamRound(team, h.results).bags, 0);
    const now = teamRound(team, results);
    const penalty = -NIL * (Math.floor((bagsBefore + now.bags) / BAGS) - Math.floor(bagsBefore / BAGS));
    for (const r of results) if (team.includes(r.seat)) r.points = now.points + penalty;
  }
  run.flow.recordRound(results, { cards: b.cards });
  const total = (s: SeatId) => (rs.history ?? []).reduce((n, h) => n + (h.results.find((r) => r.seat === s)?.points ?? 0), 0);
  if (!order.some((s) => total(s) >= sp.target)) return;
  const best = Math.max(...order.map(total));
  rs.gameWinners = rs.winners = order.filter((s) => total(s) === best);
}
