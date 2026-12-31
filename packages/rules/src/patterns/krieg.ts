import type { KriegKind, KriegNews, RulesView, SeatId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- krieg (Kriegsspiel): both send secret orders, the app is the umpire: it moves everyone, rolls fire and charges, and tells each side only what its units see ----

// The map: 7 columns (A–G) by 11 rows, square = row × 7 + column. Turned half round it is the same map, so both sides get the same ground.
export const KRIEG_COLS = 7;
export const KRIEG_ROWS = 11;
export const KRIEG_CELLS = KRIEG_COLS * KRIEG_ROWS;
export const KRIEG_TURNS = 12;
/** Orders a side may give each turn. */
export const KRIEG_ORDERS = 3;
/** Units further than this from their General get orders a turn late. */
export const KRIEG_REACH = 4;
const at = (row: number, col: number) => row * KRIEG_COLS + col;
/** A square and the one half a turn away. */
const twice = (...cells: [number, number][]) => new Set(cells.flatMap(([r, c]) => [at(r, c), KRIEG_CELLS - 1 - at(r, c)]));
const GROUND = {
  wood: twice([7, 6], [6, 6], [8, 0], [7, 2], [9, 3]),
  hill: twice([7, 3], [7, 4]),
  village: twice([5, 1], [8, 3]),
  bridge: twice([6, 1]),
  ford: twice([5, 3]),
  river: twice([6, 0], [6, 2], [5, 2]),
};
export const KRIEG_ROADS: ReadonlySet<number> = twice(...Array.from({ length: KRIEG_ROWS }, (_, r) => [r, 1] as [number, number]), [8, 2], [8, 3], [8, 4]);
export type KriegGround = keyof typeof GROUND | 'open';
export const kriegGround = (cell: number): KriegGround => (Object.keys(GROUND) as (keyof typeof GROUND)[]).find((g) => GROUND[g].has(cell)) ?? 'open';
const cover = (cell: number) => ['wood', 'hill', 'village'].includes(kriegGround(cell));

/** Each side's troops: a unit's number is its place here. Blue is the first player, along the bottom edge. */
export const KRIEG_UNITS: readonly { kind: KriegKind; name: string }[] = [
  ...[1, 2, 3, 4].map((n) => ({ kind: 'infantry' as const, name: `Infantry ${n}` })),
  ...[1, 2].map((n) => ({ kind: 'cavalry' as const, name: `Cavalry ${n}` })),
  ...[1, 2].map((n) => ({ kind: 'guns' as const, name: `Guns ${n}` })),
  { kind: 'general', name: 'General' },
];
const GENERAL = 8;
export const KRIEG_KINDS: Record<KriegKind, { step: number; strength: number; range: number }> = {
  infantry: { step: 1, strength: 3, range: 1 },
  cavalry: { step: 2, strength: 2, range: 0 },
  guns: { step: 1, strength: 2, range: 3 },
  general: { step: 2, strength: 1, range: 0 },
};
/** What a die must show to hit, by distance. */
const TO_HIT: Partial<Record<KriegKind, number[]>> = { guns: [3, 4, 5], infantry: [5] };

export const kriegDistance = (a: number, b: number) => Math.abs(Math.floor(a / KRIEG_COLS) - Math.floor(b / KRIEG_COLS)) + Math.abs((a % KRIEG_COLS) - (b % KRIEG_COLS));
const beside = (cell: number) => [cell - KRIEG_COLS, cell - 1, cell + 1, cell + KRIEG_COLS].filter((c) => c >= 0 && c < KRIEG_CELLS && kriegDistance(cell, c) === 1);
const canEnter = (kind: KriegKind, cell: number) => kriegGround(cell) !== 'river' && !(kind === 'guns' && kriegGround(cell) === 'wood');

/** Every square a unit can reach in one turn, with the way there. One square more if it stays on the road; a wood or the ford ends the move. */
export function kriegReach(kind: KriegKind, from: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  let edge = [{ cell: from, path: [] as number[], road: KRIEG_ROADS.has(from) }];
  for (let n = 1; n <= KRIEG_KINDS[kind].step + 1; n++) {
    const next: typeof edge = [];
    for (const e of edge)
      for (const cell of beside(e.cell)) {
        const road = e.road && KRIEG_ROADS.has(cell);
        if (cell === from || !canEnter(kind, cell) || (n > KRIEG_KINDS[kind].step && !road)) continue;
        const path = [...e.path, cell];
        if (!out.has(cell)) out.set(cell, path);
        if (!['wood', 'ford'].includes(kriegGround(cell))) next.push({ cell, path, road });
      }
    edge = next;
  }
  return out;
}

/** The quickest way to `to`: how many turns, and this turn's squares. null = it can't get there. */
export function kriegRoute(kind: KriegKind, from: number, to: number): { turns: number; path: number[] } | null {
  if (from === to) return { turns: 0, path: [] };
  const seen = new Set([from]);
  let edge = [{ cell: from, first: null as number[] | null }];
  for (let turns = 1; edge.length; turns++) {
    const next: typeof edge = [];
    for (const e of edge)
      for (const [cell, path] of kriegReach(kind, e.cell)) {
        if (cell === to) return { turns, path: e.first ?? path };
        if (seen.has(cell)) continue;
        seen.add(cell);
        next.push({ cell, first: e.first ?? path });
      }
    edge = next;
  }
  return null;
}

type Krieg = NonNullable<RulesState['krieg']>;
type Unit = NonNullable<Krieg['armies'][string][number]>;
type Mine = NonNullable<RulesView['kriegMine']>[string];

/** Squares that count in a mission, for the side starting along the bottom (the other side's are half a turn away). */
export const KRIEG_CROSSINGS = [at(6, 1), at(5, 3), at(4, 5)];
export const KRIEG_VILLAGES = [at(5, 1), at(5, 5)];
const FAR_HILL = [at(3, 2), at(3, 3)];
const north = (cell: number) => kriegGround(cell) !== 'river' && kriegGround(cell) !== 'ford' && kriegGround(cell) !== 'bridge' && (cell < at(4, 4) || cell === at(5, 0) || cell === at(5, 1));
export const KRIEG_MISSIONS = [
  { title: 'Hold the crossings', text: 'When the battle ends, hold two of the three river crossings: the two bridges and the ford.', need: 2 },
  { title: 'Take the bridge villages', text: 'When the battle ends, hold both villages by the bridges: Erlenau and Lindhof.', need: 2 },
  { title: 'Storm their hill', text: 'When the battle ends, hold the hill on the enemy’s side of the river.', need: 1 },
  { title: 'Break through', text: 'When the battle ends, have three units on the enemy’s side of the river.', need: 3 },
] as const;
/** The squares of a mission for a side (`red` = the second player, along the top). */
export function kriegGoals(mission: number, red: boolean): number[] {
  const cells = [KRIEG_CROSSINGS, KRIEG_VILLAGES, FAR_HILL, Array.from({ length: KRIEG_CELLS }, (_, c) => c).filter(north)][mission]!;
  return red ? cells.map((c) => KRIEG_CELLS - 1 - c) : cells;
}

const fights = (i: number) => i !== GENERAL;
/** A side's troops that fight, still standing. */
const troops = (k: Krieg, seat: SeatId) => k.armies[seat]!.flatMap((u, i) => (u && fights(i) ? [{ u, i, seat, kind: KRIEG_UNITS[i]!.kind }] : []));
const foeOf = (k: Krieg, seat: SeatId) => k.order.find((s) => s !== seat)!;
const inSquare = (k: Krieg, seat: SeatId, cell: number) => troops(k, seat).filter((t) => t.u.at === cell);

export function missionDone(k: Krieg, seat: SeatId): boolean {
  const mission = k.missions[seat]!;
  const goals = kriegGoals(mission, seat === k.order[1]);
  const held = goals.filter((c) => inSquare(k, seat, c).length && !inSquare(k, foeOf(k, seat), c).length);
  if (mission === 3) return held.flatMap((c) => inSquare(k, seat, c)).length >= 3;
  return held.length >= KRIEG_MISSIONS[mission]!.need;
}

/** How well `seat` sees a square: 2 squares away in the open, 3 from a hill, 1 into a wood or village. At the very edge it only makes out that someone is there. */
function sight(k: Krieg, seat: SeatId, cell: number): 'clear' | 'dust' | null {
  let best: 'dust' | null = null;
  for (const u of k.armies[seat]!) {
    if (!u) continue;
    const d = kriegDistance(u.at, cell);
    const far = ['wood', 'village'].includes(kriegGround(cell)) ? 1 : kriegGround(u.at) === 'hill' ? 3 : 2;
    if (d < far || (d === far && far === 1)) return 'clear';
    if (d === far) best = 'dust';
  }
  return best;
}

/** Dice from a shuffled pile: its order seeds a small generator (mulberry32), as one turn can need more dice than a shuffle holds. */
export function kriegDice(shuffled: readonly string[]): (sides: number) => number {
  let a = 2166136261;
  for (const ch of shuffled.join()) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return (sides) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * sides);
  };
}
function mix<T>(xs: readonly T[], roll: (n: number) => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = roll(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const throwDice = (run: Run) => emit(run, { type: 'shuffle', zone: { zone: 'deck' } });

/** Everyone starts along their own edge, in an order only they know, with a mission only they know. */
function deal(k: Krieg, roll: (n: number) => number) {
  k.order.forEach((seat, side) => {
    const spots = mix([0, 1, 1, 2, 4, 5, 5, 6], roll);
    k.armies[seat] = KRIEG_UNITS.map(({ kind }, i) => {
      const cell = at(KRIEG_ROWS - 1, i === GENERAL ? 3 : spots[i]!);
      const here = side ? KRIEG_CELLS - 1 - cell : cell;
      return { at: here, strength: KRIEG_KINDS[kind].strength, to: here, next: null };
    });
    k.missions[seat] = roll(KRIEG_MISSIONS.length);
    k.foes[seat] = [];
    k.news[seat] = [];
  });
  k.step = 'orders';
  k.frames = [frame(k)];
}

const frame = (k: Krieg): Krieg['frames'][number] => ({ turn: k.turn - 1, units: Object.fromEntries(k.order.map((s) => [s, k.armies[s]!.map((u) => u && { at: u.at, strength: u.strength })])), shots: [], charges: [] });

/** The umpire's turn: orders arrive, everyone marches, fire, charges, then each side hears what it saw. */
function resolve(run: Run, roll: (n: number) => number) {
  const k = run.rs.krieg!;
  const die = () => roll(6) + 1;
  const news = Object.fromEntries(k.order.map((s) => [s, [] as KriegNews[]]));
  const start = Object.fromEntries(k.order.map((s) => [s, k.armies[s]!.map((u) => u?.at ?? -1)]));
  const shots: Krieg['frames'][number]['shots'] = [];
  const charges: Krieg['frames'][number]['charges'] = [];

  // 1. Orders. Late ones wait a turn; a unit keeps its last order.
  for (const s of k.order) {
    const army = k.armies[s]!;
    for (const u of army) if (u && u.next !== null) Object.assign(u, { to: u.next, next: null });
    for (const o of k.drafts[s] ?? []) {
      const u = army[o.unit];
      if (!u) continue;
      if (fights(o.unit) && kriegLate(army, o.unit, k.reached.includes(s))) {
        u.next = o.to;
        news[s]!.push({ what: 'late', unit: o.unit });
      } else u.to = o.to;
    }
  }

  // 2. March: square by square, in a random order each time, so nobody gains by being first at the table.
  const marching = k.order.flatMap((s) => k.armies[s]!.flatMap((u, i) => (u ? [{ s, i, u, path: kriegRoute(KRIEG_UNITS[i]!.kind, u.at, u.to)?.path ?? [] }] : [])));
  for (let step = 0; step < 3; step++)
    for (const m of mix(marching, roll)) {
      const next = m.path[0];
      if (next === undefined) continue;
      const foe = foeOf(k, m.s);
      const met = inSquare(k, foe, m.u.at).length > 0;
      // Face to face, troops stay and fight; a General never rides into the enemy.
      if (fights(m.i) ? met : inSquare(k, foe, next).length > 0) {
        m.path = [];
        continue;
      }
      if (fights(m.i) && inSquare(k, m.s, next).length >= 2) continue; // full: wait for room
      m.u.at = next;
      m.path = m.path.slice(1);
    }
  for (const m of marching) if (m.path.length && m.u.at === start[m.s]![m.i]) news[m.s]!.push({ what: 'blocked', unit: m.i });
  const moved = (s: SeatId, i: number, u: Unit) => u.at !== start[s]![i];
  k.reached = k.order.filter((s) => k.armies[s]![GENERAL] && inSquare(k, foeOf(k, s), k.armies[s]![GENERAL]!.at).length);

  // 3. Fire, all at once: the nearest enemy in sight and in range.
  const hurt = new Map<Unit, number>();
  for (const s of k.order) {
    const foe = foeOf(k, s);
    for (const t of troops(k, s)) {
      const { range } = KRIEG_KINDS[t.kind];
      if (!range || (t.kind === 'guns' && moved(s, t.i, t.u)) || inSquare(k, foe, t.u.at).length) continue;
      const [target] = troops(k, foe)
        .filter((e) => kriegDistance(t.u.at, e.u.at) <= range && sight(k, s, e.u.at) && !inSquare(k, s, e.u.at).length)
        .sort((a, b) => kriegDistance(t.u.at, a.u.at) - kriegDistance(t.u.at, b.u.at) || a.i - b.i);
      if (!target) continue;
      const cell = target.u.at;
      const hit = die() - (cover(cell) ? 1 : 0) >= TO_HIT[t.kind]![kriegDistance(t.u.at, cell) - 1]!;
      if (hit) hurt.set(target.u, (hurt.get(target.u) ?? 0) + 1);
      shots.push({ from: t.u.at, at: cell, hit });
      news[s]!.push({ what: hit ? 'hit' : 'missed', unit: t.i, at: cell, kind: sight(k, s, cell) === 'clear' ? target.kind : null });
    }
  }
  const lose = (s: SeatId, i: number, n: number) => {
    const u = k.armies[s]![i]!;
    u.strength -= n;
    if (u.strength > 0) return;
    k.armies[s]![i] = null;
    news[s]!.push({ what: 'gone', unit: i, at: u.at });
  };
  for (const s of k.order)
    for (const t of troops(k, s)) {
      const n = hurt.get(t.u);
      if (!n) continue;
      news[s]!.push({ what: 'struck', unit: t.i, n });
      lose(s, t.i, n);
    }

  // 4. Charges: enemies in the same square.
  const shared = [...new Set(troops(k, k.order[0]!).map((t) => t.u.at))].filter((c) => inSquare(k, k.order[1]!, c).length);
  for (const cell of shared) {
    const sides = k.order.map((s) => {
      const here = inSquare(k, s, cell);
      const held = cover(cell) && here.some((t) => start[s]![t.i] === cell);
      const bonus = (held ? 1 : 0) + (!cover(cell) && here.some((t) => t.kind === 'cavalry') ? 1 : 0) + (here.length > 1 ? 1 : 0);
      return { s, here, total: die() + bonus };
    });
    const [a, b] = sides as [(typeof sides)[0], (typeof sides)[0]];
    const tie = a.total === b.total;
    charges.push({ at: cell, won: tie ? null : a.total > b.total ? a.s : b.s });
    for (const [me, them] of [[a, b], [b, a]] as const) {
      const lost = me.total < them.total;
      news[me.s]!.push({ what: tie ? 'tie' : lost ? 'beaten' : 'won', at: cell, dice: [me.total, them.total], unit: me.here[0]!.i });
      // The strongest unit takes each loss.
      const loss = me.here.map(() => 0);
      for (let n = tie ? 1 : lost ? 2 : 0; n; n--) {
        const left = me.here.map((t, i) => t.u.strength - loss[i]!);
        const top = left.indexOf(Math.max(...left));
        if (left[top]! > 0) loss[top]!++;
      }
      me.here.forEach((t, i) => loss[i] && lose(me.s, t.i, loss[i]));
      if (lost) for (const t of inSquare(k, me.s, cell)) fallBack(k, me.s, t.i, news[me.s]!);
    }
  }
  for (const s of k.order) {
    if (!k.reached.includes(s)) continue;
    news[s]!.push({ what: 'reached', unit: GENERAL });
    if (inSquare(k, foeOf(k, s), k.armies[s]![GENERAL]!.at).length) fallBack(k, s, GENERAL, news[s]!);
  }

  // 5. What each side sees now, and where it last saw the others (kept two turns).
  for (const s of k.order) {
    const now = k.armies[foeOf(k, s)]!.flatMap((u, i) => {
      const seen = u && sight(k, s, u.at);
      return seen ? [{ at: u.at, kind: seen === 'clear' ? KRIEG_UNITS[i]!.kind : null, age: 0 }] : [];
    });
    const old = k.foes[s]!.filter((f) => f.age < 2 && !sight(k, s, f.at)).map((f) => ({ ...f, age: f.age + 1 }));
    k.foes[s] = [...now, ...old];
  }
  Object.assign(k, { news, drafts: {}, sent: [] });
  k.turn += 1;
  k.frames.push({ ...frame(k), shots, charges });
  const alive = k.order.filter((s) => troops(k, s).length);
  if (alive.length < 2) finish(run, alive);
  else if (k.turn > KRIEG_TURNS) finish(run, k.order.filter((s) => missionDone(k, s)));
  else k.step = 'orders';
}

/** Too far from the General, or he has the enemy on him: the order arrives a turn late. */
export function kriegLate(army: readonly ({ at: number } | null)[], unit: number, reached: boolean): boolean {
  const g = army[GENERAL];
  return unit !== GENERAL && (reached || (!!g && kriegDistance(g.at, army[unit]!.at) > KRIEG_REACH));
}

/** One square back, towards its own edge if it can. Nowhere to go: the unit is lost (the General stays). */
function fallBack(k: Krieg, seat: SeatId, i: number, news: KriegNews[]) {
  const u = k.armies[seat]![i]!;
  const home = seat === k.order[0] ? 1 : -1;
  const [to] = beside(u.at)
    .filter((c) => canEnter(KRIEG_UNITS[i]!.kind, c) && !inSquare(k, foeOf(k, seat), c).length && (!fights(i) || inSquare(k, seat, c).length < 2))
    .sort((a, b) => home * (Math.floor(b / KRIEG_COLS) - Math.floor(a / KRIEG_COLS)));
  if (to !== undefined) return void Object.assign(u, { at: to, to, next: null });
  if (!fights(i)) return;
  k.armies[seat]![i] = null;
  news.push({ what: 'gone', unit: i, at: u.at });
}

function finish(run: Run, winners: SeatId[]) {
  const k = run.rs.krieg!;
  k.step = 'over';
  run.rs.winners = run.rs.gameWinners = winners;
  run.rs.phase = 'over';
  run.log.push(winners.length ? `winner: ${winners.join(', ')}` : 'game over');
  emit(run, { type: 'end' });
}

const roll = (run: Run) => {
  run.rs.krieg!.step = 'rolling';
  throwDice(run);
};

export const krieg: PartyPattern<'krieg'> = {
  name: 'krieg',
  zones: ['deck'],
  owns: (rs) => !!rs.krieg,
  moveHint: 'tap a unit, then where it should go',
  start(run) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.krieg = { step: 'deal', order, turn: 1, sent: [], armies: {}, missions: {}, drafts: {}, reached: [], foes: {}, news: {}, frames: [] };
    throwDice(run);
  },
  allowed(_state, rs, seat) {
    const k = rs.krieg!;
    return k.step === 'orders' && k.order.includes(seat) && !k.sent.includes(seat) ? [{ type: 'orders' }] : [];
  },
  event(run, e) {
    const k = run.rs.krieg!;
    if (e.kind === 'shuffled' && k.step === 'deal') deal(k, kriegDice(e.cards.map((c) => c.id)));
    else if (e.kind === 'shuffled' && k.step === 'rolling') resolve(run, kriegDice(e.cards.map((c) => c.id)));
    if (e.kind === 'seatRemoved' && k.step !== 'over' && k.order.includes(e.seat)) finish(run, [foeOf(k, e.seat)]);
  },
  intent(run, seat, ri) {
    const k = run.rs.krieg!;
    if (ri.type !== 'orders') return `you can't ${ri.type} in Kriegsspiel`;
    if (new Set(ri.orders.map((o) => o.unit)).size !== ri.orders.length) return 'one order for each unit';
    for (const o of ri.orders) {
      const u = k.armies[seat]![o.unit];
      if (!u) return 'that unit is gone';
      if (!kriegRoute(KRIEG_UNITS[o.unit]!.kind, u.at, o.to)) return 'that unit can’t get there';
    }
    k.drafts[seat] = ri.orders;
    if (!ri.send) return null;
    k.sent.push(seat);
    if (k.order.every((s) => k.sent.includes(s))) roll(run);
    return null;
  },
  /** Public: whose orders are in. Everything else goes to its own phone only, until the battle is over. */
  view(rs) {
    const { armies, missions, drafts, reached, foes, news, frames, ...pub } = rs.krieg!;
    const mine = (s: SeatId): Mine => ({ mission: missions[s]!, units: armies[s]!, orders: drafts[s] ?? [], reached: reached.includes(s), foes: foes[s]!, news: news[s]! });
    return {
      krieg: { ...pub, result: pub.step === 'over' && frames.length ? { missions, done: pub.order.filter((s) => missionDone(rs.krieg!, s)), frames } : null },
      kriegMine: pub.step === 'deal' || !frames.length ? {} : Object.fromEntries(pub.order.map((s) => [s, mine(s)])),
    };
  },
  deadline(rs, turnSeconds) {
    const k = rs.krieg!;
    return turnSeconds && k.step === 'orders' ? { key: `krieg:${k.turn}`, seconds: turnSeconds } : NO_CLOCK;
  },
  /** Time ran out: orders go as they stand. */
  timeout(run) {
    if (run.rs.krieg!.step === 'orders') roll(run);
  },
};
