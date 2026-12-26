import type { Event, GameState, RulesIntent, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';

// ---- guess (Forehead): the guesser taps Start → everyone else sees a word and gives clues, Got it / Pass, against
// the clock → next guesser round the circle → … each player guesses `rounds` times → most words guessed wins.
// With teams (Charades): the player up acts instead; only they and the other team see the word; the team with more wins ----

/** The guess pattern's fixed table zones. `current` holds the word up now, face down: only the rules state names it. */
const Z = { box: 'box', words: 'words', current: 'current', used: 'used', bowl: 'bowl', passed: 'passed' };
/** Fishbowl's stages: describe, one word, act. */
const STAGES = 3;

type Guess = NonNullable<RulesState['guess']>;

/**
 * Who guesses next: the first player round the circle after `after` among those with the fewest turns, while that is
 * under `rounds`; null when everyone has had their turns.
 */
export function nextGuesser(order: SeatId[], taken: Record<SeatId, number>, rounds: number, after: SeatId | null): SeatId | null {
  if (!order.length) return null;
  const fewest = Math.min(...order.map((s) => taken[s] ?? 0));
  if (fewest >= rounds) return null;
  const from = after ? order.indexOf(after) + 1 : 0;
  for (let i = 0; i < order.length; i++) {
    const s = order[(from + i) % order.length]!;
    if ((taken[s] ?? 0) === fewest) return s;
  }
  return null;
}

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.guess!;
  if (!turnOrder(state).includes(seat) && !isGm(state, seat)) return [];
  if (t.step === 'ready') return seat === t.guesser || isGm(state, seat) ? [{ type: 'done' }] : [];
  const can = t.teams ? t.seers.includes(seat) : turnOrder(state).includes(seat);
  return t.step === 'play' && t.word && can ? [{ type: 'answer' }] : [];
}

const count = (run: Run, zone: string) => run.state.zones[zone]?.cards.length ?? 0;
/** Fishbowl: words still to guess this stage (in the bowl or passed), not counting the one up. */
function recount(run: Run) {
  const t = run.rs.guess!;
  if (t.bowl) t.bowl.left = count(run, Z.bowl) + count(run, Z.passed);
}

/** Put the next word up (face down; its id is read when it lands, in `event`). Fishbowl: from the bowl, passed words back in once it empties; an empty bowl ends the stage. */
function nextWord(run: Run) {
  const t = run.rs.guess!;
  t.word = null;
  const { teams, guesser } = t;
  t.seers = turnOrder(run.state).filter((s) => (teams ? s === guesser || teams[s] !== teams[guesser!] : s !== guesser));
  if (!t.bowl) {
    refill(run, Z.words, Z.used, 1);
    moveCards(run, { zone: Z.words }, { zone: Z.current }, 1, false);
    return;
  }
  if (!count(run, Z.bowl) && count(run, Z.passed)) {
    moveCards(run, { zone: Z.passed }, { zone: Z.bowl }, 'all', false);
    emit(run, { type: 'shuffle', zone: { zone: Z.bowl } });
  }
  if (!count(run, Z.bowl)) return endStage(run);
  moveCards(run, { zone: Z.bowl }, { zone: Z.current }, 1, false);
  recount(run);
}

/** Fishbowl: the bowl is empty. Every word goes back in for the next stage (the other team starts it), or the game ends. */
function endStage(run: Run) {
  const t = run.rs.guess!;
  const b = t.bowl!;
  const guesser = t.guesser!;
  t.last = { guesser, got: t.got, passed: t.passed };
  moveCards(run, { zone: Z.used }, { zone: Z.bowl }, 'all', false);
  if (b.stage >= STAGES) return finish(run);
  b.stage += 1;
  emit(run, { type: 'shuffle', zone: { zone: Z.bowl } });
  recount(run);
  readyNext(run, guesser);
}

/** Enough players to go on: 2, and with teams an actor plus a guesser on each side. */
function enough(t: Guess, order: SeatId[]) {
  return order.length >= 2 && (!t.teams || [0, 1].every((k) => order.filter((s) => t.teams![s] === k).length >= 2));
}

/** `seat` guesses next (step ready), or the game ends when nobody has turns left (or too few are left to give clues). */
function readyNext(run: Run, after: SeatId | null) {
  const t = run.rs.guess!;
  const order = turnOrder(run.state);
  // Fishbowl turns run until the last stage empties, however many each player has had.
  const next = enough(t, order) ? nextGuesser(order, t.taken, t.bowl ? Number.MAX_SAFE_INTEGER : t.rounds, after) : null;
  if (!next) return finish(run);
  Object.assign(t, { step: 'ready', guesser: next, got: [], passed: [], word: null, seers: [] });
  run.giveTurn(next);
}

/** The clock ran out (or the guesser left): record the turn, put the word back, next guesser. */
function endTurn(run: Run) {
  const t = run.rs.guess!;
  const guesser = t.guesser!;
  t.last = { guesser, got: t.got, passed: t.passed };
  moveCards(run, { zone: Z.current }, { zone: t.bowl ? Z.bowl : Z.used }, 'all', false); // Fishbowl: an unguessed word goes back in
  recount(run);
  readyNext(run, guesser);
}

function finish(run: Run) {
  const { rs } = run;
  const t = rs.guess!;
  const order = turnOrder(run.state);
  // Charades: each player counts their team's total (players still at the table).
  const total = (s: SeatId) => (t.teams ? order.filter((o) => t.teams![o] === t.teams![s]) : [s]).reduce((n, o) => n + (t.scores[o] ?? 0), 0);
  const best = Math.max(0, ...order.map(total));
  rs.winners = rs.gameWinners = best ? order.filter((s) => total(s) === best) : [];
  Object.assign(t, { step: 'over', guesser: null, word: null, seers: [] });
  rs.phase = 'over';
  run.log.push(rs.winners.length ? `winner: ${rs.winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.guess!;
  switch (ri.type) {
    case 'done':
      Object.assign(t, { step: 'play', turn: t.turn + 1, got: [], passed: [] });
      t.taken[t.guesser!] = (t.taken[t.guesser!] ?? 0) + 1;
      nextWord(run);
      return null;
    case 'answer': {
      if (t.teams && !t.seers.includes(seat)) return 'only the actor and the other team can see the word';
      if (!t.teams && ri.yes && seat === t.guesser) return 'the others tap Got it when you say the word';
      if (ri.n !== undefined && ri.n !== t.got.length + t.passed.length) return 'that word was already counted';
      const word = t.word!;
      if (ri.yes) {
        t.got = [...t.got, word];
        t.scores[t.guesser!] = (t.scores[t.guesser!] ?? 0) + 1;
      } else {
        t.passed = [...t.passed, word];
        // Teams: the other team's no is a buzz (a foul): the word is lost and the point goes to their team.
        if (t.teams && seat !== t.guesser) t.scores[seat] = (t.scores[seat] ?? 0) + 1;
      }
      moveCards(run, { zone: Z.current }, { zone: t.bowl && !ri.yes ? Z.passed : Z.used }, 'all', false); // Fishbowl: passed words come back
      nextWord(run);
      return null;
    }
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.guess!;
  if (e.kind === 'moved' && e.actor === null && e.to.zone === Z.current && e.cards.length) t.word = e.cards.at(-1)!.id;
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  delete t.taken[e.seat];
  if (t.teams) delete t.teams[e.seat];
  t.seers = t.seers.filter((s) => s !== e.seat);
  if (e.seat === t.guesser) {
    // The guesser left: a turn in play still counts for the record; either way the next player is up.
    if (t.step === 'play') endTurn(run);
    else readyNext(run, null);
  } else if (!enough(t, turnOrder(run.state))) finish(run);
}

/** Everyone in the game but the guesser sees the word up now; nobody else's phone receives it. */
function view(rs: RulesState) {
  const { word, seers, ...t } = rs.guess!;
  return { guess: t, words: t.step === 'play' && word ? Object.fromEntries(seers.map((s) => [s, word])) : {} };
}

export const guess: PartyPattern<'guess'> = {
  name: 'guess',
  zones: Object.values(Z),
  owns: (rs) => !!rs.guess,
  moveHint: 'use the buttons',
  start(run, p) {
    run.rs.phase = 'play';
    // Teams alternate round the circle, so turns (which go round the circle) alternate teams too.
    const teams = p.teams ? Object.fromEntries(turnOrder(run.state).map((s, i) => [s, i % 2 === 0 ? 0 : 1] as const)) : null;
    run.rs.guess = { step: 'ready', rounds: p.rounds, seconds: p.seconds, turn: 0, guesser: null, taken: {}, got: [], passed: [], last: null, scores: {}, teams, bowl: null, word: null, seers: [] };
    if (p.bowl) {
      // The words for the whole game: `bowl` a player, off the top of the shuffled pack.
      run.rs.guess.bowl = { stage: 1, left: 0 };
      moveCards(run, { zone: Z.words }, { zone: Z.bowl }, Math.min(p.bowl * turnOrder(run.state).length, count(run, Z.words)), false);
      recount(run);
    }
    readyNext(run, null);
  },
  allowed,
  event,
  intent,
  view,
  deadline: (rs) => (rs.guess?.step === 'play' ? { key: `guess:${rs.guess.turn}:play`, seconds: rs.guess.seconds } : NO_CLOCK),
  timeout(run) {
    if (run.rs.guess?.step === 'play') endTurn(run);
  },
};
