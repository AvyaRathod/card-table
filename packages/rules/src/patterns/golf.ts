import { type CardId, type Event, type RulesIntent, type RulesView, type SeatId, parseCardId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- golf: six face-down cards in a 3×2 grid; every turn a new card replaces one of them; lowest total wins ----

/** The one zone: its shuffle is the deal (and each new stock). The cards themselves live in the rules state. */
const DECK = 'deck';
/** Cards in a grid: slots 0–2 are the top row, 3–5 the bottom, so a column is `i` and `i + COLS`. */
const COLS = 3;
export const GOLF_CARDS = COLS * 2;
/** Cards everyone turns up before play. */
export const GOLF_FLIPS = 2;

type Golf = NonNullable<RulesState['golf']>;

/** King 0, two −2, ace 1, 3–10 face value, jack and queen 10. */
export function golfPoints(id: CardId): number {
  const { rank } = parseCardId(id);
  if (rank === 'K') return 0;
  if (rank === '2') return -2;
  if (rank === 'A') return 1;
  return rank === 'J' || rank === 'Q' ? 10 : Number(rank);
}

/** The columns whose two cards have the same rank: worth 0. A face-down card (null) matches nothing. */
export const golfPairs = (cards: readonly (CardId | null)[]): number[] =>
  Array.from({ length: COLS }, (_, i) => i).filter((i) => {
    const [a, b] = [cards[i], cards[i + COLS]];
    return !!a && !!b && parseCardId(a).rank === parseCardId(b).rank;
  });

/** What the face-up cards of a grid add up to. */
export function golfScore(cards: readonly (CardId | null)[]): number {
  const pairs = golfPairs(cards);
  return cards.reduce((n, id, i) => n + (id && !pairs.includes(i % COLS) ? golfPoints(id) : 0), 0);
}

const flipped = (g: Golf, seat: SeatId) => (g.hands[seat] ?? []).filter((c) => c.up).length;

function onShuffle(g: Golf, ids: CardId[]) {
  if (g.shuffling === 'deal') {
    const deck = [...ids];
    g.hands = Object.fromEntries(g.order.map((s) => [s, deck.splice(-GOLF_CARDS).map((card) => ({ card, up: false }))]));
    g.pile = [deck.pop()!];
    g.draw = deck;
  } else {
    const rest = new Set(g.pile.slice(0, -1));
    g.draw = ids.filter((id) => rest.has(id));
    g.pile = [g.pile.at(-1)!];
  }
  g.shuffling = null;
}

function giveTurn(run: Run, seat: SeatId) {
  const g = run.rs.golf!;
  g.turn = seat;
  g.turns += 1;
  // The stock ran out: the discard pile, but its top card, is the new one.
  if (!g.draw.length && g.pile.length > 1) {
    g.shuffling = 'refill';
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
    run.log.push('the stock ran out: the discard pile is shuffled into a new one');
  }
  run.giveTurn(seat);
}

/** Everyone has turned up two cards: the first player starts. */
function startPlay(run: Run) {
  const g = run.rs.golf!;
  if (g.step !== 'flip' || g.shuffling || g.order.some((s) => flipped(g, s) < GOLF_FLIPS)) return;
  g.step = 'play';
  giveTurn(run, g.order[0]!);
}

/** Every card turns up; the lowest total wins (ties share). */
function finish(run: Run) {
  const g = run.rs.golf!;
  for (const hand of Object.values(g.hands)) for (const c of hand) c.up = true;
  Object.assign(g, { step: 'over', turn: null, drawn: null, left: [] });
  const sum = (s: SeatId) => golfScore((g.hands[s] ?? []).map((c) => c.card));
  const low = Math.min(...g.order.map(sum));
  run.rs.winners = run.rs.gameWinners = g.order.filter((s) => sum(s) === low);
  run.rs.phase = 'over';
  run.log.push(`game over: ${run.rs.winners.join(', ')} won with ${low}`);
  emit(run, { type: 'end' });
}

/** The turn after `seat`'s. `after` = who follows them round the table. */
function next(run: Run, after: SeatId) {
  const g = run.rs.golf!;
  const to = g.closer ? g.left.shift() : after;
  return to ? giveTurn(run, to) : finish(run);
}

/** Everyone after `seat`, in turn order. */
const following = (g: Golf, seat: SeatId) => {
  const i = g.order.indexOf(seat);
  return [...g.order.slice(i + 1), ...g.order.slice(0, i)];
};

function endTurn(run: Run, seat: SeatId) {
  const g = run.rs.golf!;
  if (!g.closer && flipped(g, seat) === GOLF_CARDS) {
    g.closer = seat;
    g.left = following(g, seat);
    run.log.push(`${seat} has every card up: one last turn for everyone else`);
  }
  next(run, following(g, seat)[0]!);
}

function golfEvent(run: Run, e: Event) {
  const g = run.rs.golf!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK && g.shuffling) onShuffle(g, e.cards.map((c) => c.id));
  if (e.kind !== 'seatRemoved' || !g.order.includes(e.seat) || g.step === 'over') return;
  const after = following(g, e.seat)[0];
  g.order = g.order.filter((s) => s !== e.seat);
  g.left = g.left.filter((s) => s !== e.seat);
  g.pile.unshift(...(g.hands[e.seat] ?? []).map((c) => c.card)); // under the discard pile, back in play at the next refill
  delete g.hands[e.seat];
  if (g.last?.seat === e.seat) g.last = null;
  if (g.order.length < 2) return finish(run);
  if (g.step === 'flip') return startPlay(run);
  if (g.turn !== e.seat) return;
  if (g.drawn) g.pile.push(g.drawn.card);
  g.drawn = null;
  next(run, after!);
}

function golfIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const g = run.rs.golf!;
  if (ri.type !== 'golf') return `you can't ${ri.type} in Golf`;
  if (g.shuffling) return 'shuffling…';
  const spot = g.hands[seat]?.[ri.slot ?? -1];
  switch (ri.act) {
    case 'flip':
      if (g.step !== 'flip' || flipped(g, seat) >= GOLF_FLIPS) return 'you have turned up your two cards';
      if (!spot || spot.up) return 'pick a face-down card';
      spot.up = true;
      startPlay(run);
      return null;
    case 'draw':
    case 'take': {
      if (g.step !== 'play') return 'everyone turns up two cards first';
      if (g.drawn) return 'put the card you took in your grid';
      const card = (ri.act === 'draw' ? g.draw : g.pile).pop();
      if (!card) return 'that pile is empty';
      g.drawn = { card, from: ri.act === 'draw' ? 'stock' : 'discard' };
      return null;
    }
    case 'place': {
      if (!g.drawn) return 'take a card first';
      if (!spot) return 'pick one of your cards';
      g.last = { seat, slot: ri.slot!, card: g.drawn.card, out: spot.card };
      g.pile.push(spot.card);
      Object.assign(spot, { card: g.drawn.card, up: true });
      g.drawn = null;
      endTurn(run, seat);
      return null;
    }
  }
}

/** Time ran out: cards still to be turned up are; a turn passes, and a card already taken goes on the discard pile. */
function golfTimeout(run: Run) {
  const g = run.rs.golf!;
  if (g.shuffling) return;
  if (g.step === 'flip') {
    for (const s of g.order) for (const c of g.hands[s]!) if (!c.up && flipped(g, s) < GOLF_FLIPS) c.up = true;
    return startPlay(run);
  }
  if (g.step !== 'play' || !g.turn) return;
  if (g.drawn) g.pile.push(g.drawn.card);
  g.drawn = null;
  run.log.push(`time ran out for ${g.turn}`);
  endTurn(run, g.turn);
}

/** Face-down cards are null for everyone, their owner too. The card just taken is public: it always ends up face up. */
function golfView({ hands, draw, pile, shuffling: _, ...pub }: Golf): Pick<RulesView, 'golf'> {
  return { golf: { ...pub, grids: Object.fromEntries(Object.entries(hands).map(([s, h]) => [s, h.map((c) => (c.up ? c.card : null))])), stock: draw.length, discard: pile.at(-1) ?? null } };
}

export const golf: PartyPattern<'golf'> = {
  name: 'golf',
  zones: [DECK],
  owns: (rs) => !!rs.golf,
  moveHint: 'tap the cards',
  start(run) {
    run.rs.phase = 'play';
    run.rs.golf = { step: 'flip', order: turnOrder(run.state), turn: null, turns: 0, drawn: null, closer: null, left: [], last: null, hands: {}, draw: [], pile: [], shuffling: 'deal' };
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
  },
  allowed(_state, rs, seat) {
    const g = rs.golf!;
    const may = g.step === 'flip' ? g.order.includes(seat) && flipped(g, seat) < GOLF_FLIPS : g.step === 'play' && g.turn === seat;
    return may ? [{ type: 'golf' }] : [];
  },
  event: golfEvent,
  intent: golfIntent,
  view: (rs) => golfView(rs.golf!),
  deadline(rs, turnSeconds) {
    const g = rs.golf!;
    return turnSeconds && g.step !== 'over' ? { key: `golf:${g.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  timeout: golfTimeout,
};
