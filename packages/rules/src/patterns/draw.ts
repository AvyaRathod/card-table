import type { Event, GameState, RulesIntent, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';
import { nextGuesser } from './guess';

// ---- draw (Draw & Guess): the drawer taps Start → draws their secret word (strokes travel on the room's drawing
// channel) while everyone types guesses → the drawer taps the right one (a point each) or the clock runs out → next ----

/** The draw pattern's fixed table zones. `current` holds the drawer's word face down: only the rules state names it. */
const Z = { box: 'box', words: 'words', current: 'current', used: 'used' };
/** Longest guess, and most guesses kept a turn. */
export const GUESS_MAX = 40;
const GUESSES = 60;

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.draw!;
  if (t.step === 'ready') return seat === t.drawer || isGm(state, seat) ? [{ type: 'done' }] : [];
  if (t.step !== 'draw') return [];
  if (seat === t.drawer) return [{ type: 'pick' }, { type: 'answer' }];
  return turnOrder(state).includes(seat) ? [{ type: 'write' }] : [];
}

/** The drawer's word goes up (face down; its id is read when it lands, in `event`). */
function nextWord(run: Run) {
  run.rs.draw!.word = null;
  refill(run, Z.words, Z.used, 1);
  moveCards(run, { zone: Z.words }, { zone: Z.current }, 1, false);
}

/** Next drawer round the circle (step ready), or the game ends. */
function readyNext(run: Run, after: SeatId | null) {
  const t = run.rs.draw!;
  const order = turnOrder(run.state);
  const next = order.length >= 2 ? nextGuesser(order, t.taken, t.rounds, after) : null;
  if (!next) return finish(run);
  Object.assign(t, { step: 'ready', drawer: next, guesses: [], word: null });
  run.giveTurn(next);
}

/** Guessed (`winner`) or the clock ran out (null): the word shows, next drawer. */
function endTurn(run: Run, winner: SeatId | null) {
  const t = run.rs.draw!;
  const drawer = t.drawer!;
  if (t.word) t.last = { drawer, word: t.word, winner };
  moveCards(run, { zone: Z.current }, { zone: Z.used }, 'all', false);
  readyNext(run, drawer);
}

function finish(run: Run) {
  const { rs } = run;
  const t = rs.draw!;
  const order = turnOrder(run.state);
  const best = Math.max(0, ...order.map((s) => t.scores[s] ?? 0));
  rs.winners = rs.gameWinners = best ? order.filter((s) => (t.scores[s] ?? 0) === best) : [];
  Object.assign(t, { step: 'over', drawer: null, word: null, guesses: [] });
  rs.phase = 'over';
  run.log.push(rs.winners.length ? `winner: ${rs.winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.draw!;
  switch (ri.type) {
    case 'done':
      Object.assign(t, { step: 'draw', turn: t.turn + 1, guesses: [] });
      t.taken[t.drawer!] = (t.taken[t.drawer!] ?? 0) + 1;
      nextWord(run);
      return null;
    case 'write': {
      const text = (ri.answers[0] ?? '').trim().slice(0, GUESS_MAX);
      if (!text) return 'type a guess';
      t.guesses = [...t.guesses, { seat, text }].slice(-GUESSES);
      return null;
    }
    case 'pick': {
      const g = t.guesses[ri.group ?? -1];
      if (!g) return 'tap one of the guesses';
      if (!turnOrder(run.state).includes(g.seat)) return 'that player has left';
      for (const s of [g.seat, seat]) t.scores[s] = (t.scores[s] ?? 0) + 1;
      endTurn(run, g.seat);
      return null;
    }
    case 'answer':
      if (ri.yes) return 'tap the right guess instead';
      // Too hard to draw: a new word, same turn and clock.
      moveCards(run, { zone: Z.current }, { zone: Z.used }, 'all', false);
      nextWord(run);
      return null;
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.draw!;
  if (e.kind === 'moved' && e.actor === null && e.to.zone === Z.current && e.cards.length) t.word = e.cards.at(-1)!.id;
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  delete t.taken[e.seat];
  if (e.seat === t.drawer) {
    if (t.step === 'draw') endTurn(run, null);
    else readyNext(run, null);
  } else if (turnOrder(run.state).length < 2) finish(run);
}

/** Only the drawer's phone receives the word up now. */
function view(rs: RulesState) {
  const { word, ...t } = rs.draw!;
  return { draw: t, words: t.step === 'draw' && word && t.drawer ? { [t.drawer]: word } : {} };
}

export const draw: PartyPattern<'draw'> = {
  name: 'draw',
  zones: Object.values(Z),
  owns: (rs) => !!rs.draw,
  moveHint: 'use the buttons',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.draw = { step: 'ready', rounds: p.rounds, seconds: p.seconds, turn: 0, drawer: null, taken: {}, guesses: [], last: null, scores: {}, word: null };
    readyNext(run, null);
  },
  allowed,
  event,
  intent,
  view,
  deadline: (rs) => (rs.draw?.step === 'draw' ? { key: `draw:${rs.draw.turn}:draw`, seconds: rs.draw.seconds } : NO_CLOCK),
  timeout(run) {
    if (run.rs.draw?.step === 'draw') endTurn(run, null);
  },
};
