import { engine } from '@cardtable/engine';
import { type RulesState, allowedIntents, applyRulesIntent, checkIntent } from '@cardtable/rules';
import { type CardId, type GameDef, type GameIntent, type GameState, type Rng, type RulesIntent, type SeatId, zoneKey } from '@cardtable/schema';

/**
 * CPU seats for test mode only. Each CPU picks a move it is allowed to make right now and that changes the game: the
 * rules engine says which kinds of move the seat may make (allowedIntents), each candidate is tried on a copy first
 * (applyRulesIntent, or checkIntent + engine.apply for zone moves), and the first one that is legal and changes something
 * is returned. Games with no rules engine (free play) get the turn passed on. Nothing here decides the game; the engine does.
 */

const SUITS = ['S', 'H', 'D', 'C'] as const;
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
/** Written answers start with one of these letters, so some candidate fits a letter-based prompt. */
const LETTERS = 'ABCDEFGHIJKLMNOPRSTUVW';
/** Candidates tried per pick, so a pick stays cheap even on big boards. */
const MAX_TRIES = 600;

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

/** A move for `seat` right now that changes the game, or null when the seat has nothing to do (not its turn, waiting on others, or only the host can act). */
export function pickCpuIntent(def: GameDef, state: GameState, rs: RulesState | null, seat: SeatId, rng: Rng): GameIntent | RulesIntent | null {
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
  const hand = shuffled(handOf(state, seat));
  const table = shuffled(Object.values(state.zones).flatMap((z) => z.cards.map((c) => c.id)));
  const others = state.seats.filter((s) => s.id !== seat && s.plays).map((s) => s.id);
  const options: RulesIntent[] = [];
  const moves: GameIntent[] = [];

  if (want('chooseSuit')) options.push(...SUITS.map((suit): RulesIntent => ({ type: 'chooseSuit', suit })));
  if (want('chooseTrump')) options.push(...SUITS.map((suit): RulesIntent => ({ type: 'chooseTrump', suit })));
  if (want('swapHands')) options.push(...others.map((s): RulesIntent => ({ type: 'swapHands', seat: s })));
  if (want('claim'))
    for (let k = 1; k <= Math.min(3, hand.length); k++) {
      options.push({ type: 'claim', cards: hand.slice(0, k) });
      options.push(...RANKS.map((rank): RulesIntent => ({ type: 'claim', cards: hand.slice(0, k), rank })));
    }
  if (want('bid')) for (let amount = 0; amount <= 13; amount++) options.push({ type: 'bid', amount });
  for (const t of ['pass', 'challenge', 'nextRound', 'endGame', 'spin', 'redraw', 'done', 'call', 'stock', 'autoStep'] as const) if (want(t)) options.push({ type: t } as RulesIntent);
  if (want('continueGame')) options.push({ type: 'continueGame', extraRounds: 1 });
  if (want('choose')) options.push({ type: 'choose', dare: true }, { type: 'choose', dare: false });
  if (want('answer')) options.push({ type: 'answer', yes: true }, { type: 'answer', yes: false });
  if (want('target')) options.push(...others.map((s): RulesIntent => ({ type: 'target', seat: s })));
  if (want('pick')) for (let group = 0; group < 8; group++) options.push({ type: 'pick', group });
  if (want('ask')) options.push(...[...hand, ...table.slice(0, 8)].map((card): RulesIntent => ({ type: 'ask', card })));
  if (want('submit')) {
    for (const id of hand.slice(0, 6)) options.push({ type: 'submit', cards: [id] });
    if (hand.length >= 2) options.push({ type: 'submit', cards: hand.slice(0, 2) });
  }
  if (want('passCards') && hand.length >= 3) options.push({ type: 'passCards', cards: hand.slice(0, 3) });
  if (want('check')) for (const s of others) for (const prize of ['line1', 'line2', 'line3', 'corners', 'full', 'bingo'] as const) options.push({ type: 'check', seat: s, prize });
  if (want('mark')) for (let n = 1; n <= 90; n++) options.push({ type: 'mark', n });
  if (want('write')) for (const L of LETTERS) for (let k = 1; k <= 8; k++) options.push({ type: 'write', answers: Array.from({ length: k }, (_, i) => `${L}${'a'.repeat(i + 2)}`) });
  if (want('flag')) for (const s of others) for (let item = 0; item < 8; item++) options.push({ type: 'flag', seat: s, item });
  for (const a of allowed)
    if (a.type === 'move')
      for (const from of a.from) for (const id of cardsIn(state, from)) for (const to of a.to) moves.push({ type: 'move', from, to, cards: { ids: [id] } });

  // Moves between zones take the same checks as a player's move.
  for (const m of shuffled(moves).slice(0, MAX_TRIES)) {
    if (checkIntent(def, state, rs, seat, m).verdict === 'block') continue;
    const r = engine.apply(state, seat, m, rng);
    if (r.ok && r.events.length) return m;
  }
  // Rules intents go through the rules engine; a move that leaves the rules state as it was is not a move.
  const before = JSON.stringify(rs);
  for (const r of shuffled(options).slice(0, MAX_TRIES)) {
    const res = applyRulesIntent(def, state, rs, seat, r);
    if (res.ok && JSON.stringify(res.rs) !== before) return r;
  }
  return null;
}
