import { type CardId, type Event, type GameState, type RulesIntent, type SeatId, parseTextCard } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';

// ---- trivia (Team Trivia): a question goes up → everyone picks an answer in secret, against the clock → the answer
// shows, a point per right pick → the host moves on → … `rounds` questions → most points wins ----

/** The trivia pattern's fixed table zones. */
const Z = { box: 'box', questions: 'questions', used: 'used', prompt: 'prompt' };
const CHOICES = 4;

/**
 * Where a question's right answer shows among its four (cards hold it first; every phone rotates the choices by this,
 * so the rules can check a pick from the card id alone, without the text).
 */
export function triviaRight(id: CardId): number {
  return ((parseTextCard(id)?.n ?? 0) * 3 + 1) % CHOICES;
}

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.trivia!;
  if (t.step === 'answer') return t.prompt && turnOrder(state).includes(seat) && t.picks[seat] === undefined ? [{ type: 'pick' }] : [];
  return t.step === 'reveal' && isGm(state, seat) ? [{ type: 'done' }] : [];
}

/** The next question goes up; or, after `rounds`, the game ends. */
function nextQuestion(run: Run) {
  const t = run.rs.trivia!;
  if (t.turn >= t.rounds || turnOrder(run.state).length < 1) return finish(run);
  Object.assign(t, { step: 'answer', turn: t.turn + 1, prompt: null, picks: {} });
  moveCards(run, { zone: Z.prompt }, { zone: Z.used }, 'all', false);
  refill(run, Z.questions, Z.used, 1);
  moveCards(run, { zone: Z.questions }, { zone: Z.prompt }, 1, true);
}

/** Everyone is in (or the clock ran out): the answer and every pick show; a point per right one. */
function reveal(run: Run) {
  const t = run.rs.trivia!;
  const right = triviaRight(t.prompt!);
  for (const [s, p] of Object.entries(t.picks)) if (p === right) t.scores[s] = (t.scores[s] ?? 0) + 1;
  t.last = { prompt: t.prompt!, right, picks: t.picks };
  Object.assign(t, { step: 'reveal', picks: {} });
}

function allIn(run: Run) {
  const t = run.rs.trivia!;
  const order = turnOrder(run.state);
  if (t.step === 'answer' && t.prompt && order.length && order.every((s) => t.picks[s] !== undefined)) reveal(run);
}

function finish(run: Run) {
  const { rs } = run;
  const t = rs.trivia!;
  const order = turnOrder(run.state);
  const best = Math.max(0, ...order.map((s) => t.scores[s] ?? 0));
  rs.winners = rs.gameWinners = best ? order.filter((s) => (t.scores[s] ?? 0) === best) : [];
  Object.assign(t, { step: 'over', picks: {} });
  rs.phase = 'over';
  run.log.push(rs.winners.length ? `winner: ${rs.winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.trivia!;
  switch (ri.type) {
    case 'pick': {
      const g = ri.group ?? -1;
      if (g < 0 || g >= CHOICES) return 'pick one of the four answers';
      t.picks[seat] = g;
      allIn(run);
      return null;
    }
    case 'done':
      run.rs.round += 1;
      nextQuestion(run);
      return null;
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.trivia!;
  if (e.kind === 'moved' && e.actor === null && e.to.zone === Z.prompt && e.cards.length) {
    t.prompt = e.cards.at(-1)!.id;
    allIn(run);
  }
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  delete t.picks[e.seat];
  if (!turnOrder(run.state).length) return finish(run);
  allIn(run);
}

/** Who is in is public; each pick reaches only its own phone (and no other) until the reveal. */
function view(rs: RulesState) {
  const { picks, ...t } = rs.trivia!;
  return { trivia: { ...t, answered: Object.keys(picks) } };
}

export const trivia: PartyPattern<'trivia'> = {
  name: 'trivia',
  zones: Object.values(Z),
  owns: (rs) => !!rs.trivia,
  moveHint: 'use the buttons',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.trivia = { step: 'answer', rounds: p.rounds, seconds: p.seconds, turn: 0, prompt: null, last: null, scores: {}, picks: {} };
    nextQuestion(run);
  },
  allowed,
  event,
  intent,
  view,
  deadline: (rs) => (rs.trivia?.step === 'answer' ? { key: `trivia:${rs.trivia.turn}:answer`, seconds: rs.trivia.seconds } : NO_CLOCK),
  timeout(run) {
    if (run.rs.trivia?.step === 'answer' && run.rs.trivia.prompt) reveal(run);
  },
};
