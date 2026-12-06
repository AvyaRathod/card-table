import { type Event, type GameState, type RulesIntent, type SeatId, parseTextCard } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type PartyPattern } from './contract';

// ---- npat (Name Place Animal Thing / Categories): a letter and categories go up → everyone types an answer per
// category, secretly, against the clock → all answers show, scored; players flag bad ones → the host moves on ----

/** The npat pattern's fixed table zones: the letter deck, the category deck, and what is up this round. */
const Z = { letters: 'letters', usedLetters: 'usedLetters', letter: 'letter', cats: 'cats', usedCats: 'usedCats', round: 'round' };
/** Points for a valid answer nobody else wrote, and for one someone else also wrote. */
export const UNIQUE = 10;
export const SHARED = 5;

type Npat = NonNullable<RulesState['npat']>;
type Last = NonNullable<Npat['last']>;

/** How an answer is compared: trimmed, lower case, single spaces, no "the "/"a " in front. */
export const normalAnswer = (a: string) =>
  a
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^(the|a|an) /, '');

/**
 * Each player's points per category: 0 if empty, not starting with `letter`, or flagged by more than half of the
 * other `players`; else UNIQUE, or SHARED when another valid answer to that category is the same.
 */
export function npatPoints(last: Pick<Last, 'cats' | 'answers' | 'flags'>, letter: string, players: number): Record<SeatId, number[]> {
  const l = letter.toLowerCase();
  const others = Math.max(1, players - 1);
  const ok = (s: SeatId, i: number) => {
    const a = normalAnswer(last.answers[s]?.[i] ?? '');
    return a.length > 0 && a.startsWith(l) && (last.flags[s]?.[i]?.length ?? 0) * 2 <= others ? a : null;
  };
  const out: Record<SeatId, number[]> = {};
  for (const s of Object.keys(last.answers))
    out[s] = last.cats.map((_, i) => {
      const a = ok(s, i);
      if (!a) return 0;
      return Object.keys(last.answers).some((o) => o !== s && ok(o, i) === a) ? SHARED : UNIQUE;
    });
  return out;
}

const letterOf = (t: Npat, id: string) => t.letters[parseTextCard(id)?.n ?? -1] ?? '';

function allowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.npat!;
  const playing = turnOrder(state).includes(seat);
  if (t.step === 'write') return playing && t.letter && t.cats.length ? (t.done.includes(seat) ? [{ type: 'write' }] : [{ type: 'write' }, { type: 'done' }]) : [];
  if (t.step === 'review') return [...(playing ? [{ type: 'flag' as const }] : []), ...(isGm(state, seat) ? [{ type: 'done' as const }] : [])];
  return [];
}

/** A new round: the next letter and `pick` categories go up (face up; their ids are read when they land, in `event`). */
function newRound(run: Run) {
  const t = run.rs.npat!;
  const pick = t.pick;
  Object.assign(t, { step: 'write', letter: null, cats: [], done: [], drafts: {} });
  refill(run, Z.letters, Z.usedLetters, 1);
  moveCards(run, { zone: Z.letters }, { zone: Z.letter }, 1, true);
  refill(run, Z.cats, Z.usedCats, pick);
  moveCards(run, { zone: Z.cats }, { zone: Z.round }, pick, true);
}

/** Writing is over (everyone done, or the clock): every answer shows with its points. */
function endWriting(run: Run) {
  const t = run.rs.npat!;
  const order = turnOrder(run.state);
  const answers = Object.fromEntries(order.map((s) => [s, t.cats.map((_, i) => t.drafts[s]?.[i] ?? '')]));
  const last = { letter: t.letter!, cats: t.cats, answers, flags: {}, points: {} };
  t.last = { ...last, points: npatPoints(last, letterOf(t, t.letter!), order.length) };
  Object.assign(t, { step: 'review', done: [], drafts: {} });
}

function allDone(run: Run) {
  const t = run.rs.npat!;
  const order = turnOrder(run.state);
  if (t.step === 'write' && t.letter && order.length && order.every((s) => t.done.includes(s))) endWriting(run);
}

/** The reviewed round's points go on the scores. */
function bank(t: Npat) {
  if (!t.last) return;
  for (const [s, pts] of Object.entries(t.last.points)) t.scores[s] = (t.scores[s] ?? 0) + pts.reduce((a, b) => a + b, 0);
}

function finish(run: Run) {
  const { rs } = run;
  const t = rs.npat!;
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
  const t = rs.npat!;
  switch (ri.type) {
    case 'write':
      t.drafts[seat] = ri.answers.slice(0, t.cats.length);
      return null;
    case 'done':
      if (t.step === 'write') {
        t.done = [...t.done, seat];
        allDone(run);
        return null;
      }
      bank(t);
      if (rs.round >= t.rounds || turnOrder(run.state).length < 2) {
        finish(run);
        return null;
      }
      moveCards(run, { zone: Z.letter }, { zone: Z.usedLetters }, 'all', false);
      moveCards(run, { zone: Z.round }, { zone: Z.usedCats }, 'all', false);
      rs.round += 1;
      newRound(run);
      return null;
    case 'flag': {
      const last = t.last!;
      if (ri.seat === seat) return 'flag someone else’s answer';
      if (!normalAnswer(last.answers[ri.seat]?.[ri.item] ?? '')) return 'there is no answer there to flag';
      const row = (last.flags[ri.seat] ??= last.cats.map(() => []));
      const by = row[ri.item] ?? [];
      row[ri.item] = by.includes(seat) ? by.filter((s) => s !== seat) : [...by, seat];
      last.points = npatPoints(last, letterOf(t, last.letter), turnOrder(run.state).length);
      return null;
    }
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.npat!;
  if (e.kind === 'moved' && e.actor === null && e.cards.length) {
    if (e.to.zone === Z.letter) t.letter = e.cards.at(-1)!.id;
    // Categories show in deck order (Name, Place, Animal, Thing stay in that order).
    if (e.to.zone === Z.round) t.cats = e.cards.map((c) => c.id).sort((a, b) => (parseTextCard(a)?.n ?? 0) - (parseTextCard(b)?.n ?? 0));
  }
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  delete t.drafts[e.seat];
  t.done = t.done.filter((s) => s !== e.seat);
  if (turnOrder(run.state).length < 2) {
    if (t.step === 'review') bank(t);
    finish(run);
  } else allDone(run);
}

/** Who is done is public; what anyone wrote reaches only their own phone until the round ends. */
function view(rs: RulesState) {
  const { drafts, letters: _letters, pick: _pick, ...t } = rs.npat!;
  return { npat: t, drafts };
}

export const npat: PartyPattern<'npat'> = {
  name: 'npat',
  zones: Object.values(Z),
  owns: (rs) => !!rs.npat,
  moveHint: 'type your answers',
  start(run, p) {
    run.rs.phase = 'play';
    run.rs.npat = { step: 'write', rounds: p.rounds, seconds: p.seconds, letter: null, cats: [], done: [], last: null, scores: {}, drafts: {}, letters: p.letters, pick: p.pick };
    newRound(run);
  },
  allowed,
  event,
  intent,
  view,
  deadline: (rs) => (rs.npat?.step === 'write' ? { key: `npat:${rs.round}:write`, seconds: rs.npat.seconds } : NO_CLOCK),
  timeout(run) {
    if (run.rs.npat?.step === 'write' && run.rs.npat.letter) endWriting(run);
  },
};
