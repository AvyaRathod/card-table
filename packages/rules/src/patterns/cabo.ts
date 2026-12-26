import { type CardId, type Event, type RulesIntent, type RulesView, type SeatId, parseCardId } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, turnOrder } from '../eval';
import { type Allowed, type Deadline, NO_CLOCK, type PartyPattern, type Pattern } from './contract';

// ---- cabo: remember your face-down cards, swap high ones for low ones, call Cabo when you think you are lowest ----

/** The one zone: its crypto shuffle is the deal (and each new draw pile). The cards themselves live in the rules state. */
const DECK = 'deck';

type Cabo = NonNullable<RulesState['cabo']>;
type Def = Extract<Pattern, { pattern: 'cabo' }>;
type Spot = { seat: SeatId; slot: number };
type Ri = Extract<RulesIntent, { type: 'cabo' }>;

/** A caller who isn't lowest adds this; kamikaze gives everyone else this. */
export const CABO_PENALTY = 5;
export const CABO_KAMIKAZE = 50;

/** Points: A 1, 2–10 face, J 11, Q 12, the red kings 0, the black kings 13 (the Cabo deck's 0–13, on a standard deck). */
export function caboValue(id: CardId): number {
  const { rank, suit } = parseCardId(id);
  if (rank === 'A') return 1;
  if (rank === 'J') return 11;
  if (rank === 'Q') return 12;
  if (rank === 'K') return suit === 'H' || suit === 'D' ? 0 : 13;
  return Number(rank);
}

/** The action a card has when drawn from the draw pile and discarded: 7–8 peek, 9–10 spy, 11–12 (J, Q) swap. */
export function caboAction(id: CardId): 'peek' | 'spy' | 'swap' | null {
  const v = caboValue(id);
  return v === 7 || v === 8 ? 'peek' : v === 9 || v === 10 ? 'spy' : v === 11 || v === 12 ? 'swap' : null;
}

const key = (s: Spot) => `${s.seat}:${s.slot}`;
const spotOf = (k: string): Spot => {
  const i = k.lastIndexOf(':');
  return { seat: k.slice(0, i), slot: Number(k.slice(i + 1)) };
};
const cardAt = (c: Cabo, s: Spot) => c.hands[s.seat]?.[s.slot] ?? null;
const sumOf = (cards: (CardId | null)[]) => cards.reduce((n, id) => n + (id ? caboValue(id) : 0), 0);
const nextAfter = (c: Cabo, seat: SeatId) => c.order[(c.order.indexOf(seat) + 1) % c.order.length] ?? null;

/** Everyone forgets `spot` (its card changed), except what `except` saw go in. */
function forget(c: Cabo, spot: Spot) {
  for (const k of Object.values(c.known)) delete k[key(spot)];
}
function learn(c: Cabo, seats: readonly SeatId[], spot: Spot) {
  const card = cardAt(c, spot);
  if (card) for (const s of seats) (c.known[s] ??= {})[key(spot)] = card;
}

function startCabo(run: Run, p: Def) {
  const order = turnOrder(run.state);
  run.rs.phase = 'play';
  run.rs.cabo = {
    step: 'peek', round: 1, cards: p.cards, target: p.target, easy: p.easy, order, turn: null, turns: 0, stage: 'start', from: null,
    taken: null, action: null, ready: [], caller: null, last: null, scores: Object.fromEntries(order.map((s) => [s, 0])), result: null,
    hands: {}, draw: [], pile: [], drawn: null, known: {}, glimpse: {}, shuffling: 'deal', starter: order[0] ?? null,
  };
  emit(run, { type: 'shuffle', zone: { zone: DECK } });
}

/** The shuffle came back: deal `cards` each round the table and turn one up, or make the discard (but its top) the new draw pile. */
function onShuffle(run: Run, ids: CardId[]) {
  const c = run.rs.cabo!;
  if (c.shuffling === 'deal') {
    const deck = [...ids];
    c.hands = Object.fromEntries(c.order.map((s) => [s, [] as (CardId | null)[]]));
    for (let i = 0; i < c.cards; i++) for (const s of c.order) c.hands[s]!.push(deck.pop()!);
    c.pile = [deck.pop()!];
    c.draw = deck;
    run.log.push(`round ${c.round}: everyone looks at ${c.cards / 2} of their cards`);
  } else if (c.shuffling === 'refill') {
    const top = c.pile.at(-1)!;
    const rest = new Set(c.pile.slice(0, -1));
    c.draw = ids.filter((id) => rest.has(id));
    c.pile = [top];
    run.log.push('the draw pile ran out: the discard pile is shuffled into a new one');
  }
  c.shuffling = null;
}

function caboEvent(run: Run, e: Event) {
  const c = run.rs.cabo!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK && c.shuffling) onShuffle(run, e.cards.map((x) => x.id));
  if (e.kind === 'seatRemoved' && c.order.includes(e.seat) && c.step !== 'over') {
    const wasTurn = c.turn === e.seat;
    const after = nextAfter(c, e.seat);
    c.order = c.order.filter((s) => s !== e.seat);
    c.ready = c.ready.filter((s) => s !== e.seat);
    for (const card of c.hands[e.seat] ?? []) if (card) c.pile.splice(-1, 0, card); // under the top card
    delete c.hands[e.seat];
    for (const k of Object.values(c.known)) for (const at of Object.keys(k)) if (spotOf(at).seat === e.seat) delete k[at];
    delete c.known[e.seat];
    delete c.glimpse[e.seat];
    if (c.caller === e.seat) c.caller = null;
    run.log.push(`${e.seat} left the game`);
    if (c.order.length < 2) return finish(run);
    if (c.step === 'peek') return allReady(run);
    if (c.step === 'play' && wasTurn) {
      if (c.drawn) c.pile.push(c.drawn);
      Object.assign(c, { drawn: null, from: null, taken: null, action: null, stage: 'start', turns: c.turns + 1 });
      if (c.caller && after === c.caller) return reveal(run);
      c.turn = after && c.order.includes(after) ? after : (c.order[0] ?? null);
    }
  }
}

/** Everyone has looked: the round's first player starts. */
function allReady(run: Run) {
  const c = run.rs.cabo!;
  if (c.step !== 'peek' || c.shuffling || !c.order.every((s) => c.ready.includes(s))) return;
  c.glimpse = {};
  Object.assign(c, { step: 'play', turn: c.starter && c.order.includes(c.starter) ? c.starter : c.order[0]!, stage: 'start', turns: c.turns + 1 });
}

/** The turn is over: the draw pile refills if it ran out, then the next player (back at the caller: the round ends). */
function endTurn(run: Run, seat: SeatId) {
  const c = run.rs.cabo!;
  Object.assign(c, { drawn: null, from: null, taken: null, action: null, stage: 'start', turns: c.turns + 1 });
  // What you looked at stays up for you until your next move; everyone else's goes.
  c.glimpse = c.glimpse[seat] ? { [seat]: c.glimpse[seat] } : {};
  if (!c.draw.length && c.pile.length > 1) {
    c.shuffling = 'refill';
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
  }
  const next = nextAfter(c, seat)!;
  if (c.caller && next === c.caller) return reveal(run);
  c.turn = next;
}

const isKamikaze = (cards: (CardId | null)[]) => {
  const v = cards.filter((x): x is CardId => !!x).map(caboValue).sort((a, b) => a - b);
  return v.length === 4 && v[0] === 12 && v[1] === 12 && v[2] === 13 && v[3] === 13;
};

/**
 * Every card turns up. Lowest scores 0 (a tie: the caller wins it if tied, else every tied player scores 0); everyone
 * else scores their hand, and a caller who wasn't lowest adds 5. Kamikaze (Q Q and both black kings) beats all of it:
 * 0 for them, 50 for everyone else. A total of exactly the target drops to half; past it the game is over.
 */
function reveal(run: Run) {
  const c = run.rs.cabo!;
  const sums = Object.fromEntries(c.order.map((s) => [s, sumOf(c.hands[s] ?? [])]));
  const kamikaze = c.order.find((s) => isKamikaze(c.hands[s] ?? [])) ?? null;
  const points: Record<SeatId, number> = {};
  let winner: SeatId | null;
  if (kamikaze) {
    for (const s of c.order) points[s] = s === kamikaze ? 0 : CABO_KAMIKAZE;
    winner = kamikaze;
  } else {
    const low = Math.min(...c.order.map((s) => sums[s]!));
    const lowest = c.order.filter((s) => sums[s] === low);
    const callerWins = !!c.caller && lowest.includes(c.caller);
    for (const s of c.order) {
      const wins = callerWins ? s === c.caller : lowest.includes(s);
      points[s] = wins ? 0 : sums[s]! + (s === c.caller ? CABO_PENALTY : 0);
    }
    // The next round's first player: the winner; a tie goes to the lowest total so far, then the first of them.
    winner = callerWins ? c.caller : lowest.reduce((a, b) => (c.scores[b]! < c.scores[a]! ? b : a));
  }
  const halved: SeatId[] = [];
  for (const s of c.order) {
    c.scores[s] = (c.scores[s] ?? 0) + points[s]!;
    if (c.scores[s] === c.target) {
      c.scores[s] = Math.floor(c.target / 2);
      halved.push(s);
    }
  }
  c.result = { round: c.round, hands: Object.fromEntries(c.order.map((s) => [s, [...(c.hands[s] ?? [])]])), sums, points, caller: c.caller, kamikaze, winner, halved };
  Object.assign(c, { turn: null, stage: 'start', drawn: null, from: null, taken: null, action: null, glimpse: {}, starter: winner });
  run.log.push(kamikaze ? `${kamikaze} pulls off a kamikaze!` : `round ${c.round} over: ${winner} wins it`);
  if (c.order.some((s) => c.scores[s]! > c.target)) return finish(run);
  c.step = 'reveal';
}

/** The game is over: the lowest total wins (ties share). */
function finish(run: Run) {
  const c = run.rs.cabo!;
  const low = Math.min(...c.order.map((s) => c.scores[s] ?? 0));
  run.rs.winners = run.rs.gameWinners = c.order.filter((s) => (c.scores[s] ?? 0) === low);
  Object.assign(c, { step: 'over', turn: null });
  run.rs.phase = 'over';
  run.log.push(`game over: ${run.rs.winners.join(', ')} win${run.rs.winners.length === 1 ? 's' : ''} with ${low}`);
  emit(run, { type: 'end' });
}

function newRound(run: Run) {
  const c = run.rs.cabo!;
  Object.assign(c, {
    step: 'peek', round: c.round + 1, turn: null, stage: 'start', from: null, taken: null, action: null, ready: [], caller: null, last: null,
    hands: {}, draw: [], pile: [], drawn: null, known: {}, glimpse: {}, result: null, shuffling: 'deal',
  });
  run.rs.round = c.round;
  emit(run, { type: 'shuffle', zone: { zone: DECK } });
}

/** Your own place that holds a card. */
const own = (c: Cabo, seat: SeatId, slot: number | undefined) => slot !== undefined && !!c.hands[seat]?.[slot];

function look(run: Run, seat: SeatId, ri: Ri): string | null {
  const c = run.rs.cabo!;
  const spot = { seat: ri.seat ?? seat, slot: ri.slot ?? -1 };
  if (!cardAt(c, spot)) return 'pick a card';
  if (c.step === 'peek') {
    if (spot.seat !== seat) return 'look at your own cards';
    const mine = (c.glimpse[seat] ??= []);
    if (mine.some((g) => g.slot === spot.slot)) return null;
    if (mine.length >= c.cards / 2) return `you may look at ${c.cards / 2} cards`;
    mine.push({ ...spot, card: cardAt(c, spot)! });
    learn(c, [seat], spot);
    return null;
  }
  if (c.stage !== 'action' || (c.action !== 'peek' && c.action !== 'spy')) return 'draw first';
  if (c.action === 'peek' && spot.seat !== seat) return 'peek at one of your own cards';
  if (c.action === 'spy' && spot.seat === seat) return "spy on another player's card";
  c.glimpse[seat] = [{ ...spot, card: cardAt(c, spot)! }];
  learn(c, [seat], spot);
  c.last = { seat, kind: c.action, at: [spot], card: null, shown: [] };
  endTurn(run, seat);
  return null;
}

function keep(run: Run, seat: SeatId, slots: number[]): string | null {
  const c = run.rs.cabo!;
  const drawn = c.drawn!;
  if (new Set(slots).size !== slots.length || !slots.every((s) => own(c, seat, s))) return 'pick your own cards';
  const at = slots.map((slot) => ({ seat, slot }));
  const old = at.map((s) => cardAt(c, s)!);
  const v = caboValue(old[0]!);
  if (old.some((x) => caboValue(x) !== v)) {
    // Not a match: the cards are shown to everyone and stay; the drawn card goes on the discard and the turn is lost.
    for (const s of at) learn(c, c.order, s);
    c.pile.push(drawn);
    c.last = { seat, kind: 'miss', at, card: drawn, shown: old };
    run.log.push(`${seat}'s match failed`);
    return endTurn(run, seat), null;
  }
  const hand = c.hands[seat]!;
  for (const s of at) {
    forget(c, s);
    hand[s.slot] = null;
  }
  hand[slots[0]!] = drawn;
  // You saw what went in; a card from the discard everyone saw.
  learn(c, c.from === 'discard' ? c.order : [seat], at[0]!);
  c.pile.push(...old);
  c.last = { seat, kind: slots.length > 1 ? 'match' : 'replace', at, card: old.at(-1)!, shown: slots.length > 1 ? old : [] };
  return endTurn(run, seat), null;
}

function swap(run: Run, seat: SeatId, ri: Ri): string | null {
  const c = run.rs.cabo!;
  if (c.stage !== 'action' || c.action !== 'swap') return 'draw first';
  const mine = { seat, slot: ri.slot ?? -1 };
  const theirs = { seat: ri.seat ?? '', slot: ri.other ?? -1 };
  if (!cardAt(c, mine)) return 'pick one of your cards';
  if (theirs.seat === seat || !cardAt(c, theirs)) return "pick another player's card";
  const a = cardAt(c, mine)!;
  c.hands[seat]![mine.slot] = cardAt(c, theirs);
  c.hands[theirs.seat]![theirs.slot] = a;
  // Nobody looks, but anyone who knew either card now knows where it went.
  for (const k of Object.values(c.known)) {
    const [x, y] = [k[key(mine)], k[key(theirs)]];
    delete k[key(mine)];
    delete k[key(theirs)];
    if (x) k[key(theirs)] = x;
    if (y) k[key(mine)] = y;
  }
  c.last = { seat, kind: 'swap', at: [mine, theirs], card: null, shown: [] };
  return endTurn(run, seat), null;
}

function caboIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const c = run.rs.cabo!;
  if (ri.type !== 'cabo') return `you can't ${ri.type} in Cabo`;
  if (c.shuffling) return 'shuffling…';
  if (c.glimpse[seat] && c.step === 'play') delete c.glimpse[seat];
  switch (ri.act) {
    case 'next':
      if (c.step !== 'reveal') return 'the round is not over';
      return newRound(run), null;
    case 'look':
      if (c.step === 'peek') return c.ready.includes(seat) ? 'you are ready' : look(run, seat, ri);
      break;
    case 'ready':
      if (c.step !== 'peek') return 'nothing to get ready for';
      if ((c.glimpse[seat]?.length ?? 0) < Math.min(c.cards / 2, c.hands[seat]?.length ?? 0)) return `look at ${c.cards / 2} of your cards first`;
      if (!c.ready.includes(seat)) c.ready.push(seat);
      delete c.glimpse[seat];
      return allReady(run), null;
  }
  if (c.step !== 'play' || c.turn !== seat) return 'not your turn';
  switch (ri.act) {
    case 'draw':
    case 'take': {
      if (c.stage !== 'start') return 'you already drew';
      const pile = ri.act === 'draw' ? c.draw : c.pile;
      if (!pile.length) return ri.act === 'draw' ? 'the draw pile is empty' : 'the discard pile is empty';
      c.drawn = pile.pop()!;
      Object.assign(c, { stage: 'drawn', from: ri.act === 'draw' ? 'draw' : 'discard', taken: ri.act === 'take' ? c.drawn : null });
      c.last = { seat, kind: ri.act, at: [], card: ri.act === 'take' ? c.drawn : null, shown: [] };
      return null;
    }
    case 'keep':
      if (c.stage !== 'drawn') return 'draw first';
      return keep(run, seat, ri.slots ?? (ri.slot !== undefined ? [ri.slot] : []));
    case 'discard':
    case 'use': {
      if (c.stage !== 'drawn') return 'draw first';
      if (c.from === 'discard') return 'a card from the discard pile must be kept';
      const action = caboAction(c.drawn!);
      if (ri.act === 'use' && !action) return 'only a 7 to a queen has an action';
      c.pile.push(c.drawn!);
      c.last = { seat, kind: 'discard', at: [], card: c.drawn, shown: [] };
      c.drawn = null;
      if (ri.act === 'discard') return endTurn(run, seat), null;
      Object.assign(c, { stage: 'action', action });
      return null;
    }
    case 'look':
      return look(run, seat, ri);
    case 'swap':
      return swap(run, seat, ri);
    case 'skip':
      if (c.stage !== 'action') return 'nothing to skip';
      c.last = { seat, kind: 'skip', at: [], card: null, shown: [] };
      return endTurn(run, seat), null;
    case 'call':
      if (c.stage !== 'start') return 'call Cabo instead of drawing';
      if (c.caller) return `${c.caller} already called Cabo`;
      c.caller = seat;
      c.last = { seat, kind: 'cabo', at: [], card: null, shown: [] };
      run.log.push(`${seat} calls Cabo! Everyone else gets one more turn`);
      return endTurn(run, seat), null;
  }
  return 'not now';
}

/** Time ran out: looking at the start ends for everyone; a turn ends (a drawn card is discarded, a taken one goes back). */
function caboTimeout(run: Run) {
  const c = run.rs.cabo;
  if (!c || c.shuffling) return;
  if (c.step === 'peek') {
    c.ready = [...c.order];
    return allReady(run);
  }
  if (c.step === 'reveal') return newRound(run);
  if (c.step !== 'play' || !c.turn) return;
  const seat = c.turn;
  if (c.drawn) c.pile.push(c.drawn);
  c.last = { seat, kind: 'timeout', at: [], card: c.drawn && c.from === 'draw' ? c.drawn : null, shown: [] };
  run.log.push(`time ran out for ${seat}`);
  endTurn(run, seat);
}

function caboAllowed(state: Parameters<PartyPattern<'cabo'>['allowed']>[0], c: Cabo, seat: SeatId): Allowed[] {
  const yes: Allowed[] = [{ type: 'cabo' }];
  if (c.step === 'peek') return c.order.includes(seat) && !c.ready.includes(seat) ? yes : [];
  if (c.step === 'play') return c.turn === seat ? yes : [];
  if (c.step === 'reveal') return isGm(state, seat) ? yes : [];
  return [];
}

function caboDeadline(rs: RulesState, turnSeconds: number | null): Deadline {
  const c = rs.cabo;
  if (!c || !turnSeconds) return NO_CLOCK;
  if (c.step === 'peek') return { key: `cabo:${c.round}:peek`, seconds: Math.max(30, turnSeconds) };
  if (c.step === 'play') return { key: `cabo:${c.round}:${c.turns}`, seconds: turnSeconds };
  return NO_CLOCK;
}

function caboView(c: Cabo): Pick<RulesView, 'cabo' | 'caboMine'> {
  const { hands, draw, pile, drawn, known, glimpse, shuffling: _s, starter: _st, ...pub } = c;
  const mine: NonNullable<RulesView['caboMine']> = {};
  for (const s of c.order)
    mine[s] = {
      drawn: c.turn === s ? drawn : null,
      glimpse: glimpse[s] ?? [],
      known: c.easy ? Object.entries(known[s] ?? {}).map(([k, card]) => ({ ...spotOf(k), card })) : [],
    };
  return {
    cabo: {
      ...pub,
      slots: Object.fromEntries(Object.entries(hands).map(([s, h]) => [s, h.map((x) => !!x)])),
      discard: pile.at(-1) ?? null,
      piles: { draw: draw.length, discard: pile.length },
    },
    caboMine: mine,
  };
}

export const cabo: PartyPattern<'cabo'> = {
  name: 'cabo',
  zones: [DECK],
  owns: (rs) => !!rs.cabo,
  moveHint: 'tap the cards and buttons',
  start: startCabo,
  allowed: (state, rs, seat) => caboAllowed(state, rs.cabo!, seat),
  event: caboEvent,
  intent: caboIntent,
  view: (rs) => caboView(rs.cabo!),
  deadline: caboDeadline,
  timeout: caboTimeout,
};
