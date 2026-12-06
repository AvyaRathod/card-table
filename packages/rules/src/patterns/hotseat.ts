import type { Event, GameState, RulesIntent, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';
import { nextGuesser } from './guess';

// ---- hotseat (Hot Seat): a question goes up → the hot seat secretly picks a side, everyone else predicts it →
// reveal, a point per right prediction → the hot seat (or host) moves on → next player round the circle ----

/** The hotseat pattern's fixed table zones. */
const Z = { box: 'box', questions: 'questions', used: 'used', prompt: 'prompt' };
/** How long picking and predicting stays open; then whatever is in counts. */
export const HOTSEAT_SECONDS = 60;

type Hot = NonNullable<RulesState['hotseat']>;

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.hotseat!;
  if (t.step === 'answer') return t.prompt && turnOrder(state).includes(seat) && t.picks[seat] === undefined ? [{ type: 'answer' }] : [];
  return t.step === 'reveal' && (seat === t.seat || isGm(state, seat)) ? [{ type: 'done' }] : [];
}

/** The next player round the circle takes the hot seat and a question goes up; or the game ends. */
function nextTurn(run: Run) {
  const t = run.rs.hotseat!;
  const order = turnOrder(run.state);
  const next = order.length >= 2 ? nextGuesser(order, t.taken, t.rounds, t.seat) : null;
  if (!next) return finish(run);
  t.taken[next] = (t.taken[next] ?? 0) + 1;
  Object.assign(t, { step: 'answer', seat: next, turn: t.turn + 1, prompt: null, picks: {} });
  run.giveTurn(next);
  refill(run, Z.questions, Z.used, 1);
  moveCards(run, { zone: Z.questions }, { zone: Z.prompt }, 1, true);
}

/** Everyone is in (or the clock ran out): show the pick and every prediction; a point per right one. */
function reveal(run: Run) {
  const t = run.rs.hotseat!;
  const hot = t.seat!;
  const pick = t.picks[hot] ?? null;
  const guesses = Object.fromEntries(Object.entries(t.picks).filter(([s]) => s !== hot));
  const right = pick === null ? [] : Object.keys(guesses).filter((s) => guesses[s] === pick);
  for (const s of right) t.scores[s] = (t.scores[s] ?? 0) + 1;
  t.last = { seat: hot, prompt: t.prompt!, pick, guesses, right };
  Object.assign(t, { step: 'reveal', picks: {} });
}

function allIn(run: Run) {
  const t = run.rs.hotseat!;
  const order = turnOrder(run.state);
  if (t.step === 'answer' && t.prompt && order.length && order.every((s) => t.picks[s] !== undefined)) reveal(run);
}

function finish(run: Run) {
  const { rs } = run;
  const t = rs.hotseat!;
  const order = turnOrder(run.state);
  const best = Math.max(0, ...order.map((s) => t.scores[s] ?? 0));
  rs.winners = rs.gameWinners = best ? order.filter((s) => (t.scores[s] ?? 0) === best) : [];
  Object.assign(t, { step: 'over', seat: null, picks: {} });
  rs.phase = 'over';
  run.log.push(rs.winners.length ? `winner: ${rs.winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.hotseat!;
  switch (ri.type) {
    case 'answer':
      t.picks[seat] = ri.yes;
      allIn(run);
      return null;
    case 'done':
      moveCards(run, { zone: Z.prompt }, { zone: Z.used }, 'all', false);
      run.rs.round += 1;
      nextTurn(run);
      return null;
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.hotseat!;
  if (e.kind === 'moved' && e.actor === null && e.to.zone === Z.prompt && e.cards.length) {
    t.prompt = e.cards.at(-1)!.id;
    allIn(run);
  }
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  delete t.picks[e.seat];
  delete t.taken[e.seat];
  if (turnOrder(run.state).length < 2) return finish(run);
  // The hot seat left mid-question: nothing to reveal; the next player takes the seat.
  if (e.seat === t.seat && t.step === 'answer') {
    moveCards(run, { zone: Z.prompt }, { zone: Z.used }, 'all', false);
    nextTurn(run);
  } else allIn(run);
}

/** Who is in is public; each pick or prediction reaches only its own phone until the reveal. */
const view = ({ picks, ...t }: Hot) => ({ hotseat: { ...t, answered: Object.keys(picks) }, choices: picks });

export const hotseat: PartyPattern<'hotseat'> = {
  name: 'hotseat',
  zones: Object.values(Z),
  owns: (rs) => !!rs.hotseat,
  moveHint: 'use the buttons',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.hotseat = { step: 'answer', rounds: p.rounds, turn: 0, seat: null, taken: {}, prompt: null, last: null, scores: {}, picks: {} };
    nextTurn(run);
  },
  allowed,
  event,
  intent,
  view: (rs) => view(rs.hotseat!),
  deadline: (rs) => (rs.hotseat?.step === 'answer' ? { key: `hotseat:${rs.hotseat.turn}:answer`, seconds: HOTSEAT_SECONDS } : NO_CLOCK),
  timeout(run) {
    if (run.rs.hotseat?.step === 'answer' && run.rs.hotseat.prompt) reveal(run);
  },
};
