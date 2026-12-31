import { type Event, type ImposterRole, type RulesIntent, type RulesView, type SeatId, parseTextCard } from '@cardtable/schema';
import { type RulesState, type Run, emit, isGm, moveCards, refill, turnOrder } from '../eval';
import { type Allowed, NO_CLOCK, type Pattern, type PartyPattern } from './contract';

// ---- imposter: civilians get the word, Imposters only a hint, Mr. White nothing → everyone looks → clues and argument → the group votes one out → … until a side wins → next word ----

/** The pattern's fixed table zones. `box` is only shuffled: the order of its cards deals the roles. */
const Z = { box: 'box', words: 'words', used: 'used' };
const POINTS = { civilians: 5, white: 10, hidden: 10 } as const;

type Imposter = NonNullable<RulesState['imposter']>;

/** Hidden players for `n` at the table: at least one, and civilians always outnumber them. Mr. White comes first: picking him is picking a mode. */
export function imposterCounts(n: number, want: { imposters: number; white: number }): Imposter['counts'] {
  const max = Math.max(1, Math.floor((n - 1) / 2));
  const white = Math.max(0, Math.min(want.white, max));
  const imposters = Math.max(0, Math.min(want.imposters, max - white));
  return imposters + white ? { imposters, white } : { imposters: 1, white: 0 };
}

/** Ignores capitals, spaces, a plural and, in longer words, one wrong letter. */
export function guessed(guess: string, word: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/(es|s)$/, '');
  const [a, b] = [norm(guess), norm(word)];
  if (!a) return false;
  if (a === b) return true;
  if (b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

function allowed(gm: boolean, t: Imposter, seat: SeatId): Allowed[] {
  switch (t.step) {
    case 'look':
      return t.alive.includes(seat) && !t.seen.includes(seat) ? [{ type: 'done' }] : [];
    case 'talk':
    case 'vote':
      return gm ? [{ type: 'target' }] : [];
    case 'guess':
      return t.last?.seat === seat ? [{ type: 'write' }, { type: 'done' }] : [];
    case 'out':
    case 'result':
      return gm ? [{ type: 'done' }] : [];
    default:
      return [];
  }
}

/** A new word and new roles. Both come from shuffles, so `event` finishes the deal when they land. */
function deal(run: Run) {
  Object.assign(run.rs.imposter!, { step: 'deal', cycle: 1, roles: {}, words: null, perm: null, seen: [], alive: turnOrder(run.state), out: [], last: null, result: null, first: null });
  refill(run, Z.words, Z.used, 1);
  emit(run, { type: 'shuffle', zone: { zone: Z.box } });
  moveCards(run, { zone: Z.words }, { zone: Z.used }, 1, false);
}

/** Roles and the first speaker, from the shuffle's order (uniformly random). */
function seatRoles(t: Imposter) {
  const order = t.alive;
  const perm = t.perm!.filter((n) => n < order.length);
  const { imposters, white } = t.counts;
  perm.forEach((at, i) => (t.roles[order[at]!] = i < imposters ? 'imposter' : i < imposters + white ? 'white' : 'civilian'));
  let first = perm.at(-1)!;
  // Mr. White has nothing to go on when speaking first: half as likely.
  if (t.roles[order[first]!] === 'white' && t.perm![1]! % 2) first = (first + 1) % order.length;
  t.first = order[first]!;
  t.perm = null;
  t.step = 'look';
}

function allSeen(t: Imposter) {
  if (t.step === 'look' && t.alive.every((s) => t.seen.includes(s))) t.step = 'talk';
}

function win(run: Run, winner: 'civilians' | 'white' | 'hidden', scorers: SeatId[]) {
  const t = run.rs.imposter!;
  for (const s of scorers) t.scores[s] = (t.scores[s] ?? 0) + POINTS[winner];
  t.result = { winner, ...t.words!, roles: t.roles };
  t.step = 'result';
}

/** Has a side won? Every hidden player out: civilians. One civilian (or none) left: the hidden players still in. */
function check(run: Run): boolean {
  const t = run.rs.imposter!;
  const hidden = t.alive.filter((s) => t.roles[s] !== 'civilian');
  if (!hidden.length) win(run, 'civilians', Object.keys(t.roles).filter((s) => t.roles[s] === 'civilian' && turnOrder(run.state).includes(s)));
  else if (t.alive.length - hidden.length <= 1) win(run, 'hidden', hidden);
  else return false;
  return true;
}

/** Mr. White's one guess (null = passed): right wins the round at once. */
function answer(run: Run, guess: string | null) {
  const t = run.rs.imposter!;
  t.last!.guess = guess;
  if (guess && guessed(guess, t.words!.word)) return win(run, 'white', [t.last!.seat]);
  if (!check(run)) t.step = 'out';
}

function finish(run: Run) {
  const { rs } = run;
  const t = rs.imposter!;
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
  const t = rs.imposter!;
  switch (ri.type) {
    case 'done':
      if (t.step === 'look') {
        t.seen.push(seat);
        allSeen(t);
      } else if (t.step === 'guess') answer(run, null);
      else if (t.step === 'out') {
        // Next cycle, same word: the next player still in speaks first.
        const order = turnOrder(run.state);
        const at = order.indexOf(t.first!);
        t.first = [...order.slice(at + 1), ...order.slice(0, at + 1)].find((s) => t.alive.includes(s)) ?? null;
        t.cycle += 1;
        t.step = 'talk';
      } else if (rs.round >= t.rounds) finish(run);
      else {
        rs.round += 1;
        t.round = rs.round;
        deal(run);
      }
      return null;
    case 'target': {
      if (!t.alive.includes(ri.seat)) return 'pick a player who is still in';
      const role = t.roles[ri.seat]!;
      t.alive = t.alive.filter((s) => s !== ri.seat);
      t.out.push({ seat: ri.seat, role });
      t.last = { seat: ri.seat, role, guess: null };
      if (role === 'white') t.step = 'guess';
      else if (!check(run)) t.step = 'out';
      return null;
    }
    case 'write': {
      const text = (ri.answers[0] ?? '').trim().slice(0, 40);
      if (!text) return 'type a guess';
      answer(run, text);
      return null;
    }
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function event(run: Run, e: Event) {
  const t = run.rs.imposter!;
  if (t.step === 'deal') {
    if (e.kind === 'shuffled' && e.zone.zone === Z.box) t.perm = e.cards.map((c) => parseTextCard(c.id)).filter((c) => c?.kind === 'A').map((c) => c!.n);
    if (e.kind === 'moved' && e.actor === null && e.to.zone === Z.used && e.cards.length && run.def.deck.base === 'text') {
      const [word = '', hint = ''] = (run.def.deck.text?.prompts[parseTextCard(e.cards.at(-1)!.id)?.n ?? -1] ?? '').split('|');
      t.words = { word, hint };
    }
    if (t.perm && t.words) seatRoles(t);
  }
  if (e.kind !== 'seatRemoved' || t.step === 'over') return;
  t.seen = t.seen.filter((s) => s !== e.seat);
  if (!t.alive.includes(e.seat)) {
    // A caught Mr. White who leaves has passed.
    if (t.step === 'guess' && t.last?.seat === e.seat) answer(run, null);
    return;
  }
  t.alive = t.alive.filter((s) => s !== e.seat);
  // shortcut: a removal while the cards are still shuffling leaves the deal to the players left; the deal is instant.
  if (t.step === 'deal' || t.step === 'result') return;
  t.out.push({ seat: e.seat, role: t.roles[e.seat] ?? 'civilian' });
  if (t.step !== 'guess' && check(run)) return;
  allSeen(t);
}

/** Public part, plus each seat's own role and word or hint (the engine sends every phone only its own). */
function view({ roles, words, perm: _perm, ...t }: Imposter): Pick<RulesView, 'imposter' | 'imposterMine'> {
  const mine: NonNullable<RulesView['imposterMine']> = {};
  if (words) for (const [s, role] of Object.entries(roles)) mine[s] = { role, word: role === 'civilian' ? words.word : null, hint: role === 'imposter' && t.hints ? words.hint : null };
  return { imposter: t, imposterMine: mine };
}

export const imposter: PartyPattern<'imposter'> = {
  name: 'imposter',
  zones: Object.values(Z),
  owns: (rs) => !!rs.imposter,
  moveHint: 'use the buttons',
  start(run, p: Extract<Pattern, { pattern: 'imposter' }>) {
    const counts = imposterCounts(turnOrder(run.state).length, p);
    if (counts.imposters !== p.imposters || counts.white !== p.white) run.log.push(`roles adjusted: ${counts.imposters} imposters, ${counts.white} Mr. White`);
    run.rs.phase = 'play';
    run.rs.imposter = { step: 'deal', round: 1, rounds: p.rounds, cycle: 1, seconds: p.seconds, hints: p.hints, counts, roles: {}, words: null, perm: null, alive: [], seen: [], first: null, out: [], last: null, scores: {}, result: null };
    deal(run);
  },
  allowed: (state, rs, seat) => allowed(isGm(state, seat), rs.imposter!, seat),
  event,
  intent,
  view: (rs) => view(rs.imposter!),
  deadline: (rs) => (rs.imposter?.step === 'talk' ? { key: `imposter:${rs.imposter.round}:${rs.imposter.cycle}`, seconds: rs.imposter.seconds } : NO_CLOCK),
  timeout(run) {
    if (run.rs.imposter?.step === 'talk') run.rs.imposter.step = 'vote';
  },
};
