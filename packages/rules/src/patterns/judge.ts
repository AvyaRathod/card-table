import { type CardId, type Event, type GameDef, type GameState, type RulesIntent, type RulesView, type SeatId, type ZoneRef, parseTextCard, zoneKey } from '@cardtable/schema';
import { face } from '../cards';
import { type RulesState, type Run, emit, moveCards, stepSeat, turnOrder, slots } from '../eval';
import { type PartyPattern, type Allowed, type Pattern } from './contract';

// ---- judge (fill-in-the-blank party game): prompt → secret submissions → anonymous reveal → judge's pick → next judge ----

/** The judge pattern's fixed table zones. */
const J = { answers: 'answers', prompts: 'prompts', prompt: 'prompt', sub: 'submitted', usedA: 'usedAnswers', usedP: 'usedPrompts' };
/** Answer cards in every hand at the start of a round. */
export const HAND_SIZE = 7;
/** The pretend player's id in scores and results. */
export const RANDO = 'rando';
/** Default time to submit, and for the judge (or the voters) to pick, when the room has no turn timer. */
export const SUBMIT_SECONDS = 90;
export const JUDGE_SECONDS = 60;

type Judge = NonNullable<RulesState['judge']>;

const judgeView = ({ rando: _rando, subs, votes, ...j }: Judge): NonNullable<RulesView['judge']> => ({ ...j, submitted: Object.keys(subs), voted: Object.keys(votes) });

/** Blanks on a prompt card (the def's text deck says); 1 for anything else. */
const blanksOf = (def: GameDef, id: CardId) => (def.deck.base === 'text' ? (def.deck.prompts[parseTextCard(id)?.n ?? -1] ?? 1) : 1);

/** Who must submit this round: everyone but the judge (everyone when voting), plus Rando. */
const submitters = (state: GameState, j: Judge) => [...turnOrder(state).filter((s) => j.vote || s !== j.judge), ...(j.rando ? [RANDO] : [])];
const ownerOf = (j: Judge, group: number) => Object.keys(j.subs).find((s) => j.subs[s]![0] === j.groups![group]![0])!;

function judgeAllowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const j = rs.judge!;
  if (!turnOrder(state).includes(seat)) return [];
  if (rs.phase === 'play') return (j.vote || seat !== j.judge) && !j.subs[seat] ? [{ type: 'submit' }] : [];
  if (rs.phase === 'window') return (j.vote ? j.votes[seat] === undefined : seat === j.judge) ? [{ type: 'pick' }] : [];
  return [];
}

function startJudge(run: Run, p: Extract<Pattern, { pattern: 'judge' }>) {
  const order = turnOrder(run.state);
  const players = [...order, ...(p.rando ? [RANDO] : [])];
  run.rs.judge = {
    vote: p.vote, target: p.target, rando: p.rando, judge: order[0] ?? null, prompt: null, blanks: 1,
    subs: {}, votes: {}, groups: null, scores: Object.fromEntries(players.map((s) => [s, 0])), last: null,
  };
  const card = slots(run.state, { zone: J.prompt }).at(-1);
  if (card) openRound(run, card.id);
  if (order[0]) run.giveTurn(order[0]);
}

/** A prompt is up: submissions open; Rando plays the top answer card(s) blind. */
function openRound(run: Run, prompt: CardId) {
  const j = run.rs.judge!;
  Object.assign(j, { prompt, blanks: blanksOf(run.def, prompt), subs: {}, votes: {}, groups: null });
  run.rs.phase = 'play';
  const deck = slots(run.state, { zone: J.answers });
  if (j.rando && deck.length >= j.blanks) {
    j.subs[RANDO] = deck.slice(-j.blanks).reverse().map((c) => c.id);
    moveCards(run, { zone: J.answers }, { zone: J.sub }, j.blanks, false);
  }
}

/** Cards leave the hand face down, moved by the system (nobody may move into `submitted` themselves). */
function submitCards(run: Run, seat: string, ids: CardId[]) {
  run.rs.judge!.subs[seat] = ids;
  const hand = slots(run.state, { zone: 'hand', seat });
  // By position: the system may not name cards it can't see (engine pick rule).
  emit(run, { type: 'move', from: { zone: 'hand', seat }, to: { zone: J.sub }, cards: { at: ids.map((id) => hand.findIndex((c) => c.id === id)) }, faceUp: false });
  allIn(run);
}

/** Everyone has submitted: shuffle the pile so positions no longer tell who played what; judgeEvent then reveals it. */
function allIn(run: Run) {
  const j = run.rs.judge!;
  if (run.rs.phase !== 'play' || !submitters(run.state, j).every((s) => j.subs[s])) return;
  run.rs.phase = 'idle'; // until the shuffle comes back
  emit(run, { type: 'shuffle', zone: { zone: J.sub } });
}

function judgeEvent(run: Run, e: Event) {
  const { rs } = run;
  const j = rs.judge!;
  if (e.kind === 'turn' && rs.turnTarget && e.seat === rs.turnTarget) rs.turnTarget = null;
  if (e.kind === 'seatRemoved') allIn(run); // the last missing player left
  if (e.kind === 'moved' && e.actor === null && e.to.zone === J.prompt && e.cards.length) openRound(run, e.cards.at(-1)!.id);
  if (e.kind === 'shuffled' && e.zone.zone === J.sub && rs.phase === 'idle' && j.prompt) {
    // Groups in shuffled order: anonymous for everyone; only the server keeps the owners (subs).
    const at = new Map(e.cards.map((c, i) => [c.id, i]));
    j.groups = Object.values(j.subs).sort((a, b) => at.get(a[0]!)! - at.get(b[0]!)!);
    emit(run, { type: 'reveal', zone: { zone: J.sub } });
    rs.phase = 'window';
  }
}

/** Voting: the most-voted submission(s) score. Nobody voted: nobody scores. */
function tally(run: Run) {
  const j = run.rs.judge!;
  const n = j.groups!.map((_, g) => Object.values(j.votes).filter((v) => v === g).length);
  const best = Math.max(...n);
  award(run, best ? n.flatMap((k, g) => (k === best ? [ownerOf(j, g)] : [])) : []);
}

/** Owners of the winning submissions score a point; reaching the target ends the game, else the next judge's round. */
function award(run: Run, owners: string[]) {
  const { rs } = run;
  const j = rs.judge!;
  for (const s of owners) j.scores[s] = (j.scores[s] ?? 0) + 1;
  j.last = { prompt: j.prompt!, winners: owners.map((seat) => ({ seat, cards: j.subs[seat]! })) };
  run.log.push(owners.length ? `round ${rs.round}: ${owners.join(', ')} scored` : `round ${rs.round}: no votes`);
  if (owners.some((s) => j.scores[s]! >= j.target)) {
    const top = Math.max(...Object.values(j.scores));
    rs.gameWinners = rs.winners = Object.keys(j.scores).filter((s) => j.scores[s] === top);
    rs.phase = 'over';
    run.log.push(`winner: ${rs.winners.join(', ')}`);
    emit(run, { type: 'end' });
    return;
  }
  nextJudgeRound(run);
}

/** Clear the table, refill hands to HAND_SIZE (reshuffling used answers when the deck runs low), next prompt, next judge. */
function nextJudgeRound(run: Run) {
  const { rs } = run;
  const j = rs.judge!;
  const order = turnOrder(run.state);
  moveCards(run, { zone: J.sub }, { zone: J.usedA }, 'all', false);
  moveCards(run, { zone: J.prompt }, { zone: J.usedP }, 'all', false);
  const need = order.map((seat) => [seat, Math.max(0, HAND_SIZE - slots(run.state, { zone: 'hand', seat }).length)] as const);
  if (slots(run.state, { zone: J.answers }).length < need.reduce((t, [, n]) => t + n, 0) + (j.rando ? 2 : 0)) {
    moveCards(run, { zone: J.usedA }, { zone: J.answers }, 'all', false);
    emit(run, { type: 'shuffle', zone: { zone: J.answers } });
  }
  for (const [seat, n] of need) if (n) moveCards(run, { zone: J.answers }, { zone: 'hand', seat }, n, false);
  if (!slots(run.state, { zone: J.prompts }).length) {
    moveCards(run, { zone: J.usedP }, { zone: J.prompts }, 'all', false);
    emit(run, { type: 'shuffle', zone: { zone: J.prompts } });
  }
  Object.assign(j, { prompt: null, groups: null, subs: {}, votes: {}, judge: stepSeat(run.state, rs, j.judge ?? order[0]!, 1) });
  rs.round += 1;
  rs.phase = 'idle';
  moveCards(run, { zone: J.prompts }, { zone: J.prompt }, 1, true); // judgeEvent opens the round when it lands
  run.giveTurn(j.judge!);
}

/** Time ran out. Submitting: late players play their top card(s). Judging: the first (randomly placed) submission wins; voting: the votes so far count. */
function judgeTimeout(run: Run) {
  const { rs, state } = run;
  const j = rs.judge!;
  if (rs.phase === 'window') {
    if (j.vote) return tally(run);
    run.log.push('time ran out: the first card wins');
    return award(run, [ownerOf(j, 0)]);
  }
  const late = submitters(state, j).filter((s) => !j.subs[s] && s !== RANDO);
  run.log.push(`time ran out: cards played for ${late.join(', ')}`);
  for (const seat of late) {
    const ids = slots(run.state, { zone: 'hand', seat }).slice(-j.blanks).reverse().map((c) => c.id);
    if (ids.length === j.blanks) submitCards(run, seat, ids);
  }
  if (rs.phase !== 'play') return;
  // Someone had too few cards: go on with what is in.
  if (!Object.keys(j.subs).length) return nextJudgeRound(run);
  rs.phase = 'idle';
  emit(run, { type: 'shuffle', zone: { zone: J.sub } });
}

/** submit (a card per blank, from your hand) and pick (the judge's choice, or a vote). */
function judgeIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const { rs, state } = run;
  switch (ri.type) {
    case 'submit': {
      const j = rs.judge!;
      const hand = state.zones[zoneKey({ zone: 'hand', seat })]?.cards ?? [];
      if (ri.cards.length !== j.blanks) return `pick ${j.blanks} card${j.blanks > 1 ? 's' : ''}`;
      if (new Set(ri.cards).size !== ri.cards.length || !ri.cards.every((id) => hand.some((c) => c.id === id))) return 'pick cards from your hand';
      submitCards(run, seat, ri.cards);
      return null;
    }
    case 'pick': {
      const j = rs.judge!;
      if (!j.groups?.[ri.group]) return 'no such card';
      if (!j.vote) {
        award(run, [ownerOf(j, ri.group)]);
        return null;
      }
      if (ownerOf(j, ri.group) === seat) return 'vote for someone else’s card';
      j.votes[seat] = ri.group;
      if (turnOrder(state).every((s) => j.votes[s] !== undefined)) tally(run);
      return null;
    }
    default:
      return `you can't ${ri.type} now`;
  }
}

export const judge: PartyPattern<'judge'> = {
  name: 'judge',
  zones: Object.values(J),
  owns: (rs) => !!rs.judge,
  moveHint: 'pick cards and tap Submit',
  start: startJudge,
  allowed: judgeAllowed,
  event: judgeEvent,
  intent: judgeIntent,
  view: (rs) => ({ judge: judgeView(rs.judge!) }),
  // Submitting and judging run on the turn timer, else their own; between rounds the machine's default applies.
  deadline: (rs, turnSeconds) =>
    rs.phase === 'play' || rs.phase === 'window' ? { key: `judge:${rs.round}:${rs.phase}`, seconds: turnSeconds ?? (rs.phase === 'play' ? SUBMIT_SECONDS : JUDGE_SECONDS) } : null,
  timeout: (run) => {
    if (run.rs.phase === 'play' || run.rs.phase === 'window') judgeTimeout(run);
  },
};
