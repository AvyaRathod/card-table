import { type CardId, type Event, type RulesIntent, type RulesView, type SeatId, parseCardId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- elevens: play a card, take the face-up cards that make 11 with it; most cards wins ----

/** The one zone: its shuffle is the deal. The cards themselves live in the rules state. */
const DECK = 'deck';
/** Cards in a hand, and face up in a new centre. */
const DEAL = 4;
const TOTAL = 11;

type Elevens = NonNullable<RulesState['elevens']>;
type Centre = readonly (CardId | null)[];

const rankOf = (id: CardId) => parseCardId(id).rank;
/** What a number card adds; 0 = a jack, queen or king. */
const valueOf = (id: CardId) => (rankOf(id) === 'A' ? 1 : Number(rankOf(id)) || 0);
const needsMatch = (id: CardId) => rankOf(id) === 'Q' || rankOf(id) === 'K';
const cardsIn = (centre: Centre) => centre.filter((c) => c !== null);

/** Every way `card` can take cards from the centre: none = it takes nothing. */
export function elevensTakes(centre: Centre, card: CardId): CardId[][] {
  const cards = cardsIn(centre);
  if (rankOf(card) === 'J') return cards.length ? [cards] : [];
  if (needsMatch(card)) return cards.filter((c) => rankOf(c) === rankOf(card)).map((c) => [c]);
  const numbers = cards.filter(valueOf);
  const ways = (from: number, left: number): CardId[][] =>
    left === 0 ? [[]] : numbers.flatMap((c, i) => (i >= from && valueOf(c) <= left ? ways(i + 1, left - valueOf(c)).map((w) => [c, ...w]) : []));
  return ways(0, TOTAL - valueOf(card)).sort((a, b) => a.length - b.length);
}

/** A queen or king with no match in the centre can't be played, unless the whole hand is like that. */
export function elevensLocked(centre: Centre, hand: readonly CardId[], card: CardId): boolean {
  const stuck = (c: CardId) => needsMatch(c) && !elevensTakes(centre, c).length;
  return stuck(card) && !hand.every(stuck);
}

const take = (g: Elevens, n: number) => (n ? g.draw.splice(-n).reverse() : []);

function onDeal(run: Run, ids: CardId[]) {
  const g = run.rs.elevens!;
  g.draw = ids;
  for (const s of g.order) g.hands[s] = take(g, DEAL);
  g.centre = take(g, DEAL);
  g.step = 'play';
  giveTurn(run, g.order[0]!);
}

function giveTurn(run: Run, seat: SeatId) {
  const g = run.rs.elevens!;
  g.turn = seat;
  g.turns += 1;
  run.giveTurn(seat);
}

/** Most cards wins; ties share. */
function finish(run: Run) {
  const g = run.rs.elevens!;
  Object.assign(g, { step: 'over', turn: null });
  const most = Math.max(...g.order.map((s) => g.won[s]!.length));
  run.rs.winners = run.rs.gameWinners = g.order.filter((s) => g.won[s]!.length === most);
  run.rs.phase = 'over';
  run.log.push(`game over: ${run.rs.winners.join(', ')} won with ${most} cards`);
  emit(run, { type: 'end' });
}

/** `seat` plays next. When every hand is empty, first deal the same number to everyone, or end the game. */
function next(run: Run, seat: SeatId) {
  const g = run.rs.elevens!;
  if (g.order.every((s) => !g.hands[s]!.length)) {
    const each = Math.min(DEAL, Math.floor(g.draw.length / g.order.length));
    if (!each) return finish(run);
    for (const s of g.order) g.hands[s] = take(g, each);
  }
  giveTurn(run, seat);
}

/** The seat after `seat` in turn order. */
const after = (g: Elevens, seat: SeatId) => g.order[(g.order.indexOf(seat) + 1) % g.order.length]!;

/** Plays a card already checked: it takes `took`, or stays in the first gap of the centre. */
function play(run: Run, seat: SeatId, card: CardId, took: CardId[]) {
  const g = run.rs.elevens!;
  g.hands[seat] = g.hands[seat]!.filter((c) => c !== card);
  if (took.length) {
    g.won[seat]!.push(card, ...took);
    g.centre = g.centre.map((c) => (c && took.includes(c) ? null : c));
    if (!cardsIn(g.centre).length) g.centre = take(g, DEAL);
  } else {
    const gap = g.centre.indexOf(null);
    g.centre[gap < 0 ? g.centre.length : gap] = card;
  }
  g.last = { seat, card, took };
  next(run, after(g, seat));
}

function elevensEvent(run: Run, e: Event) {
  const g = run.rs.elevens!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK && g.step === 'deal') onDeal(run, e.cards.map((c) => c.id));
  if (e.kind !== 'seatRemoved' || !g.order.includes(e.seat) || g.step === 'over') return;
  const following = after(g, e.seat);
  g.order = g.order.filter((s) => s !== e.seat);
  // Their hand and what they collected leave the game.
  delete g.hands[e.seat];
  delete g.won[e.seat];
  if (g.last?.seat === e.seat) g.last = null;
  if (g.order.length < 2) return finish(run);
  if (g.turn === e.seat) next(run, following);
}

function elevensIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const g = run.rs.elevens!;
  if (ri.type !== 'elevens') return `you can't ${ri.type} in Elevens`;
  const hand = g.hands[seat]!;
  if (!hand.includes(ri.card)) return 'pick a card from your hand';
  if (elevensLocked(g.centre, hand, ri.card)) return `a ${rankOf(ri.card) === 'Q' ? 'queen can only take a queen' : 'king can only take a king'}, and there is none in the centre`;
  const ways = elevensTakes(g.centre, ri.card);
  const way = ways.length ? ways.find((w) => w.length === ri.take.length && w.every((c) => ri.take.includes(c))) : [];
  if (!way || (!ways.length && ri.take.length)) return 'that card can’t take those';
  play(run, seat, ri.card, way);
  return null;
}

/** Time ran out: the first card that may be played, taking the first way it can. */
function elevensTimeout(run: Run) {
  const g = run.rs.elevens!;
  if (g.step !== 'play' || !g.turn) return;
  const hand = g.hands[g.turn]!;
  const card = hand.find((c) => !elevensLocked(g.centre, hand, c))!;
  run.log.push(`time ran out for ${g.turn}`);
  play(run, g.turn, card, elevensTakes(g.centre, card)[0] ?? []);
}

const counts = (piles: Record<SeatId, CardId[]>) => Object.fromEntries(Object.entries(piles).map(([s, cards]) => [s, cards.length]));

function elevensView({ hands, draw, won, ...pub }: Elevens): Pick<RulesView, 'elevens' | 'hands'> {
  return { elevens: { ...pub, held: counts(hands), won: counts(won), stock: draw.length }, hands };
}

export const elevens: PartyPattern<'elevens'> = {
  name: 'elevens',
  zones: [DECK],
  owns: (rs) => !!rs.elevens,
  moveHint: 'tap a card in your hand',
  start(run) {
    const order = turnOrder(run.state);
    const none = () => Object.fromEntries(order.map((s) => [s, []]));
    run.rs.phase = 'play';
    run.rs.elevens = { step: 'deal', order, turn: null, turns: 0, centre: [], last: null, hands: none(), won: none(), draw: [] };
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
  },
  allowed: (_state, rs, seat) => (rs.elevens!.step === 'play' && rs.elevens!.turn === seat ? [{ type: 'elevens' }] : []),
  event: elevensEvent,
  intent: elevensIntent,
  view: (rs) => elevensView(rs.elevens!),
  deadline(rs, turnSeconds) {
    const g = rs.elevens!;
    return turnSeconds && g.step === 'play' ? { key: `elevens:${g.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  timeout: elevensTimeout,
};
