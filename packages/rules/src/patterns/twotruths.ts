import type { Event, GameState, RulesIntent, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';

// ---- twotruths (Two Truths and a Lie): everyone writes three statements and marks the lie → player by player, the
// others vote in secret on the lie → reveal: a point per right vote, a point to the writer per player fooled ----

/** How long each player's vote stays open; then whatever is in counts. */
export const TT_VOTE_SECONDS = 45;
/** Statements each player writes. */
const N = 3;

type TT = NonNullable<RulesState['twotruths']>;

const complete = (t: TT, s: SeatId) => (t.drafts[s] ?? []).filter((x) => x.trim()).length === N && t.lies[s] !== undefined;
const voters = (state: GameState, t: TT) => turnOrder(state).filter((s) => s !== t.subject);

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.twotruths!;
  const playing = turnOrder(state).includes(seat);
  if (t.step === 'write') return playing ? (t.done.includes(seat) ? [{ type: 'write' }] : [{ type: 'write' }, { type: 'done' }]) : [];
  if (t.step === 'vote') return playing && seat !== t.subject && t.votes[seat] === undefined ? [{ type: 'pick' }] : [];
  return t.step === 'reveal' && (seat === t.subject || isGm(state, seat)) ? [{ type: 'done' }] : [];
}

/** Writing is over (all done, or the clock): everyone who wrote three statements takes a turn, in seat order. */
function startVoting(run: Run) {
  const t = run.rs.twotruths!;
  t.queue = turnOrder(run.state).filter((s) => complete(t, s));
  t.done = [];
  nextSubject(run);
}

/** The next writer's statements go up for the vote; or the game ends. */
function nextSubject(run: Run) {
  const t = run.rs.twotruths!;
  const subject = turnOrder(run.state).length >= 2 ? t.queue.shift() : undefined;
  if (!subject) return finish(run);
  Object.assign(t, { step: 'vote', subject, turn: t.turn + 1, statements: t.drafts[subject]!.slice(0, N), votes: {} });
}

/** Everyone has voted (or the clock ran out): show the lie and every vote, and score them. */
function reveal(run: Run) {
  const t = run.rs.twotruths!;
  const subject = t.subject!;
  const lie = t.lies[subject]!;
  for (const [s, v] of Object.entries(t.votes)) {
    const who = v === lie ? s : subject; // a right vote scores the voter; a wrong one, the writer who fooled them
    t.scores[who] = (t.scores[who] ?? 0) + 1;
  }
  t.last = { seat: subject, statements: t.statements, lie, votes: t.votes };
  Object.assign(t, { step: 'reveal', votes: {} });
}

function check(run: Run) {
  const t = run.rs.twotruths!;
  const order = turnOrder(run.state);
  if (t.step === 'write' && order.length && order.every((s) => t.done.includes(s))) startVoting(run);
  else if (t.step === 'vote' && voters(run.state, t).every((s) => t.votes[s] !== undefined)) reveal(run);
}

function finish(run: Run) {
  const { rs } = run;
  const t = rs.twotruths!;
  const order = turnOrder(run.state);
  const best = Math.max(0, ...order.map((s) => t.scores[s] ?? 0));
  rs.winners = rs.gameWinners = best ? order.filter((s) => (t.scores[s] ?? 0) === best) : [];
  Object.assign(t, { step: 'over', subject: null, statements: [], queue: [], votes: {} });
  rs.phase = 'over';
  run.log.push(rs.winners.length ? `winner: ${rs.winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.twotruths!;
  switch (ri.type) {
    case 'write':
      t.drafts[seat] = Array.from({ length: N }, (_, i) => ri.answers[i] ?? '');
      if (ri.lie !== undefined) {
        if (ri.lie >= N) return 'pick one of your three statements as the lie';
        t.lies[seat] = ri.lie;
      }
      return null;
    case 'done':
      if (t.step === 'reveal') {
        nextSubject(run);
        return null;
      }
      if (!complete(t, seat)) return 'write all three statements and mark which one is the lie';
      if (!t.done.includes(seat)) t.done.push(seat);
      check(run);
      return null;
    case 'pick': {
      const g = ri.group ?? -1;
      if (g < 0 || g >= N) return 'vote for one of the three statements';
      t.votes[seat] = g;
      check(run);
      return null;
    }
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.twotruths!;
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  for (const m of [t.drafts, t.lies, t.votes]) delete m[e.seat];
  t.done = t.done.filter((s) => s !== e.seat);
  t.queue = t.queue.filter((s) => s !== e.seat);
  if (turnOrder(run.state).length < 2) return finish(run);
  // The player whose statements are up left mid-vote: nothing to reveal; on to the next.
  if (e.seat === t.subject && t.step === 'vote') nextSubject(run);
  else check(run);
}

/** Who is done or has voted is public; statements, lies and votes stay on their own phone until their turn / the reveal. */
function view(rs: RulesState) {
  const { drafts, lies, votes, ...t } = rs.twotruths!;
  return { twotruths: { ...t, voted: Object.keys(votes) }, drafts, lies };
}

export const twotruths: PartyPattern<'twotruths'> = {
  name: 'twotruths',
  zones: ['box'], // no cards in play: the text deck's one card stays in the box
  owns: (rs) => !!rs.twotruths,
  moveHint: 'use the buttons',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.twotruths = { step: 'write', seconds: p.seconds, turn: 0, subject: null, statements: [], queue: [], done: [], last: null, scores: {}, drafts: {}, lies: {}, votes: {} };
  },
  allowed,
  event,
  intent,
  view,
  deadline: (rs) => {
    const t = rs.twotruths;
    if (t?.step === 'write') return { key: 'twotruths:write', seconds: t.seconds };
    return t?.step === 'vote' ? { key: `twotruths:${t.turn}:vote`, seconds: TT_VOTE_SECONDS } : NO_CLOCK;
  },
  timeout(run) {
    const t = run.rs.twotruths;
    if (t?.step === 'write') startVoting(run);
    else if (t?.step === 'vote') reveal(run);
  },
};
