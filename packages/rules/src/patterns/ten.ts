import { type CardId, type Event, type RulesIntent, type SeatId, parseCardId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- ten (Ten Rush): no turns; both players race to cover two open cards that match or add up to 10 ----

/** The one zone: its shuffle is the deal. The cards themselves live in the rules state. */
const DECK = 'deck';
/** Open piles in front of each player. */
const ROW = 4;
/** "3, 2, 1": before the start, and before both put a card down. */
export const TEN_COUNT_SECONDS = 3;
/** To pick a pile for the next card; then it goes on one of your own. */
export const TEN_DROP_SECONDS = 5;
/** Nobody plays though there is a pair: the count comes anyway, so nobody can freeze the game. */
const IDLE_SECONDS = 20;
/** Why a play is refused when one of its cards was just covered: the screen shows it, LiveTable stays quiet. */
export const BEATEN = 'beaten to it';

type Ten = NonNullable<RulesState['ten']>;

/** Ace 1, 2–10 as shown; J, Q and K have no number (NaN), so they add up to nothing. */
const points = (rank: string) => (rank === 'A' ? 1 : Number(rank));

/** Same value, or adding up to 10. */
export function tenPair(a: CardId, b: CardId): boolean {
  const [x, y] = [parseCardId(a).rank, parseCardId(b).rank];
  return x === y || points(x) + points(y) === 10;
}

const anyPair = (t: Ten) => t.spots.some((a, i) => t.spots.slice(i + 1).some((b) => tenPair(a.card, b.card)));

/** `seat`'s next card goes on pile `spot`. */
function put(t: Ten, seat: SeatId, spot: number) {
  t.spots[spot] = { card: t.piles[seat]!.pop()!, by: seat, under: t.spots[spot]!.card };
}

function finish(run: Run, winners: SeatId[]) {
  run.rs.ten!.step = 'over';
  run.rs.winners = run.rs.gameWinners = winners;
  run.rs.phase = 'over';
  run.log.push(`game over: ${winners.join(', ')} won`);
  emit(run, { type: 'end' });
}

/** After cards went down: someone is out, or there is a pair to race for, or it is time to count. */
function settle(run: Run) {
  const t = run.rs.ten!;
  const out = t.order.filter((s) => !t.piles[s]!.length);
  if (out.length) return finish(run, out);
  Object.assign(t, { step: anyPair(t) ? 'play' : 'count', idle: false, picks: {} });
}

/** Both cards land, in the order the piles were picked; who didn't pick gets one of their own, a different one each time. */
function land(run: Run) {
  const t = run.rs.ten!;
  t.order.forEach((s, i) => (t.picks[s] ??= i * ROW + (t.piles[s]!.length % ROW)));
  for (const [s, spot] of Object.entries(t.picks)) put(t, s, spot);
  settle(run);
}

function tenEvent(run: Run, e: Event) {
  const t = run.rs.ten!;
  if (e.kind === 'shuffled' && e.zone.zone === DECK && !t.spots.length) {
    const half = e.cards.length / t.order.length;
    t.order.forEach((s, i) => (t.piles[s] = e.cards.slice(i * half, (i + 1) * half).map((c) => c.id)));
    t.spots = t.order.flatMap((s) => t.piles[s]!.splice(-ROW).map((card) => ({ card, by: s, under: null })));
  }
  if (e.kind === 'seatRemoved' && t.order.includes(e.seat) && t.step !== 'over') finish(run, t.order.filter((s) => s !== e.seat));
}

function tenIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.ten!;
  if (ri.type === 'cover') {
    const [a, b] = ri.cards.map((id) => t.spots.findIndex((s) => s.card === id)) as [number, number];
    if (a < 0 || b < 0) return BEATEN;
    if (t.step !== 'play') return 'the count has started';
    if (a === b || !tenPair(...ri.cards)) return 'those two are not a pair';
    put(t, seat, a);
    if (t.piles[seat]!.length) put(t, seat, b);
    settle(run);
  } else if (ri.type === 'lay') {
    if (t.step !== 'drop' || seat in t.picks) return 'your next card is already on its way';
    t.picks[seat] = ri.spot;
    if (t.order.every((s) => s in t.picks)) land(run);
  } else return `you can't ${ri.type} in Ten Rush`;
  t.n += 1;
  return null;
}

function tenTimeout(run: Run) {
  const t = run.rs.ten!;
  if (t.step === 'over') return;
  t.n += 1;
  if (t.step === 'ready') settle(run);
  else if (t.step === 'play') Object.assign(t, { step: 'count', idle: true });
  else if (t.step === 'count') t.step = 'drop';
  else land(run);
}

const SECONDS = { ready: TEN_COUNT_SECONDS, play: IDLE_SECONDS, count: TEN_COUNT_SECONDS, drop: TEN_DROP_SECONDS };

export const ten: PartyPattern<'ten'> = {
  name: 'ten',
  zones: [DECK],
  owns: (rs) => !!rs.ten,
  moveHint: 'tap two cards',
  start(run) {
    run.rs.phase = 'play';
    run.rs.ten = { step: 'ready', idle: false, n: 0, order: turnOrder(run.state), spots: [], piles: {}, picks: {} };
    emit(run, { type: 'shuffle', zone: { zone: DECK } });
    run.giveTurn(run.rs.ten.order[0]!); // no turns here, but the room's clock only runs while someone has one
  },
  // Both at any step: a tap that comes a moment late gets its own answer, not "you can't".
  allowed: (_state, rs, seat) => (rs.ten!.order.includes(seat) ? [{ type: 'cover' }, { type: 'lay' }] : []),
  event: tenEvent,
  intent: tenIntent,
  view({ ten: t }) {
    const { piles, picks, ...pub } = t!;
    return { ten: { ...pub, left: Object.fromEntries(Object.entries(piles).map(([s, p]) => [s, p.length])), chosen: Object.keys(picks) } };
  },
  deadline(rs) {
    const { step, n, picks } = rs.ten!;
    // The first pick changes `n` but must not give the other player more time.
    return step === 'over' ? NO_CLOCK : { key: `ten:${step}:${n - Object.keys(picks).length}`, seconds: SECONDS[step] };
  },
  timeout: tenTimeout,
};
