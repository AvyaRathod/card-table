import { type CardId, type Event, type RulesIntent, type RulesView, type SeatId, type Suit, parseCardId } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- scat (31): three cards each, one suit counts; take and discard, or knock; the lowest hand loses a life ----

/** The one zone: its shuffle is each round's deal (and each new stock). The cards themselves live in the rules state. */
const DECK = 'deck';
const HAND = 3;
const BEST = 31;
const TRIPLE = 30.5;
/** How long the hands stay on show before the next round, unless the host moves on sooner. */
export const SCAT_REVEAL_SECONDS = 15;

type Scat = NonNullable<RulesState['scat']>;

/** Ace 11, king, queen and jack 10, the rest face value. */
export function scatPoints(id: CardId): number {
  const { rank } = parseCardId(id);
  return rank === 'A' ? 11 : 'KQJ'.includes(rank) ? 10 : Number(rank);
}

/** `keep` = the three cards to hold, `counts` = the ones that score, `suit` = theirs (null: three of a kind). */
export type ScatBest = { score: number; suit: Suit | null; counts: CardId[]; keep: CardId[] };

/** What a hand is worth: its best suit, or 30½ for three of a kind. Of four cards, the best three. */
export function scatBest(cards: readonly CardId[]): ScatBest {
  if (cards.length > HAND) return cards.map((c) => scatBest(cards.filter((x) => x !== c))).reduce((a, b) => (b.score > a.score ? b : a));
  const keep = [...cards];
  if (keep.length === HAND && new Set(keep.map((c) => parseCardId(c).rank)).size === 1) return { score: TRIPLE, suit: null, counts: keep, keep };
  return (['S', 'H', 'D', 'C'] as const)
    .map((suit) => {
      const counts = keep.filter((c) => parseCardId(c).suit === suit);
      return { score: counts.reduce((n, c) => n + scatPoints(c), 0), suit, counts, keep };
    })
    .reduce((a, b) => (b.score > a.score ? b : a));
}

/** Still in the game: has a life. */
const alive = (g: Scat) => g.order.filter((s) => g.lives[s]! > 0);
/** Everyone still in after `seat`, in turn order. */
const following = (g: Scat, seat: SeatId) => {
  const i = g.order.indexOf(seat);
  return [...g.order.slice(i + 1), ...g.order.slice(0, i)].filter((s) => g.lives[s]! > 0);
};

const shuffle = (run: Run, why: 'deal' | 'refill') => {
  run.rs.scat!.shuffling = why;
  emit(run, { type: 'shuffle', zone: { zone: DECK } });
};

function onShuffle(run: Run, ids: CardId[]) {
  const g = run.rs.scat!;
  const why = g.shuffling;
  g.shuffling = null;
  if (why === 'refill') {
    const rest = new Set(g.pile.slice(0, -1));
    g.draw = ids.filter((id) => rest.has(id));
    g.pile = [g.pile.at(-1)!];
    return;
  }
  const deck = [...ids];
  g.hands = Object.fromEntries(alive(g).map((s) => [s, deck.splice(-HAND)]));
  g.pile = [deck.pop()!];
  g.draw = deck;
  g.step = 'play';
  if (alive(g).some((s) => scatBest(g.hands[s]!).score === BEST)) return reveal(run);
  giveTurn(run, g.starter);
}

function giveTurn(run: Run, seat: SeatId) {
  const g = run.rs.scat!;
  Object.assign(g, { turn: seat, turns: g.turns + 1, taken: null });
  // The stock ran out: the discard pile, but its top card, is the new one.
  if (!g.draw.length) {
    shuffle(run, 'refill');
    run.log.push('the stock ran out: the discard pile is shuffled into a new one');
  }
  run.giveTurn(seat);
}

/** After a turn: the next player, or the next one owed a last turn; none left = everyone shows. */
function next(run: Run, after: SeatId) {
  const g = run.rs.scat!;
  const to = g.knocker ? g.left.shift() : after;
  return to ? giveTurn(run, to) : reveal(run);
}

/** Every hand is shown; the lowest loses a life (all tied: nobody does). */
function reveal(run: Run) {
  const g = run.rs.scat!;
  const score = Object.fromEntries(alive(g).map((s) => [s, scatBest(g.hands[s]!).score]));
  const low = Math.min(...Object.values(score));
  const lowest = alive(g).filter((s) => score[s] === low);
  const lost = lowest.length === alive(g).length ? [] : lowest;
  Object.assign(g, { step: 'reveal', turn: null, taken: null, left: [], shown: { hands: g.hands, won: alive(g).filter((s) => score[s] === BEST), lost } });
  for (const s of lost) if (!--g.lives[s]!) g.out[s] = run.rs.round;
  run.log.push(lost.length ? `${lost.join(', ')} lost a life with ${low}` : 'all tied: nobody loses a life');
  if (alive(g).length < 2) finish(run);
}

function finish(run: Run) {
  const g = run.rs.scat!;
  Object.assign(g, { step: 'over', turn: null, taken: null, left: [] });
  run.rs.winners = run.rs.gameWinners = alive(g);
  run.rs.phase = 'over';
  run.log.push(`game over: ${run.rs.winners.join(', ')} won`);
  emit(run, { type: 'end' });
}

function nextRound(run: Run) {
  const g = run.rs.scat!;
  run.rs.round += 1;
  Object.assign(g, { step: 'deal', starter: following(g, g.starter)[0]!, knocker: null, last: null, shown: null, hands: {}, draw: [], pile: [] });
  shuffle(run, 'deal');
}

/** Puts `card` on the discard pile and ends the turn: a 31 shows at once. */
function discard(run: Run, seat: SeatId, card: CardId) {
  const g = run.rs.scat!;
  g.hands[seat] = g.hands[seat]!.filter((c) => c !== card);
  g.pile.push(card);
  g.last = { n: (g.last?.n ?? 0) + 1, seat, took: null, out: card };
  if (scatBest(g.hands[seat]!).score === BEST) return reveal(run);
  next(run, following(g, seat)[0]!);
}

function scatEvent(run: Run, e: Event) {
  const g = run.rs.scat!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK && g.shuffling) return onShuffle(run, e.cards.map((c) => c.id));
  if (e.kind !== 'seatRemoved' || !g.order.includes(e.seat) || g.step === 'over') return;
  const gone = e.seat;
  const after = following(g, gone)[0];
  // The next round still starts with whoever sat after them.
  if (g.starter === gone) g.starter = g.order.at(g.order.indexOf(gone) - 1)!;
  g.order = g.order.filter((s) => s !== gone);
  g.left = g.left.filter((s) => s !== gone);
  g.pile.unshift(...(g.hands[gone] ?? [])); // under the discard pile, back in play at the next refill
  for (const all of [g.hands, g.lives, g.out]) delete all[gone];
  if (g.shown) g.shown = { hands: g.hands, won: g.shown.won.filter((s) => s !== gone), lost: g.shown.lost.filter((s) => s !== gone) };
  if (g.last?.seat === gone) g.last = null;
  if (alive(g).length < 2) return finish(run);
  if (g.turn === gone) next(run, after!);
}

function scatIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const g = run.rs.scat!;
  if (ri.type === 'nextRound') {
    nextRound(run);
    return null;
  }
  if (ri.type !== 'scat') return `you can't ${ri.type} in Scat`;
  if (g.shuffling) return 'shuffling…';
  const hand = g.hands[seat]!;
  if (ri.act === 'discard') {
    if (!g.taken) return 'take a card first';
    if (!ri.card || !hand.includes(ri.card)) return 'pick one of your cards';
    discard(run, seat, ri.card);
    return null;
  }
  if (g.taken) return 'discard a card first';
  if (ri.act === 'knock') {
    if (g.knocker) return 'someone has already knocked';
    g.knocker = seat;
    g.left = following(g, seat);
    run.log.push(`${seat} knocked: one last turn for everyone else`);
    next(run, seat);
    return null;
  }
  const from = ri.act === 'draw' ? 'stock' : 'discard';
  const card = (from === 'stock' ? g.draw : g.pile).pop();
  if (!card) return 'that pile is empty';
  hand.push(card);
  g.taken = from;
  g.last = { n: (g.last?.n ?? 0) + 1, seat, took: from === 'discard' ? card : null, out: null };
  // The card that makes 31 ends the round: the spare one goes by itself.
  const best = scatBest(hand);
  if (best.score === BEST) discard(run, seat, hand.find((c) => !best.keep.includes(c))!);
  return null;
}

/** Time ran out: the card just taken goes on the discard pile, or the top of the stock does; or the next round starts. */
function scatTimeout(run: Run) {
  const g = run.rs.scat!;
  if (g.shuffling) return;
  if (g.step === 'reveal') return nextRound(run);
  if (g.step !== 'play' || !g.turn) return;
  run.log.push(`time ran out for ${g.turn}`);
  discard(run, g.turn, g.taken ? g.hands[g.turn]!.at(-1)! : g.draw.pop()!);
}

function scatView({ hands, draw, pile, shuffling: _, ...pub }: Scat): Pick<RulesView, 'scat' | 'hands'> {
  return { scat: { ...pub, stock: draw.length, discard: pile.at(-1) ?? null }, hands };
}

export const scat: PartyPattern<'scat'> = {
  name: 'scat',
  zones: [DECK],
  owns: (rs) => !!rs.scat,
  moveHint: 'tap a pile or one of your cards',
  start(run, p) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.scat = {
      step: 'deal', max: p.lives, order, lives: Object.fromEntries(order.map((s) => [s, p.lives])), out: {}, starter: order[0]!, turn: null, turns: 0,
      taken: null, knocker: null, left: [], last: null, shown: null, hands: {}, draw: [], pile: [], shuffling: null,
    };
    shuffle(run, 'deal');
  },
  allowed(state, rs, seat) {
    const g = rs.scat!;
    if (g.step === 'reveal') return isGm(state, seat) ? [{ type: 'nextRound' }] : [];
    return g.step === 'play' && g.turn === seat ? [{ type: 'scat' }] : [];
  },
  event: scatEvent,
  intent: scatIntent,
  view: (rs) => scatView(rs.scat!),
  deadline(rs, turnSeconds) {
    const g = rs.scat!;
    if (g.step === 'reveal') return { key: `scat:show:${rs.round}`, seconds: SCAT_REVEAL_SECONDS };
    return turnSeconds && g.step === 'play' ? { key: `scat:${g.turns}`, seconds: turnSeconds } : NO_CLOCK;
  },
  timeout: scatTimeout,
};
