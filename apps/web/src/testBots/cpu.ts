import { engine } from '@cardtable/engine';
import { type RulesState, allowedIntents, applyRulesIntent, checkIntent, viewOf } from '@cardtable/rules';
import { type CardId, type GameDef, type GameIntent, type GameState, type Rng, type RulesIntent, type SeatId, parseTextCard, zoneKey } from '@cardtable/schema';
import { CPU_WORDS } from './words';

/**
 * CPU seats for test mode only. A CPU picks one move it is allowed to make right now that changes the game. Each
 * candidate is tried on a copy first (applyRulesIntent, or checkIntent + engine.apply for zone moves).
 *
 * To act like a person rather than a loop, a CPU makes each kind of move once per round: `memory` remembers the
 * (seat, round view, move kind) it has already played, so a choice like a Mafia target is made once, not flipped
 * every turn. Optional moves (flags) are skipped most of the time. Games with no rules engine (free play) get the turn
 * passed on. Nothing here decides the game; the engine does.
 */

const SUITS = ['S', 'H', 'D', 'C'] as const;
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
/** Candidates tried per pick, so a pick stays cheap even on big boards. */
const MAX_TRIES = 600;
/** Chance a CPU bothers to flag an answer when it could. */
const FLAG_CHANCE = 0.3;

const rand = (n: number) => Math.floor(Math.random() * n);
const shuffled = <T>(xs: readonly T[]): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/** Card ids in every zone that belongs to `seat` (its `each` zones) — what a CPU holds. */
const handOf = (state: GameState, seat: SeatId): CardId[] =>
  Object.entries(state.zones)
    .filter(([key]) => key.endsWith(`@${seat}`))
    .flatMap(([, z]) => z.cards.map((c) => c.id));
const cardsIn = (state: GameState, ref: { zone: string; seat?: SeatId }): CardId[] => state.zones[zoneKey(ref)]?.cards.map((c) => c.id) ?? [];

/** Forget old decisions once the memory gets big; a round's decisions never need to outlive it. */
export const MEMORY_MAX = 4000;

/**
 * A move for `seat` right now that changes the game, or null when the seat has nothing to do (not its turn, waiting on
 * others, already made its choice this round, or only the host can act). `memory` is the transport's record of choices.
 */
export function pickCpuIntent(
  def: GameDef,
  state: GameState,
  rs: RulesState | null,
  seat: SeatId,
  rng: Rng,
  memory: Set<string> = new Set(),
): GameIntent | RulesIntent | null {
  if (!rs) {
    // Free play: no rules engine, so the CPU just passes its turn on.
    if (state.turn !== seat) return null;
    const pass: GameIntent = { type: 'endTurn' };
    return engine.apply(state, seat, pass, rng).ok ? pass : null;
  }
  const allowed = allowedIntents(def, state, rs, seat);
  if (!allowed.length) return null;
  const types = new Set<string>(allowed.map((a) => a.type));
  const want = (t: string) => types.has('any') || types.has(t);
  /** This seat has not yet made a move of this kind in this round. */
  const fresh = (kind: string) => !memory.has(`${seat}|${roundKey(rs)}|${kind}`);
  const hand = shuffled(handOf(state, seat));
  const table = shuffled(Object.values(state.zones).flatMap((z) => z.cards.map((c) => c.id)));
  const others = state.seats.filter((s) => s.id !== seat && s.plays).map((s) => s.id);
  const options: RulesIntent[] = [];
  const moves: GameIntent[] = [];

  if (want('chooseSuit')) options.push(...SUITS.map((suit): RulesIntent => ({ type: 'chooseSuit', suit })));
  if (want('chooseTrump')) options.push(...SUITS.map((suit): RulesIntent => ({ type: 'chooseTrump', suit })));
  if (want('swapHands')) options.push(...others.map((s): RulesIntent => ({ type: 'swapHands', seat: s })));
  if (want('claim') && fresh('claim'))
    for (let k = 1; k <= Math.min(3, hand.length); k++) {
      options.push({ type: 'claim', cards: hand.slice(0, k) });
      options.push(...RANKS.map((rank): RulesIntent => ({ type: 'claim', cards: hand.slice(0, k), rank })));
    }
  if (want('bid') && fresh('bid')) for (let amount = 0; amount <= 13; amount++) options.push({ type: 'bid', amount });
  for (const t of ['pass', 'challenge', 'nextRound', 'endGame', 'spin', 'redraw', 'done', 'call', 'stock', 'autoStep'] as const)
    if (want(t) && fresh(t)) options.push({ type: t } as RulesIntent);
  if (want('continueGame') && fresh('continueGame')) options.push({ type: 'continueGame', extraRounds: 1 });
  if (want('choose') && fresh('choose')) options.push({ type: 'choose', dare: true }, { type: 'choose', dare: false });
  if (want('answer') && fresh('answer')) options.push({ type: 'answer', yes: true }, { type: 'answer', yes: false });
  if (want('target') && fresh('target')) options.push(...others.map((s): RulesIntent => ({ type: 'target', seat: s })));
  if (want('pick') && fresh('pick')) for (let group = 0; group < 8; group++) options.push({ type: 'pick', group });
  if (want('ask') && fresh('ask')) options.push(...[...hand, ...table.slice(0, 8)].map((card): RulesIntent => ({ type: 'ask', card })));
  if (want('submit') && fresh('submit')) {
    for (const id of hand.slice(0, 6)) options.push({ type: 'submit', cards: [id] });
    if (hand.length >= 2) options.push({ type: 'submit', cards: hand.slice(0, 2) });
  }
  if (want('passCards') && hand.length >= 3 && fresh('passCards')) options.push({ type: 'passCards', cards: hand.slice(0, 3) });
  if (want('check') && fresh('check'))
    for (const s of others) for (const prize of ['line1', 'line2', 'line3', 'corners', 'full', 'bingo'] as const) options.push({ type: 'check', seat: s, prize });
  if (want('golf')) {
    options.push({ type: 'golf', act: 'draw' }, { type: 'golf', act: 'take' });
    for (let slot = 0; slot < 6; slot++) options.push({ type: 'golf', act: 'flip', slot }, { type: 'golf', act: 'place', slot });
  }
  if (want('mark')) for (let n = 1; n <= 90; n++) options.push({ type: 'mark', n });
  if (want('flag') && fresh('flag') && Math.random() < FLAG_CHANCE) for (const s of others) for (let item = 0; item < 8; item++) options.push({ type: 'flag', seat: s, item });
  for (const a of allowed)
    if (a.type === 'move' && fresh('move'))
      for (const from of a.from) for (const id of cardsIn(state, from)) for (const to of a.to) moves.push({ type: 'move', from, to, cards: { ids: [id] } });

  // Moves between zones take the same checks as a player's move.
  for (const m of shuffled(moves).slice(0, MAX_TRIES)) {
    if (checkIntent(def, state, rs, seat, m).verdict === 'block') continue;
    const r = engine.apply(state, seat, m, rng);
    if (r.ok && r.events.length) return remember(memory, seat, rs, 'move', m);
  }
  // Written answers: one full list per round, longest first, so the list fits the round's categories.
  if (want('write') && fresh('write'))
    for (const letter of roundLetters(rs)) {
      const words = shuffled(CPU_WORDS[letter]!);
      const cats = categoryCount(rs);
      for (let k = Math.min(words.length, cats ?? words.length); k >= 1; k--) {
        const w: RulesIntent = { type: 'write', answers: words.slice(0, k) };
        if (applyRulesIntent(def, state, rs, seat, w).ok) return remember(memory, seat, rs, 'write', w);
      }
    }
  // Rules intents go through the rules engine; a move that leaves the rules state as it was is not a move.
  const before = JSON.stringify(rs);
  for (const r of shuffled(options).slice(0, MAX_TRIES)) {
    const res = applyRulesIntent(def, state, rs, seat, r);
    if (res.ok && JSON.stringify(res.rs) !== before) return remember(memory, seat, rs, r.type, r);
  }
  return null;
}

/** The round a CPU's choices belong to: the round number, the phase, and a game's own step (e.g. Mafia's night or day). */
function roundKey(rs: RulesState): string {
  const inner = Object.values(rs).find((v): v is { step: unknown } => !!v && typeof v === 'object' && 'step' in v);
  // A tied vote or a tied night pick starts the same step again: the last result tells a new attempt apart.
  const again = inner ? JSON.stringify([(inner as Record<string, unknown>).lastVote ?? null, (inner as Record<string, unknown>).revote ?? null]) : '';
  return `${rs.round}|${rs.phase}|${String(inner?.step ?? '')}|${again}`;
}

/** The letter a letter game is on this round (Name Place Animal Thing), else every letter. */
function roundLetters(rs: RulesState): string[] {
  // The round's letter card is an index into the game's letter list (the same lookup the rules use).
  const inner = Object.values(rs).find((v): v is { letter: unknown; letters: unknown } => !!v && typeof v === 'object' && 'letter' in v && 'letters' in v);
  const id = typeof inner?.letter === 'string' ? (inner.letter as CardId) : null;
  const n = id ? parseTextCard(id)?.n : undefined;
  const list = inner?.letters as string | unknown[] | undefined;
  const letter = n !== undefined && list !== undefined ? String(list[n] ?? '').toUpperCase() : '';
  return letter && CPU_WORDS[letter] ? [letter] : shuffled(Object.keys(CPU_WORDS));
}

/** How many categories a letter round has (Name Place Animal Thing), if the game is on one. */
function categoryCount(rs: RulesState): number | null {
  const inner = Object.values(rs).find((v): v is { cats: unknown } => !!v && typeof v === 'object' && 'cats' in v && 'letter' in v);
  return Array.isArray(inner?.cats) ? inner.cats.length : null;
}

/** Record that `seat` made a move of this kind in this round, then return the move. */
function remember<T extends GameIntent | RulesIntent>(memory: Set<string>, seat: SeatId, rs: RulesState, kind: string, move: T): T {
  if (memory.size > MEMORY_MAX) memory.clear();
  memory.add(`${seat}|${roundKey(rs)}|${kind}`);
  return move;
}
