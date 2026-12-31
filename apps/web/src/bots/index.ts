/**
 * The computer opponent of the two-player games (easy, medium, hard). A bot uses only what a person in its seat could
 * know: its own cards, what lies open, and (hard) what it has seen go by. Never the other hand, fleet or face.
 */
import { BAGH_EATEN, type BaghMove, type BaghSide, baghAfter, baghLegal, baghMoves, baghSide, baghTrapped, BATTLE_SHIPS, BATTLE_SIZE, FOUR_COLS, FOUR_ROWS, REVERSI_SIZE, type LatBoard, type RulesState, WHO_FACES, WHO_TRAITS, checkIntent, fourLine, reversiMoves, reversiCatch, latAll, latHeld, latLeft, latMoves, latStep, shipArea, shipCells, speedFits, strength, tenPair, viewOf } from '@cardtable/rules';
import { type CardId, type GameDef, type GameIntent, type GameState, type Rng, type RulesIntent, type SeatId, parseCardId } from '@cardtable/schema';
import { randomFleet } from '../table/SeaBattle';
import { kriegOrders } from './krieg';

export const BOT_GAMES = new Set(['german-whist', 'speed', 'ten-rush', 'four-in-a-row', 'bagh-chal', 'reversi', 'latrunculi', 'sea-battle', 'kriegsspiel', 'who-is-it']);
export const BOT_LEVELS = [
  { id: 'easy', name: 'Easy', about: 'Slow, and often misses things.' },
  { id: 'medium', name: 'Medium', about: 'Plays sensibly.' },
  { id: 'hard', name: 'Hard', about: 'Fast, thinks ahead and remembers what it has seen.' },
] as const;
export type BotLevel = (typeof BOT_LEVELS)[number]['id'];

/** How long a card must have been on the table before the computer reacts to it (Speed and Ten Rush). */
const REACT_MS: Record<string, Record<BotLevel, number>> = {
  speed: { easy: 3200, medium: 2000, hard: 1100 },
  ten: { easy: 3600, medium: 2300, hard: 1300 },
};

const any = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
const best = <T>(xs: readonly T[], score: (x: T) => number): T => {
  const scored = xs.map((x) => [score(x), x] as const);
  const top = Math.max(...scored.map(([s]) => s));
  return any(scored.filter(([s]) => s === top))[1];
};

// ---- Four in a Row ----

type Cells = (SeatId | null)[];
const drop = (cells: Cells, col: number) => {
  let at = (FOUR_ROWS - 1) * FOUR_COLS + col;
  while (at >= 0 && cells[at]) at -= FOUR_COLS;
  return at;
};
const COLS = [3, 2, 4, 1, 5, 0, 6];
/** Every run of four squares. */
const WINDOWS = Array.from({ length: FOUR_ROWS * FOUR_COLS }, (_, at) => at).flatMap((at) =>
  ([[0, 1], [1, 0], [1, 1], [1, -1]] as const).flatMap(([dr, dc]) => {
    const r = Math.floor(at / FOUR_COLS) + 3 * dr;
    const c = (at % FOUR_COLS) + 3 * dc;
    return r < FOUR_ROWS && c >= 0 && c < FOUR_COLS ? [[0, 1, 2, 3].map((k) => at + k * (dr * FOUR_COLS + dc))] : [];
  }),
);
function boardScore(cells: Cells, me: SeatId): number {
  let n = 0;
  for (const w of WINDOWS) {
    let mine = 0;
    let theirs = 0;
    for (const i of w) if (cells[i]) cells[i] === me ? mine++ : theirs++;
    if (mine && !theirs) n += mine ** 3;
    if (theirs && !mine) n -= theirs ** 3;
  }
  return n;
}
function search(cells: Cells, me: SeatId, foe: SeatId, depth: number, alpha: number, beta: number): number {
  let full = true;
  for (const col of COLS) {
    const at = drop(cells, col);
    if (at < 0) continue;
    full = false;
    cells[at] = me;
    const v = fourLine(cells, at) ? 1e6 + depth : depth <= 1 ? boardScore(cells, me) : -search(cells, foe, me, depth - 1, -beta, -alpha);
    cells[at] = null;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return full ? 0 : alpha;
}
export function fourMove(level: BotLevel, board: readonly (SeatId | null)[], me: SeatId, foe: SeatId): number {
  const cells = [...board];
  const open = COLS.filter((c) => drop(cells, c) >= 0);
  const wins = (col: number, who: SeatId) => {
    const at = drop(cells, col);
    if (at < 0) return false;
    cells[at] = who;
    const line = !!fourLine(cells, at);
    cells[at] = null;
    return line;
  };
  const win = open.find((c) => wins(c, me));
  const block = open.find((c) => wins(c, foe));
  // Easy sees a line only half the time.
  if (level === 'easy') return (Math.random() < 0.5 ? (win ?? block) : undefined) ?? any(open);
  if (win !== undefined) return win;
  if (block !== undefined) return block;
  if (level === 'hard')
    return best(open, (col) => {
      const at = drop(cells, col);
      cells[at] = me;
      const v = -search(cells, foe, me, 7, -Infinity, Infinity);
      cells[at] = null;
      return v;
    });
  // Medium: not under a square the other player would win on; the middle is worth more.
  const safe = open.filter((col) => {
    const at = drop(cells, col);
    cells[at] = me;
    const gift = wins(col, foe);
    cells[at] = null;
    return !gift;
  });
  return best(safe.length ? safe : open, (c) => Math.random() * 3 - Math.abs(c - 3));
}

// ---- Bagh Chal ----

type Points = Parameters<typeof baghMoves>[0];
type Spot = { cells: Points; left: number; eaten: number };
const flip = (side: BaghSide): BaghSide => (side === 'tigers' ? 'goats' : 'tigers');
const step = (s: Spot, m: BaghMove): Spot => ({ cells: baghAfter(s.cells, m, s.left), left: s.left - (m.from === null ? 1 : 0), eaten: s.eaten + (m.ate === null ? 0 : 1) });
/** How good the board is for the tigers. */
const tigerScore = (s: Spot) => s.eaten * 100 - baghTrapped(s.cells).length * 30 + baghMoves(s.cells, 'tigers', 0).length;
/** Boards the computer looks at for one move: a count, not a clock, so it plays the same on every phone. */
const BAGH_LOOKS = 12_000;

/** `sign` 1 = good for `side`. shortcut: repeats are only refused on its own next move, not further ahead. */
function baghSearch(s: Spot, side: BaghSide, depth: number, alpha: number, beta: number, looks: { left: number }): number {
  const sign = side === 'tigers' ? 1 : -1;
  looks.left--;
  if (s.eaten >= BAGH_EATEN) return sign * (1e5 + depth);
  const moves = baghMoves(s.cells, side, s.left);
  if (!moves.length) return -1e5 - depth;
  if (!depth || looks.left < 0) return sign * tigerScore(s);
  for (const m of moves.sort((a, b) => Number(b.ate !== null) - Number(a.ate !== null))) {
    alpha = Math.max(alpha, -baghSearch(step(s, m), flip(side), depth - 1, -beta, -alpha, looks));
    if (alpha >= beta) break;
  }
  return alpha;
}

export function baghMove(level: BotLevel, b: NonNullable<RulesState['bagh']>, seat: SeatId): BaghMove {
  const { ok } = baghLegal(b);
  const side = baghSide(b, seat);
  // Easy plays anywhere, but sees every other goat it could eat.
  if (level === 'easy') return any(Math.random() < 0.5 && ok.some((m) => m.ate !== null) ? ok.filter((m) => m.ate !== null) : ok);
  const looks = { left: BAGH_LOOKS };
  const rate = (depth: number) => ok.map((m) => -baghSearch(step(b, m), flip(side), depth, -Infinity, Infinity, looks));
  let scores = rate(1);
  if (level === 'medium') scores = scores.map((v) => v + Math.random() * 8);
  else
    for (let depth = 2; depth < 9 && looks.left > 0; depth++) {
      const deeper = rate(depth);
      if (looks.left > 0) scores = deeper;
    }
  return ok[best(scores.map((_, i) => i), (i) => scores[i]!)]!;
}

// ---- Reversi ----

/** What holding a square is worth: corners for good, the squares beside them give a corner away. */
const REVERSI_WORTH = (() => {
  const quarter = [[100, -20, 10, 5], [-20, -40, -2, -2], [10, -2, 2, 1], [5, -2, 1, 0]];
  const near = (i: number) => Math.min(i, REVERSI_SIZE - 1 - i);
  return Array.from({ length: REVERSI_SIZE ** 2 }, (_, i) => quarter[near(Math.floor(i / REVERSI_SIZE))]![near(i % REVERSI_SIZE)]!);
})();
/** Boards the hard player looks at per move: about a tenth of a second on a laptop. Counted, not timed, so it plays the same everywhere. */
const REVERSI_BOARDS = 4000;

export function reversiMove(level: BotLevel, r: NonNullable<RulesState['reversi']>, me: SeatId): number {
  const open = reversiMoves(r, me);
  if (level === 'easy' || r.step === 'start') return any(open);
  if (level === 'medium') return best(open, (at) => REVERSI_WORTH[at]! + reversiCatch(r.cells, me, at).length + Math.random() * 6);
  const foe = r.order.find((s) => s !== me)!;
  const cells = [...r.cells];
  const movesOf = (who: SeatId) => reversiMoves({ step: 'play', cells, left: null }, who).sort((a, b) => REVERSI_WORTH[b]! - REVERSI_WORTH[a]!);
  let looked = 0;
  const look = (who: SeatId, not: SeatId, depth: number, alpha: number, beta: number, passed = false): number => {
    looked++;
    const mine = movesOf(who);
    if (!mine.length && (passed || !movesOf(not).length)) return cells.reduce((n, c) => n + (c === who ? 1000 : c === not ? -1000 : 0), 0);
    if (depth <= 0) return cells.reduce((n, c, i) => n + (c === who ? REVERSI_WORTH[i]! : c === not ? -REVERSI_WORTH[i]! : 0), 0) + 8 * (mine.length - movesOf(not).length);
    if (!mine.length) return -look(not, who, depth, -beta, -alpha, true);
    for (const at of mine) {
      alpha = Math.max(alpha, tryAt(who, not, at, depth, alpha, beta));
      if (alpha >= beta || looked > REVERSI_BOARDS) break;
    }
    return alpha;
  };
  const tryAt = (who: SeatId, not: SeatId, at: number, depth: number, alpha: number, beta: number) => {
    const caught = reversiCatch(cells, who, at);
    for (const i of [at, ...caught]) cells[i] = who;
    const v = -look(not, who, depth - 1, -beta, -alpha);
    cells[at] = null;
    for (const i of caught) cells[i] = not;
    return v;
  };
  // One move deeper each time, keeping the last depth that was finished.
  let pick = any(open);
  for (let depth = 1; depth <= cells.filter((c) => !c).length; depth++) {
    const scored = open.map((at) => [at, tryAt(me, foe, at, depth, -Infinity, Infinity)] as const);
    if (looked > REVERSI_BOARDS) break;
    pick = best(scored, ([, v]) => v)[0];
  }
  return pick;
}

// ---- Latrunculi ----

/** Soldiers ahead with `next` to move: what `next` holds is as good as taken, their own prisoners may still be saved. */
function latScore(b: LatBoard, me: SeatId, foe: SeatId, next: SeatId): number {
  const held = (by: SeatId) => latHeld(b, by).length * (by === next ? 1 : 0.5);
  return latLeft(b.cells, me) - latLeft(b.cells, foe) + held(me) - held(foe);
}
/** Closing in: armies that stay apart never fight. */
const latNear = ({ cells }: LatBoard, to: number, foe: SeatId) => -Math.min(...cells.flatMap((s, i) => (s === foe ? [Math.abs((i >> 3) - (to >> 3)) + Math.abs((i % 8) - (to % 8))] : [])));

export function latMove(level: BotLevel, rs: RulesState, seat: SeatId): RulesIntent | null {
  const l = rs.latrunculi!;
  const foe = l.order.find((s) => s !== seat)!;
  if (l.wait || l.turn !== seat) return null;
  if (l.step === 'place') {
    // Don't make someone who is done wait for 20 soldiers.
    if (l.fill.includes(foe)) return l.fill.includes(seat) ? null : { type: 'latrunculi', act: 'fill' };
    const open = l.cells.flatMap((s, i) => (s ? [] : [i]));
    // Soldiers side by side are hard to trap.
    const friends = (at: number) => [at - 8, at + 8, ...(at % 8 ? [at - 1] : []), ...(at % 8 < 7 ? [at + 1] : [])].filter((i) => l.cells[i] === seat).length;
    return { type: 'latrunculi', act: 'place', at: level === 'easy' ? any(open) : best(open, (at) => Math.min(2, friends(at)) + Math.random() * 1.5) };
  }
  if (l.step === 'take') return { type: 'latrunculi', act: 'take', at: any(latHeld(l, seat)) };
  const all = latAll(l, seat);
  // Easy looks at the board only half the time.
  const [at, to] =
    level === 'easy' && Math.random() < 0.5
      ? any(all)
      : best(all, ([a, b]) => {
          const next = latStep(l, a, b, l.simple);
          const luck = Math.random() * 0.02 + latNear(next, b, foe) * 0.01;
          if (level !== 'hard' || latLeft(next.cells, foe) < 2) return latScore(next, seat, foe, foe) + luck;
          // Hard also looks at the best answer.
          const answers = next.cells.flatMap((s, i) => (s === foe ? latMoves(next, i, l.simple).map((x) => latScore(latStep(next, i, x, l.simple), seat, foe, seat)) : []));
          return Math.min(...answers, 40) + luck;
        });
  return { type: 'latrunculi', act: 'move', at, to };
}

// ---- Sea Battle ----

/** `n` squares to fire at, from the shots so far: `hits` not yet sunk, `dead` squares no ship still afloat can use. */
export function seaShots(level: BotLevel, fired: ReadonlySet<number>, hits: ReadonlySet<number>, dead: ReadonlySet<number>, afloat: readonly number[], n: number): number[] {
  const all = Array.from({ length: BATTLE_SIZE ** 2 }, (_, i) => i);
  const open = all.filter((c) => !fired.has(c));
  const xy = (c: number) => [Math.floor(c / BATTLE_SIZE), c % BATTLE_SIZE] as const;
  const beside = (c: number) => [...hits].filter((h) => Math.abs(xy(h)[0] - xy(c)[0]) + Math.abs(xy(h)[1] - xy(c)[1]) === 1);
  const weight = new Map<number, number>(open.map((c) => [c, Math.random()]));
  const add = (c: number, v: number) => weight.has(c) && weight.set(c, weight.get(c)! + v);
  if (level === 'hard') {
    // Count every place each ship afloat could still be; places through a hit count far more.
    for (const i of afloat)
      for (const at of all)
        for (const down of [false, true]) {
          const cells = shipCells({ at, down }, i);
          if (!cells || cells.some((c) => dead.has(c))) continue;
          if (shipArea({ at, down }, i).some((c) => hits.has(c) && !cells.includes(c))) continue;
          const through = cells.filter((c) => hits.has(c)).length;
          for (const c of cells) add(c, 1 + 60 * through);
        }
  } else {
    // Medium follows up a hit along its line; easy only half the time.
    if (level === 'medium' || Math.random() < 0.5)
      for (const c of open) {
        for (const h of beside(c)) add(c, hits.has(2 * h - c) ? 20 : 10);
        if (level === 'medium' && (xy(c)[0] + xy(c)[1]) % 2 === 0) add(c, 1);
      }
  }
  return open.sort((a, b) => weight.get(b)! - weight.get(a)!).slice(0, n);
}

function seaMove(level: BotLevel, rs: RulesState, seat: SeatId): RulesIntent | null {
  const b = rs.battle!;
  if (b.step === 'place') return b.fleets[seat] ? null : { type: 'fleet', ships: randomFleet() };
  if (b.step !== 'fire' || b.turn !== seat) return null;
  const foe = b.order.find((s) => s !== seat)!;
  // Only what the other sea shows: which shots hit, and which ships are sunk.
  const fired = new Set(b.fired[foe]);
  const fleet = b.fleets[foe]!;
  const parts = fleet.map((s, i) => shipCells(s, i)!);
  const sunk = parts.map((cells) => cells.every((c) => fired.has(c)));
  const hits = new Set([...fired].filter((c) => parts.some((cells, i) => !sunk[i] && cells.includes(c))));
  const dead = new Set([...fired].filter((c) => !hits.has(c)));
  for (const h of hits)
    for (const d of [-BATTLE_SIZE - 1, -BATTLE_SIZE + 1, BATTLE_SIZE - 1, BATTLE_SIZE + 1]) if (Math.abs(((h + d) % BATTLE_SIZE) - (h % BATTLE_SIZE)) === 1) dead.add(h + d);
  const afloat = BATTLE_SHIPS.map((_, i) => i).filter((i) => !sunk[i]);
  const mine = b.fleets[seat]!.filter((s, i) => !shipCells(s, i)!.every((c) => b.fired[seat]!.includes(c))).length;
  const n = Math.min(b.salvo ? mine : 1, BATTLE_SIZE ** 2 - fired.size);
  return { type: 'fire', cells: seaShots(level, fired, hits, dead, afloat, n) };
}

// ---- Who Is It? ----

function whoMove(level: BotLevel, rs: RulesState, seat: SeatId): RulesIntent | null {
  const w = rs.who!;
  if (w.dealing || (w.step !== 'ask' && w.step !== 'answer')) return null;
  if (w.step === 'answer') {
    if (w.ask!.seat === seat) return null;
    // Always the truth, at every level.
    return { type: 'who', act: w.ask!.trait !== undefined && WHO_TRAITS[w.ask!.trait]!.is(WHO_FACES[w.faces[seat]!]!) ? 'yes' : 'no' };
  }
  const answers = w.log.filter((q) => q.seat === seat && q.trait !== null);
  // Easy only keeps its last three answers in mind.
  const kept = level === 'easy' ? answers.slice(-3) : answers;
  const up = WHO_FACES.map((_, n) => n).filter((n) => kept.every((q) => WHO_TRAITS[q.trait!]!.is(WHO_FACES[n]!) === q.yes));
  // Turn the ruled-out faces down, so the other player sees how far it has got.
  const flip = w.down[seat]!.length < WHO_FACES.length - up.length ? WHO_FACES.findIndex((_, n) => !up.includes(n) && !w.down[seat]!.includes(n)) : -1;
  if (flip >= 0) return { type: 'who', act: 'flip', n: flip };
  if (w.turn !== seat) return null;
  const yes = (t: number) => up.filter((n) => WHO_TRAITS[t]!.is(WHO_FACES[n]!)).length;
  const useful = WHO_TRAITS.map((_, t) => t).filter((t) => yes(t) > 0 && yes(t) < up.length);
  if (up.length === 1 || !useful.length) return { type: 'who', act: 'guess', n: any(up) };
  // Hard asks the question that halves what is left.
  return { type: 'who', act: 'trait', n: level === 'hard' ? best(useful, (t) => -Math.abs(yes(t) - up.length / 2)) : any(useful) };
}

// ---- German Whist ----

const SUITS = ['S', 'H', 'D', 'C'] as const;
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
type Card = { id: CardId; rank: number; suit: string };
const beats = (b: Card, a: Card, trump: string | null) => (b.suit === a.suit ? b.rank > a.rank : b.suit === trump);
const follow = (hand: readonly Card[], led: Card) => (hand.some((c) => c.suit === led.suit) ? hand.filter((c) => c.suit === led.suit) : hand);

/** Tricks the leader of the next trick can still take, both hands known. */
function solve(lead: readonly Card[], other: readonly Card[], trump: string | null, alpha: number, beta: number): number {
  if (!lead.length) return 0;
  for (const a of lead) {
    const v = reply(a, lead.filter((c) => c !== a), other, trump, alpha, beta);
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return alpha;
}
/** …after the leader has led `a`: the other side picks what is worst for the leader. */
function reply(a: Card, lead: readonly Card[], other: readonly Card[], trump: string | null, alpha: number, beta: number): number {
  for (const b of follow(other, a)) {
    const rest = other.filter((c) => c !== b);
    const v = beats(b, a, trump) ? lead.length - solve(rest, lead, trump, lead.length - beta, lead.length - alpha) : 1 + solve(lead, rest, trump, alpha - 1, beta - 1);
    if (v < beta) beta = v;
    if (alpha >= beta) break;
  }
  return beta;
}

function whistMove(level: BotLevel, def: GameDef, state: GameState, rs: RulesState, seat: SeatId, rng: Rng): GameIntent | null {
  if (state.turn !== seat || rs.phase !== 'play') return null;
  const card = (c: { id: CardId }): Card => {
    const { rank, suit } = parseCardId(c.id);
    return { id: c.id, rank: strength(def, rank), suit: suit! };
  };
  const move = (c: Card): GameIntent => ({ type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c.id] } });
  const hand = (state.zones[`hand@${seat}`]?.cards ?? []).map(card);
  const legal = hand.filter((c) => checkIntent(def, state, rs, seat, move(c)).verdict !== 'block');
  if (!legal.length) return null;
  if (level === 'easy') return move(any(legal));

  const trump = rs.trump ?? null;
  const zone = (key: string) => (state.zones[key]?.cards ?? []).map(card);
  const led = zone('trick')[0];
  const up = zone('up')[0];
  const final = rs.whist!.stage === 'final';
  // Worth winning: a counting trick, or a face-up card that is a trump or high. Hard is pickier, and keeps its strength.
  const worth = (c: Card) => (level === 'hard' ? c.rank >= strength(def, c.suit === trump ? '7' : 'K') : c.suit === trump || c.rank >= strength(def, 'Q'));
  const want = final || (!!up && worth(up));
  const cost = (c: Card) => c.rank + (c.suit === trump ? 100 : 0);
  const low = (xs: readonly Card[]) => best(xs, (c) => -cost(c));
  // Hard remembers every card played; once the stock is gone, the rest is the other hand.
  const seen = new Set([...hand, ...Object.keys(state.zones).filter((k) => k.startsWith('won@')).flatMap(zone), ...zone('trick'), ...zone('up')].map((c) => c.id));
  const unseen = level === 'hard' ? SUITS.flatMap((s) => RANKS.map((r) => `${r}${s}#0`)).map((id) => card({ id: id as CardId })).filter((c) => !seen.has(c.id)) : [];
  if (level === 'hard' && final && hand.length <= 9 && unseen.length === hand.length - (led ? 1 : 0)) {
    return move(
      best(legal, (c) => {
        const rest = hand.filter((x) => x !== c);
        if (led) return beats(c, led, trump) ? 1 + solve(rest, unseen, trump, -1, 14) : unseen.length - solve(unseen, rest, trump, -1, 14);
        return reply(c, rest, unseen, trump, -1, 14);
      }),
    );
  }
  if (led) {
    const winners = legal.filter((c) => beats(c, led, trump));
    return move(want && winners.length ? low(winners) : low(legal));
  }
  if (!want) return move(low(legal));
  const side = legal.filter((c) => c.suit !== trump);
  return move(best(side.length ? side : legal, (c) => c.rank));
}

// ---- the bot ----

export interface Bot {
  pick: (def: GameDef, state: GameState, rs: RulesState | null, seat: SeatId, rng: Rng, memory: Set<string>) => GameIntent | RulesIntent | null;
  /** How long to wait before the next look at the table. */
  delay: (rs: RulesState | null) => number;
}

export function makeBot(level: BotLevel, now: () => number = Date.now): Bot {
  /** When each open card was first seen: the computer reacts to it only a moment later, like a person. */
  const since = new Map<string, number>();
  const seenFor = (key: string) => {
    if (!since.has(key)) since.set(key, now());
    return now() - since.get(key)!;
  };
  /** The reaction time for the thing now on the table, with some luck in it (kept until it has passed). */
  const ready = (keys: string[], ms: number) => keys.map(seenFor).every((t) => t >= ms);

  return {
    pick(def, state, rs, seat, rng) {
      if (!rs || rs.phase === 'over') return null;
      if (rs.whist) return whistMove(level, def, state, rs, seat, rng);
      if (rs.four) return rs.four.step === 'play' && rs.four.turn === seat ? { type: 'drop', col: fourMove(level, rs.four.cells, seat, rs.four.order.find((s) => s !== seat)!) } : null;
      if (rs.bagh) {
        if (rs.bagh.step !== 'play' || rs.bagh.turn !== seat) return null;
        const { from, to } = baghMove(level, rs.bagh, seat);
        return { type: 'bagh', from, to };
      }
      if (rs.reversi) return !rs.reversi.late && rs.reversi.turn === seat ? { type: 'disc', at: reversiMove(level, rs.reversi, seat) } : null;
      if (rs.latrunculi) return latMove(level, rs, seat);
      if (rs.battle) return seaMove(level, rs, seat);
      if (rs.krieg) {
        const { step, sent, order, turn } = rs.krieg;
        if (step !== 'orders' || sent.includes(seat)) return null;
        // Its own part of the view, exactly as a phone in its seat would get it.
        return { type: 'orders', send: true, orders: kriegOrders(level, viewOf(rs).kriegMine![seat]!, seat === order[1], turn) };
      }
      if (rs.who) return whoMove(level, rs, seat);
      if (rs.speed) {
        const { piles, hands } = rs.speed;
        const hand = hands[seat]!;
        const plays = hand.flatMap((card) => (card ? piles.flatMap((on, pile) => (on && speedFits(card, on.card) && ready([`${card}>${on.card}`], REACT_MS.speed![level]) ? [{ card, pile, on: on.card }] : [])) : []));
        if (!plays.length) return null;
        // Hard keeps a run going: the card that another of its cards can follow.
        const p = level === 'hard' ? best(plays, (x) => hand.filter((c) => c && c !== x.card && speedFits(c, x.card)).length) : any(plays);
        return { type: 'speed', ...p };
      }
      const t = rs.ten!;
      if (t.step === 'drop') return seat in t.picks || !ready([`drop${t.n - Object.keys(t.picks).length}`], 600) ? null : { type: 'lay', spot: Math.floor(Math.random() * t.spots.length) };
      if (t.step !== 'play') return null;
      const up = t.spots.map((s) => s.card);
      const pairs = up.flatMap((a, i) => up.slice(i + 1).flatMap((b) => (tenPair(a, b) && ready([`${a}+${b}`], REACT_MS.ten![level]) ? [[a, b] as [CardId, CardId]] : [])));
      return pairs.length ? { type: 'cover', cards: any(pairs) } : null;
    },
    delay(rs) {
      if (rs?.speed || rs?.ten) return 150 + Math.random() * 200;
      if (rs?.latrunculi?.step === 'place') return 500;
      const w = rs?.who;
      // Turning faces down is quick; everything else gets a moment to be followed.
      if (w && w.step !== 'answer' && w.log.length && w.down[w.order[1]!]?.length) return 500;
      return 1100 + Math.random() * 600;
    },
  };
}
