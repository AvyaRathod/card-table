import { type CardId, type Event, type RulesIntent, type RulesView, type SeatId, parseCardId } from '@cardtable/schema';
import { strength } from '../cards';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- boom (Go Boom): match the hand's starting card by suit or number, or draw until you can; the first empty hand wins ----

/** The one zone: its shuffle is the deal. The cards themselves live in the rules state. */
const DECK = 'deck';
/** Seconds a finished hand stays on the table before the next one starts. */
const WON_SECONDS = 3;

type Boom = NonNullable<RulesState['boom']>;

/** May this card be played on this starting card? (None yet: any card may start.) */
export function boomFits(id: CardId, start: CardId | null): boolean {
  if (!start) return true;
  const [a, b] = [parseCardId(id), parseCardId(start)];
  return a.suit === b.suit || a.rank === b.rank;
}

/** Everyone after `seat`, in turn order. */
const following = (b: Boom, seat: SeatId) => {
  const i = b.order.indexOf(seat);
  return [...b.order.slice(i + 1), ...b.order.slice(0, i)];
};
const canPlay = (b: Boom, seat: SeatId) => b.hands[seat]!.some((c) => boomFits(c, b.start));

/** Who has played the highest card of the starting suit (nobody, if the only one who did has left). */
function findBest(run: Run) {
  const b = run.rs.boom!;
  const suit = b.start && parseCardId(b.start).suit;
  const power = (p: Boom['played'][number]) => strength(run.def, parseCardId(p.card).rank);
  b.best = b.played.filter((p) => parseCardId(p.card).suit === suit).sort((x, y) => power(y) - power(x))[0]?.seat ?? null;
}

function giveTurn(run: Run, seat: SeatId) {
  const b = run.rs.boom!;
  b.turn = seat;
  b.tick += 1;
  run.giveTurn(seat);
}

function finish(run: Run, winner: SeatId) {
  const b = run.rs.boom!;
  Object.assign(b, { step: 'over', turn: null, todo: [] });
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

/** The next player who can do something in this hand; when everyone has had their turn, its winner is up to start the next. */
function next(run: Run) {
  const b = run.rs.boom!;
  for (let seat = b.todo.shift(); seat; seat = b.todo.shift()) {
    if (b.draw.length || canPlay(b, seat)) return giveTurn(run, seat);
    skip(run, seat);
  }
  b.step = 'won';
  giveTurn(run, b.best ?? b.played[0]?.seat ?? b.order[0]!);
}

function skip(run: Run, seat: SeatId) {
  run.rs.boom!.skipped.push(seat);
  run.log.push(`the draw pile is empty: ${seat} is skipped`);
}

function play(run: Run, seat: SeatId, card: CardId) {
  const b = run.rs.boom!;
  b.hands[seat] = b.hands[seat]!.filter((c) => c !== card);
  if (!b.start) {
    b.start = card;
    b.todo = following(b, seat);
  }
  b.played.push({ seat, card });
  findBest(run);
  return b.hands[seat]!.length ? next(run) : finish(run, seat);
}

/** Draws until a card fits. The pile ran out first: the turn is skipped. */
function draw(run: Run, seat: SeatId) {
  const b = run.rs.boom!;
  while (b.draw.length && !canPlay(b, seat)) {
    b.hands[seat]!.push(b.draw.pop()!);
    b.drew[seat] = (b.drew[seat] ?? 0) + 1;
  }
  if (canPlay(b, seat)) return;
  skip(run, seat);
  next(run);
}

function boomEvent(run: Run, e: Event) {
  const b = run.rs.boom!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK && !b.turn && b.step === 'play') {
    b.draw = e.cards.map((c) => c.id);
    const size = b.order.length === 2 ? 10 : 7;
    b.hands = Object.fromEntries(b.order.map((s) => [s, b.draw.splice(-size)]));
    return giveTurn(run, b.order[0]!);
  }
  if (e.kind !== 'seatRemoved' || !b.order.includes(e.seat) || b.step === 'over') return;
  const after = following(b, e.seat)[0]!;
  const stays = (s: SeatId) => s !== e.seat;
  b.order = b.order.filter(stays);
  b.todo = b.todo.filter(stays);
  b.skipped = b.skipped.filter(stays);
  b.played = b.played.filter((p) => stays(p.seat)); // the starting card stays the one to match
  delete b.hands[e.seat];
  delete b.drew[e.seat];
  if (b.order.length < 2) return finish(run, after);
  if (b.step === 'play') findBest(run);
  if (b.turn !== e.seat) return;
  if (b.step === 'play' && b.start) return next(run);
  b.best = null;
  giveTurn(run, after);
}

function boomIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const b = run.rs.boom!;
  if (ri.type !== 'boom') return `you can't ${ri.type} in Go Boom`;
  if (ri.act === 'draw') {
    if (canPlay(b, seat)) return 'you have a card that fits: play it';
    draw(run, seat);
    return null;
  }
  if (!ri.card || !b.hands[seat]!.includes(ri.card)) return 'pick one of your cards';
  if (!boomFits(ri.card, b.start)) return 'that card has neither the suit nor the number of the starting card';
  play(run, seat, ri.card);
  return null;
}

/** The finished hand has been seen: the next one starts. In a turn, time ran out: the first card that fits is played, after drawing if need be. */
function boomTimeout(run: Run) {
  const b = run.rs.boom!;
  if (b.step === 'won') {
    Object.assign(b, { step: 'play', start: null, played: [], best: null, skipped: [], drew: {}, tick: b.tick + 1 });
    return;
  }
  const seat = b.turn;
  if (b.step !== 'play' || !seat) return;
  run.log.push(`time ran out for ${seat}`);
  if (!canPlay(b, seat)) draw(run, seat);
  const card = b.turn === seat && b.step === 'play' && b.hands[seat]!.find((c) => boomFits(c, b.start));
  if (card) play(run, seat, card);
}

function boomView({ hands, draw: pile, todo: _, ...pub }: Boom): Pick<RulesView, 'boom' | 'hands'> {
  return { boom: { ...pub, counts: Object.fromEntries(Object.entries(hands).map(([s, h]) => [s, h.length])), stock: pile.length }, hands };
}

export const boom: PartyPattern<'boom'> = {
  name: 'boom',
  zones: [DECK],
  owns: (rs) => !!rs.boom,
  moveHint: 'tap the cards',
  start(run) {
    run.rs.phase = 'play';
    run.rs.boom = { step: 'play', order: turnOrder(run.state), turn: null, tick: 0, start: null, played: [], best: null, skipped: [], drew: {}, hands: {}, draw: [], todo: [] };
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
  },
  allowed: (_state, rs, seat) => (rs.boom!.step === 'play' && rs.boom!.turn === seat ? [{ type: 'boom' }] : []),
  event: boomEvent,
  intent: boomIntent,
  view: (rs) => boomView(rs.boom!),
  deadline(rs, turnSeconds) {
    const b = rs.boom!;
    const seconds = b.step === 'won' ? WON_SECONDS : b.step === 'play' ? turnSeconds : null;
    return seconds ? { key: `boom:${b.tick}`, seconds } : NO_CLOCK;
  },
  timeout: boomTimeout,
};
