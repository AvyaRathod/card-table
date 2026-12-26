import { type CardId, type Event, type RulesIntent, type RulesView, type SeatId, parseCardId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- speed: two players race, no turns, to play 20 cards each onto two piles, one higher or lower than the top card ----

/** The one zone: its shuffle is the deal (and each new pair of stuck piles). The cards themselves live in the rules state. */
const DECK = 'deck';
export const SPEED_HAND = 5;
/** Each player's own cards: the hand and the personal pile. */
const OWN = 20;
/** Cards in each stuck pile at the start. */
const STUCK = 6;
/** The beat before new cards are turned up when nobody can play (and before the first two). */
export const SPEED_FLIP_SECONDS = 3;
/** Someone could play but nobody has for this long: new cards come anyway. */
export const SPEED_IDLE_SECONDS = 20;

type Speed = NonNullable<RulesState['speed']>;

const ORDER = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
/** One rank higher or lower; the ace connects king and 2. */
export function speedFits(card: CardId, on: CardId): boolean {
  const gap = Math.abs(ORDER.indexOf(parseCardId(card).rank) - ORDER.indexOf(parseCardId(on).rank));
  return gap === 1 || gap === ORDER.length - 1;
}

const canPlay = (g: Speed, seat: SeatId) => g.hands[seat]!.some((c) => c && g.piles.some((p) => p && speedFits(c, p.card)));

/** The table changed: play on, or count down to new cards if nobody can. */
function settle(g: Speed) {
  g.n += 1;
  g.step = g.order.some((s) => canPlay(g, s)) ? 'play' : 'flip';
}

/** Turn up the next card of each stuck pile; with none left, everything under the two top cards is shuffled first. */
function flip(run: Run) {
  const g = run.rs.speed!;
  if (!g.stuck[0].length) {
    g.shuffling = 'refill';
    run.log.push('the stuck piles ran out: the played cards are shuffled into two new ones');
    return emit(run, { type: 'shuffle', zone: { zone: DECK } });
  }
  g.piles.forEach((p, i) => {
    if (p) g.under.push(p.card);
    g.piles[i] = { card: g.stuck[i]!.pop()!, by: null };
  });
  settle(g);
}

function onShuffle(run: Run, ids: CardId[]) {
  const g = run.rs.speed!;
  const refill = g.shuffling === 'refill';
  g.shuffling = null;
  if (!refill) {
    const deck = [...ids];
    for (const s of g.order) {
      g.hands[s] = deck.splice(0, SPEED_HAND);
      g.draw[s] = deck.splice(0, OWN - SPEED_HAND);
    }
    g.stuck = [deck.splice(0, STUCK), deck.splice(0, STUCK)];
    return; // the first two are turned up after a short count, so both phones are ready
  }
  const under = new Set(g.under);
  const mixed = ids.filter((id) => under.has(id));
  const half = mixed.length >> 1;
  g.stuck = [mixed.splice(0, half), mixed.splice(0, half)];
  g.under = mixed; // an odd card stays under
  flip(run);
}

function finish(run: Run, winner: SeatId) {
  run.rs.speed!.step = 'over';
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

function speedEvent(run: Run, e: Event) {
  const g = run.rs.speed!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK && g.shuffling) return onShuffle(run, e.cards.map((c) => c.id));
  if (e.kind !== 'seatRemoved' || !g.order.includes(e.seat)) return;
  g.order = g.order.filter((s) => s !== e.seat);
  finish(run, g.order[0]!);
}

/** Plays land in the order they arrive. `on` is the card the player saw: if another one lies there now, they were beaten to it. */
function speedIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const g = run.rs.speed!;
  if (ri.type !== 'speed') return `you can't ${ri.type} in Speed`;
  const hand = g.hands[seat]!;
  const slot = hand.indexOf(ri.card);
  if (slot < 0) return 'that card is not in your hand';
  const top = g.piles[ri.pile];
  if (!top || top.card !== ri.on) return 'beaten to it';
  if (!speedFits(ri.card, top.card)) return 'play a card one higher or one lower';
  g.under.push(top.card);
  g.piles[ri.pile] = { card: ri.card, by: seat };
  hand[slot] = g.draw[seat]!.pop() ?? null;
  if (hand.every((c) => !c)) finish(run, seat);
  else settle(g);
  return null;
}

/** Hands go to their owners only; the personal and stuck piles to nobody, as counts. */
function speedView({ hands, draw, stuck, under: _u, shuffling: _s, ...pub }: Speed): Pick<RulesView, 'speed' | 'slots'> {
  const left = Object.fromEntries(pub.order.map((s) => [s, (hands[s] ?? []).filter(Boolean).length + (draw[s] ?? []).length]));
  return { speed: { ...pub, left, stuck: stuck[0].length }, slots: hands };
}

export const speed: PartyPattern<'speed'> = {
  name: 'speed',
  zones: [DECK],
  owns: (rs) => !!rs.speed,
  moveHint: 'tap a card to play it',
  start(run) {
    run.rs.phase = 'play';
    run.rs.speed = { step: 'flip', order: turnOrder(run.state), n: 0, piles: [null, null], hands: {}, draw: {}, stuck: [[], []], under: [], shuffling: 'deal' };
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
  },
  allowed: (_state, rs, seat) => (rs.speed!.order.includes(seat) ? [{ type: 'speed' }] : []),
  event: speedEvent,
  intent: speedIntent,
  view: (rs) => speedView(rs.speed!),
  // Its own clock, whatever the turn timer says: there are no turns, and the game must always go on.
  deadline({ speed: g }) {
    return g!.step === 'over' ? NO_CLOCK : { key: `speed:${g!.n}`, seconds: g!.step === 'flip' ? SPEED_FLIP_SECONDS : SPEED_IDLE_SECONDS };
  },
  timeout(run) {
    const g = run.rs.speed!;
    if (g.step !== 'over' && !g.shuffling) flip(run);
  },
};
