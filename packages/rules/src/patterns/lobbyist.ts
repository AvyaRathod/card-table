import { type Event, type GameState, type RulesIntent, type RulesView, type SeatId, parseTextCard } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';
import { VOTE_SECONDS, tally } from './mlt';

// ---- lobbyist: a yes/no question → everyone answers (secret) → one of them argues the other side → everyone votes for who it is (secret) → reveal → the host moves on ----

/** The pattern's fixed table zones. `box` keeps the answer cards: shuffling them picks the Lobbyist. */
const Z = { box: 'box', questions: 'questions', used: 'used', prompt: 'prompt' };
/** How long "Everyone said Yes" shows before the next question, unless the host is quicker. */
export const DEAD_SECONDS = 8;
/** With two left, each knows who the Lobbyist is. */
const MIN_PLAYERS = 3;

type Lobbyist = NonNullable<RulesState['lobbyist']>;

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.lobbyist!;
  if (t.step === 'answer') return turnOrder(state).includes(seat) && t.answers[seat] === undefined ? [{ type: 'answer' }] : [];
  if (t.step === 'vote') return turnOrder(state).includes(seat) && t.votes[seat] === undefined ? [{ type: 'target' }] : [];
  return ['talk', 'reveal', 'dead'].includes(t.step) && isGm(state, seat) ? [{ type: 'done' }] : [];
}

/** The next question: the top of the shuffled deck (reshuffled once every one has been up). Its id is read when it lands (event). */
function nextQuestion(run: Run) {
  Object.assign(run.rs.lobbyist!, { step: 'answer', prompt: null, answers: {}, votes: {}, lobbyist: null, dead: null });
  refill(run, Z.questions, Z.used, 1);
  moveCards(run, { zone: Z.questions }, { zone: Z.prompt }, 1, true);
}

/** This question is dropped: no Lobbyist, no points, and the round is played again with another one. */
const drop = (t: Lobbyist, dead: NonNullable<Lobbyist['dead']>) => Object.assign(t, { step: 'dead', dead, votes: {}, lobbyist: null });

/** Answers are in (or the clock ran out): draw the Lobbyist from those who answered, if they disagree at all. */
function settle(run: Run) {
  const t = run.rs.lobbyist!;
  const said = Object.values(t.answers);
  if (!said.length) drop(t, 'none');
  else if (said.every((yes) => yes === said[0])) drop(t, said[0] ? 'yes' : 'no');
  else {
    t.step = 'pick';
    emit(run, { type: 'shuffle', zone: { zone: Z.box } });
  }
}

/** Votes are in (or the clock ran out). Caught = strictly the most votes. */
function reveal(run: Run) {
  const t = run.rs.lobbyist!;
  const seat = t.lobbyist!;
  const top = tally(t.votes);
  const caught = top.length === 1 && top[0] === seat;
  const points: Record<SeatId, number> = Object.fromEntries(Object.keys(t.votes).filter((s) => t.votes[s] === seat).map((s) => [s, 1]));
  if (!caught) points[seat] = 2;
  for (const [s, n] of Object.entries(points)) t.scores[s] = (t.scores[s] ?? 0) + n;
  t.last = { prompt: t.prompt!, seat, caught, answers: t.answers, votes: t.votes, points };
  Object.assign(t, { step: 'reveal', answers: {}, votes: {}, lobbyist: null });
}

/** Moves on once everyone still in has answered, or voted. */
function allIn(run: Run) {
  const t = run.rs.lobbyist!;
  const every = (r: Record<SeatId, unknown>) => turnOrder(run.state).every((s) => r[s] !== undefined);
  if (t.step === 'answer' && t.prompt && every(t.answers)) settle(run);
  else if (t.step === 'vote' && every(t.votes)) reveal(run);
}

/** The most points takes the game (ties share). */
function finish(run: Run) {
  const { rs } = run;
  const t = rs.lobbyist!;
  const order = turnOrder(run.state);
  const best = Math.max(0, ...order.map((s) => t.scores[s] ?? 0));
  rs.winners = rs.gameWinners = best ? order.filter((s) => (t.scores[s] ?? 0) === best) : [];
  Object.assign(t, { step: 'over', answers: {}, votes: {}, lobbyist: null });
  rs.phase = 'over';
  run.log.push(rs.winners.length ? `winner: ${rs.winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

/** From a reveal or a dropped question to the next one, or the end. */
function moveOn(run: Run) {
  const { rs } = run;
  const t = rs.lobbyist!;
  if (turnOrder(run.state).length < MIN_PLAYERS || (t.step === 'reveal' && rs.round >= t.rounds)) return finish(run);
  if (t.step === 'reveal') rs.round += 1;
  t.turn += 1;
  moveCards(run, { zone: Z.prompt }, { zone: Z.used }, 'all', false);
  nextQuestion(run);
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.lobbyist!;
  switch (ri.type) {
    case 'answer':
      if (!t.prompt) return 'wait for the question';
      t.answers[seat] = ri.yes;
      allIn(run);
      return null;
    case 'target':
      if (ri.seat === seat) return 'vote for someone else';
      if (!turnOrder(run.state).includes(ri.seat)) return 'vote for a player in the game';
      t.votes[seat] = ri.seat;
      allIn(run);
      return null;
    case 'done':
      if (t.step === 'talk') t.step = 'vote';
      else moveOn(run);
      return null;
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.lobbyist!;
  if (e.kind === 'moved' && e.actor === null && e.to.zone === Z.prompt && e.cards.length) t.prompt = e.cards.at(-1)!.id;
  if (e.kind === 'shuffled' && e.zone.zone === Z.box && t.step === 'pick') {
    // The first card numbered below the count of candidates: each is equally likely.
    const from = turnOrder(run.state).filter((s) => t.answers[s] !== undefined);
    t.lobbyist = from[e.cards.map((c) => parseTextCard(c.id)!.n).find((n) => n < from.length)!]!;
    t.step = 'talk';
  }
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  // At a reveal or a dropped question nothing is pending: the next step (moveOn) sees who is left.
  if (t.step === 'reveal' || t.step === 'dead') return;
  if (turnOrder(run.state).length < MIN_PLAYERS) return finish(run);
  delete t.answers[e.seat];
  // Their vote goes, and anyone who voted for them votes again.
  delete t.votes[e.seat];
  for (const [voter, pick] of Object.entries(t.votes)) if (pick === e.seat) delete t.votes[voter];
  if (t.lobbyist === e.seat) drop(t, 'left');
  else allIn(run);
}

/** Public part, plus each seat's own answer, side and vote (the engine sends every phone only its own). */
function view({ answers, votes, lobbyist: secret, ...t }: Lobbyist): Pick<RulesView, 'lobbyist' | 'choices' | 'sides' | 'ballots'> {
  return {
    lobbyist: { ...t, answered: Object.keys(answers), voted: Object.keys(votes) },
    choices: answers,
    sides: secret ? Object.fromEntries(Object.entries(answers).map(([s, yes]) => [s, s === secret ? !yes : yes])) : {},
    ballots: votes,
  };
}

export const lobbyist: PartyPattern<'lobbyist'> = {
  name: 'lobbyist',
  zones: Object.values(Z),
  owns: (rs) => !!rs.lobbyist,
  moveHint: 'use the buttons',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.lobbyist = { step: 'answer', rounds: p.rounds, seconds: p.seconds, turn: 1, prompt: null, answers: {}, votes: {}, lobbyist: null, dead: null, last: null, scores: {} };
    nextQuestion(run);
  },
  allowed,
  event,
  intent,
  view: (rs) => view(rs.lobbyist!),
  deadline(rs) {
    const t = rs.lobbyist;
    if (!t) return NO_CLOCK;
    // Nobody answered: everyone may be gone, so the host starts the next question, not a clock.
    const seconds = { answer: VOTE_SECONDS, talk: t.seconds, vote: VOTE_SECONDS, dead: t.dead === 'none' ? null : DEAD_SECONDS, pick: null, reveal: null, over: null }[t.step];
    return seconds ? { key: `lobbyist:${t.turn}:${t.step}`, seconds } : NO_CLOCK;
  },
  timeout(run) {
    const t = run.rs.lobbyist!;
    if (t.step === 'answer' && t.prompt) settle(run);
    else if (t.step === 'talk') t.step = 'vote';
    else if (t.step === 'vote') reveal(run);
    else if (t.step === 'dead' && t.dead !== 'none') moveOn(run);
  },
};
