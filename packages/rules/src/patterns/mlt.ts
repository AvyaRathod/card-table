import type { Event, GameState, RulesIntent, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';

// ---- mlt (Most Likely To): a prompt goes up → everyone votes for another player (secret) → reveal → the host moves on ----

/** The mlt pattern's fixed table zones. `box` holds the deck at setup (and its unused answer card). */
const Z = { box: 'box', questions: 'questions', used: 'used', prompt: 'prompt' };
/** How long a vote stays open when the room has no turn timer; then whoever voted counts. */
export const VOTE_SECONDS = 60;

type Mlt = NonNullable<RulesState['mlt']>;

/** Seats with the most votes (ties share); nobody when nobody voted. */
export function tally(votes: Record<SeatId, SeatId>): SeatId[] {
  const n: Record<SeatId, number> = {};
  for (const s of Object.values(votes)) n[s] = (n[s] ?? 0) + 1;
  const best = Math.max(0, ...Object.values(n));
  return best ? Object.keys(n).filter((s) => n[s] === best) : [];
}

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.mlt!;
  if (t.step === 'vote') return turnOrder(state).includes(seat) && t.votes[seat] === undefined ? [{ type: 'target' }] : [];
  return t.step === 'reveal' && isGm(state, seat) ? [{ type: 'done' }] : [];
}

/** The next prompt: the top of the shuffled deck (reshuffled from `used` only once every prompt has been up). Its id is read when it lands (event). */
function nextPrompt(run: Run) {
  const t = run.rs.mlt!;
  Object.assign(t, { step: 'vote', prompt: null, votes: {} });
  refill(run, Z.questions, Z.used, 1);
  moveCards(run, { zone: Z.questions }, { zone: Z.prompt }, 1, true);
}

/** Everyone still in has voted (or the clock ran out): show every vote, score the most-voted. */
function reveal(run: Run) {
  const t = run.rs.mlt!;
  const winners = tally(t.votes);
  for (const w of winners) t.scores[w] = (t.scores[w] ?? 0) + 1;
  t.last = { prompt: t.prompt!, votes: t.votes, winners };
  Object.assign(t, { step: 'reveal', votes: {} });
}

function allIn(run: Run) {
  const t = run.rs.mlt!;
  const order = turnOrder(run.state);
  if (t.step === 'vote' && t.prompt && order.length && order.every((s) => t.votes[s] !== undefined)) reveal(run);
}

/** After the last round: the most rounds won takes the game (ties share). */
function finish(run: Run) {
  const { rs } = run;
  const t = rs.mlt!;
  const order = turnOrder(run.state);
  const best = Math.max(0, ...order.map((s) => t.scores[s] ?? 0));
  rs.winners = rs.gameWinners = best ? order.filter((s) => (t.scores[s] ?? 0) === best) : [];
  t.step = 'over';
  rs.phase = 'over';
  run.log.push(rs.winners.length ? `winner: ${rs.winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

function intent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const { rs } = run;
  const t = rs.mlt!;
  switch (ri.type) {
    case 'target': {
      if (!t.prompt) return 'wait for the prompt';
      if (ri.seat === seat) return 'vote for someone else';
      if (!turnOrder(run.state).includes(ri.seat)) return 'vote for a player in the game';
      t.votes[seat] = ri.seat;
      allIn(run);
      return null;
    }
    case 'done':
      if (rs.round >= t.rounds) {
        finish(run);
        return null;
      }
      moveCards(run, { zone: Z.prompt }, { zone: Z.used }, 'all', false);
      rs.round += 1;
      nextPrompt(run);
      return null;
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.mlt!;
  if (e.kind === 'moved' && e.actor === null && e.to.zone === Z.prompt && e.cards.length) {
    t.prompt = e.cards.at(-1)!.id;
    allIn(run);
  }
  if (e.kind !== 'seatRemoved') return;
  // Their vote goes, and anyone who voted for them votes again.
  delete t.votes[e.seat];
  for (const [voter, pick] of Object.entries(t.votes)) if (pick === e.seat) delete t.votes[voter];
  allIn(run);
}

const view = ({ votes, ...t }: Mlt) => ({ mlt: { ...t, voted: Object.keys(votes) }, ballots: votes });

export const mlt: PartyPattern<'mlt'> = {
  name: 'mlt',
  zones: Object.values(Z),
  owns: (rs) => !!rs.mlt,
  moveHint: 'tap a player to vote',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.mlt = { step: 'vote', rounds: p.rounds, prompt: null, votes: {}, last: null, scores: {} };
    nextPrompt(run);
  },
  allowed,
  event,
  intent,
  view: (rs) => view(rs.mlt!),
  deadline: (rs, turnSeconds) => (rs.mlt?.step === 'vote' ? { key: `mlt:${rs.round}:vote`, seconds: turnSeconds ?? VOTE_SECONDS } : NO_CLOCK),
  timeout(run) {
    if (run.rs.mlt?.step === 'vote' && run.rs.mlt.prompt) reveal(run);
  },
};
