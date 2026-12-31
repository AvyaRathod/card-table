import { engine } from '@cardtable/engine';
import { FOUR_COLS, baghLegal, reversiMoves, latAll, latHeld, type RulesState, WHO_FACES, WHO_TRAITS, allowedIntents, applyRulesIntent, caboValue, checkIntent, elevensTakes, landPayment, patternOf, scatBest, sameMatch, sameSymbols, viewOf } from '@cardtable/rules';
import { type CardId, type GameDef, type GameIntent, type GameState, type Rng, type RulesIntent, type SeatId, landFace, parseTextCard, zoneKey } from '@cardtable/schema';
import { kriegOrders } from '../bots/krieg';
import { randomFleet } from '../table/SeaBattle';
import { type Draft, nextStep } from '../table/landPlays';
import { CPU_WORDS } from './words';

/**
 * CPU seats for test mode only. A CPU picks one move it is allowed to make right now that changes the game. Each
 * candidate is tried on a copy first (applyRulesIntent, or checkIntent + engine.apply for zone moves).
 *
 * To act like a person rather than a loop, a CPU makes each kind of move once per round: `memory` remembers the
 * (seat, round view, move kind) it has already played, so a choice like a Mafia target is made once, not flipped
 * every turn. Card games are the exception: there, each turn is a new choice. Optional moves (flags) are skipped most of the time. Games with no rules engine (free play) get the turn
 * passed on. Nothing here decides the game; the engine does.
 */

const SUITS = ['S', 'H', 'D', 'C'] as const;
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
/** Candidates tried per pick, so a pick stays cheap even on big boards. */
const MAX_TRIES = 600;
/** Chance a CPU bothers to flag an answer when it could. */
const FLAG_CHANCE = 0.3;

const CARD_PATTERNS = new Set<string>(['free', 'draw-discard', 'play-or-draw', 'play-and-claim', 'trick']);
const TURN_MOVES = new Set(['move', 'claim', 'bid', 'pass']);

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
  /** In a card game every turn is a new decision: one card per trick, one bid per time round the table. */
  const cardTurn = state.turn === seat && CARD_PATTERNS.has(patternOf(def).pattern);
  /** This seat has not yet made a move of this kind in this round. */
  const fresh = (kind: string) => (cardTurn && TURN_MOVES.has(kind)) || !memory.has(`${seat}|${roundKey(rs)}|${kind}`);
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
  if (want('speed')) {
    const { hands, piles } = rs.speed!;
    for (const card of hands[seat]!) piles.forEach((on, pile) => card && on && options.push({ type: 'speed', card, pile, on: on.card }));
  }
  if (want('elevens')) {
    // The most cards it can take, else any card it may lay down.
    const { centre, hands } = rs.elevens!;
    const plays = shuffled(hands[seat]!).flatMap((card) => [[], ...elevensTakes(centre, card)].map((take) => ({ type: 'elevens' as const, card, take })));
    return plays.sort((a, b) => b.take.length - a.take.length).find((p) => applyRulesIntent(def, state, rs, seat, p).ok) ?? null;
  }
  if (want('boom')) options.push({ type: 'boom', act: 'draw' }, ...rs.boom!.hands[seat]!.map((card): RulesIntent => ({ type: 'boom', act: 'play', card })));
  if (want('scat')) options.push(scatMove(rs, seat));
  if (want('golf')) {
    options.push({ type: 'golf', act: 'draw' }, { type: 'golf', act: 'take' });
    for (let slot = 0; slot < 6; slot++) options.push({ type: 'golf', act: 'flip', slot }, { type: 'golf', act: 'place', slot });
  }
  if (want('cabo')) options.push(...caboMoves(rs, seat, others));
  if (want('cover')) {
    const up = rs.ten!.spots.map((s) => s.card);
    options.push(...up.flatMap((a, i) => up.slice(i + 1).map((b): RulesIntent => ({ type: 'cover', cards: [a, b] }))), ...up.map((_, spot): RulesIntent => ({ type: 'lay', spot })));
  }
  if (rs.goose && want('spin')) options.push({ type: 'spin' }); // every turn is one throw
  if (want('bagh')) options.push(...baghLegal(rs.bagh!).ok.map((m): RulesIntent => ({ type: 'bagh', from: m.from, to: m.to })));
  if (rs.reversi && want('disc')) options.push(...reversiMoves(rs.reversi, seat).map((at): RulesIntent => ({ type: 'disc', at })));
  if (want('drop')) for (let col = 0; col < FOUR_COLS; col++) options.push({ type: 'drop', col });
  if (want('latrunculi')) {
    const l = rs.latrunculi!;
    const act = (at: number, how: 'place' | 'take' | 'move', to?: number): RulesIntent => ({ type: 'latrunculi', act: how, at, ...(to !== undefined && { to }) });
    if (l.step === 'place') options.push(...l.cells.flatMap((s, i) => (s ? [] : [act(i, 'place')])));
    else options.push(...latHeld(l, seat).map((i) => act(i, 'take')), ...latAll(l, seat).map(([from, to]) => act(from, 'move', to)));
  }
  if (want('fleet') && fresh('fleet')) options.push({ type: 'fleet', ships: randomFleet() });
  if (want('orders')) options.push({ type: 'orders', send: true, orders: kriegOrders('easy', viewOf(rs).kriegMine![seat]!, seat === rs.krieg!.order[1], rs.krieg!.turn) });
  if (want('fire')) {
    const { order, fired, salvo } = rs.battle!;
    const open = shuffled(Array.from({ length: 100 }, (_, i) => i).filter((c) => !fired[order.find((s) => s !== seat)!]!.includes(c)));
    for (let n = salvo ? 5 : 1; n; n--) options.push({ type: 'fire', cells: open.slice(0, n) });
  }
  if (want('who')) options.push(...whoMoves(rs, seat));
  if (want('same')) return sameMove(rs, seat);
  if (want('land')) return landMove(def, state, rs, seat);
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

/** Scat: knock on a good hand, take the discard if it helps, else draw; then throw the card that is missed least. */
function scatMove(rs: RulesState, seat: SeatId): RulesIntent {
  const g = rs.scat!;
  const hand = g.hands[seat]!;
  const now = scatBest(hand);
  if (g.taken) return { type: 'scat', act: 'discard', card: hand.find((c) => !now.keep.includes(c))! };
  if (!g.knocker && now.score >= 25) return { type: 'scat', act: 'knock' };
  return { type: 'scat', act: scatBest([...hand, g.pile.at(-1)!]).score > now.score ? 'take' : 'draw' };
}

/** Cabo: look, get ready, then any move the turn's stage allows; Cabo is called only on a low hand. */
function caboMoves(rs: RulesState, seat: SeatId, others: SeatId[]): RulesIntent[] {
  const c = rs.cabo!;
  const slotsOf = (s: SeatId) => (c.hands[s] ?? []).flatMap((card, slot) => (card ? [slot] : []));
  const mine = slotsOf(seat);
  const theirs = others.flatMap((s) => slotsOf(s).map((slot) => ({ seat: s, slot })));
  if (c.step === 'reveal') return [{ type: 'cabo', act: 'next' }];
  if (c.step === 'peek') return [{ type: 'cabo', act: 'ready' }, ...mine.map((slot): RulesIntent => ({ type: 'cabo', act: 'look', slot }))];
  if (c.stage === 'start') {
    const low = mine.reduce((n, slot) => n + caboValue(c.hands[seat]![slot]!), 0) <= 10;
    return low && !c.caller ? [{ type: 'cabo', act: 'call' }] : [{ type: 'cabo', act: 'draw' }, { type: 'cabo', act: 'take' }];
  }
  if (c.stage === 'drawn') return [{ type: 'cabo', act: 'discard' }, { type: 'cabo', act: 'use' }, ...mine.map((slot): RulesIntent => ({ type: 'cabo', act: 'keep', slots: [slot] }))];
  if (c.action === 'peek') return mine.map((slot) => ({ type: 'cabo', act: 'look', slot }));
  if (c.action === 'spy') return theirs.map((t) => ({ type: 'cabo', act: 'look', ...t }));
  return theirs.map((t) => ({ type: 'cabo', act: 'swap', slot: mine[rand(mine.length)]!, seat: t.seat, other: t.slot }));
}

/** Who Is It?: answer truthfully, turn down the faces ruled out, ask something new; name a face once no question helps. */
function whoMoves(rs: RulesState, seat: SeatId): RulesIntent[] {
  const w = rs.who!;
  if (w.step === 'answer' && w.ask!.seat !== seat) {
    const yes = w.ask!.trait === undefined ? rand(2) === 1 : WHO_TRAITS[w.ask!.trait]!.is(WHO_FACES[w.faces[seat]!]!);
    return [{ type: 'who', act: yes ? 'yes' : 'no' }];
  }
  const up = WHO_FACES.flatMap((_, n) => (w.down[seat]!.includes(n) ? [] : [n]));
  const out = up.filter((n) => w.log.some((q) => q.seat === seat && q.trait !== null && WHO_TRAITS[q.trait]!.is(WHO_FACES[n]!) !== q.yes));
  if (out.length) return out.map((n) => ({ type: 'who', act: 'flip', n }));
  if (w.step !== 'ask' || w.turn !== seat) return [];
  const useful = WHO_TRAITS.flatMap((t, n) => (up.some((i) => t.is(WHO_FACES[i]!)) && up.some((i) => !t.is(WHO_FACES[i]!)) ? [n] : []));
  if (useful.length) return useful.map((n) => ({ type: 'who', act: 'trait', n }));
  // One face left, or none after a wrong answer from the other player.
  return (up.length ? up : WHO_FACES.map((_, n) => n)).map((n) => ({ type: 'who', act: 'guess', n }));
}

/** Same Same: each look finds the picture now and then, or a wrong one; most looks find nothing yet (null). */
function sameMove(rs: RulesState, seat: SeatId): RulesIntent | null {
  const g = rs.same!;
  const card = g.centre!;
  const luck = Math.random() * (g.order.length - 1);
  const match = sameMatch(card, g.tops[seat]!);
  if (luck < 0.4) return { type: 'same', card, symbol: match };
  return luck < 0.46 ? { type: 'same', card, symbol: sameSymbols(card).find((s) => s !== match)! } : null;
}

/** Land Grab: streets first, then anything playable, else the bank; answers the plain way, with a No Way! now and then. */
function landMove(def: GameDef, state: GameState, rs: RulesState, seat: SeatId): RulesIntent | null {
  const { land: g, hands } = viewOf(rs);
  const hand = hands![seat]!;
  const tries: Omit<Extract<RulesIntent, { type: 'land' }>, 'type'>[] = [];
  const a = g!.asks.find((x) => x.wait === seat);
  if (a) {
    if (rand(2)) tries.push({ act: 'no', seat: a.seat });
    const others = g!.order.filter((s) => s !== seat);
    const cards = a.kind === 'shareBank' ? g!.tables[seat]!.bank : g!.tables[seat]!.sets.flatMap((s) => s.cards);
    if (a.kind === 'pay' && !a.blocked) tries.push({ act: 'pay', cards: landPayment(g!.tables[seat]!, a.due!) });
    tries.push({ act: 'ok', seat: a.seat }, { act: 'share', card: cards[0]!, picks: Object.fromEntries(cards.slice(1).map((c) => [c, others[rand(others.length)]!])) });
  } else if (g!.step === 'discard') tries.push({ act: 'discard', cards: shuffled(hand).slice(0, hand.length - 7) });
  else {
    const isStreet = (c: CardId) => ['street', 'wild'].includes(landFace(c).kind);
    const pool = g!.gift?.seat === seat ? [g!.gift.card] : shuffled(hand).sort((x, y) => Number(isStreet(y)) - Number(isStreet(x)));
    if (g!.step === 'settle') tries.push({ act: 'give', card: pool[0]! });
    for (const card of pool) {
      let draft: Draft = {};
      for (;;) {
        const s = nextStep(g!, seat, hand, card, draft, String);
        if ('options' in s) draft = s.options[rand(s.options.length)]!.draft;
        else {
          if ('ready' in s) tries.push({ act: 'play', card, ...draft });
          break;
        }
      }
    }
    tries.push(...pool.map((card) => ({ act: 'bank' as const, card })), { act: 'end' });
  }
  return tries.map((t): RulesIntent => ({ type: 'land', ...t })).find((t) => applyRulesIntent(def, state, rs, seat, t).ok) ?? null;
}

/** The round a CPU's choices belong to: the round number, the phase, and a game's own step (e.g. Mafia's night or day). */
function roundKey(rs: RulesState): string {
  const inner = Object.values(rs).find((v): v is { step: unknown } => !!v && typeof v === 'object' && 'step' in v);
  // A tied vote or a tied night pick starts the same step again: the last result tells a new attempt apart. So does the count of turns.
  const again = inner ? JSON.stringify([(inner as Record<string, unknown>).lastVote ?? null, (inner as Record<string, unknown>).revote ?? null, (inner as Record<string, unknown>).turns ?? null]) : '';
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
