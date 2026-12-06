// Klondike rules and the move finder behind hints, Auto-finish and Easy's winnable deals (the klondike pattern and the
// Solitaire screen). Ported from Uday's Solitaire (github.com/tany071/udays-solitaire). Functions mutate the Game they
// are given: callers clone first.
import { parseCardId } from '@cardtable/schema';

/** s: 0 ♠ 1 ♥ 2 ♦ 3 ♣; r: 0 = A … 12 = K; u: face up. A card the viewer can't see is { s: -1, r: -1, u: false }. */
export type Card = { s: number; r: number; u: boolean };
export type Game = { stock: Card[]; waste: Card[]; found: Card[][]; tab: Card[][] };
/** A card (and, in a column, everything on it) to move: column `i` from card `k`, or the waste / foundation `i` top. */
export type Src = { t: 'waste' | 'found' | 'tab'; i: number; k: number };
export type Dest = { t: 'tab' | 'found'; i: number };
export type Hint = { type: 'move'; s: Src; d: Dest } | { type: 'draw' } | { type: 'none' };

const SUITS = 'SHDC';
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
/** The pattern's zones: stock, waste, foundations f1–f4, columns t1–t7. */
export const FOUNDATIONS = ['f1', 'f2', 'f3', 'f4'];
export const COLUMNS = ['t1', 't2', 't3', 't4', 't5', 't6', 't7'];
export const KLONDIKE_ZONES = ['stock', 'waste', ...FOUNDATIONS, ...COLUMNS];

type Slot = { id: string; faceUp: boolean } | { hidden: true };
const toCard = (c: Slot): Card => {
  if ('hidden' in c) return { s: -1, r: -1, u: false };
  const f = parseCardId(c.id);
  return { s: SUITS.indexOf(f.suit ?? ''), r: RANKS.indexOf(f.rank), u: c.faceUp };
};
/** The game from table zones (full state, or a viewer's snapshot: hidden cards are face down and blank). */
export function fromZones(zones: Record<string, { cards: Slot[] } | undefined>): Game {
  const of = (z: string) => (zones[z]?.cards ?? []).map(toCard);
  return { stock: of('stock'), waste: of('waste'), found: FOUNDATIONS.map(of), tab: COLUMNS.map(of) };
}
/** Zone id of a source or destination. */
export const zoneOf = (x: Src | Dest) => (x.t === 'waste' ? 'waste' : x.t === 'found' ? FOUNDATIONS[x.i]! : COLUMNS[x.i]!);
/** A source from a zone and a card position in it; null = not a place cards are taken from. */
export function srcOf(g: Game, zone: string, at: number): Src | null {
  if (zone === 'waste') return at === g.waste.length - 1 ? { t: 'waste', i: 0, k: 0 } : null;
  const f = FOUNDATIONS.indexOf(zone);
  if (f >= 0) return at === g.found[f]!.length - 1 ? { t: 'found', i: f, k: 0 } : null;
  const t = COLUMNS.indexOf(zone);
  return t >= 0 && at < g.tab[t]!.length ? { t: 'tab', i: t, k: at } : null;
}
export function destOf(zone: string): Dest | null {
  const f = FOUNDATIONS.indexOf(zone);
  if (f >= 0) return { t: 'found', i: f };
  const t = COLUMNS.indexOf(zone);
  return t >= 0 ? { t: 'tab', i: t } : null;
}

const last = <T>(a: T[]): T | undefined => a[a.length - 1];
export const red = (c: Card) => c.s === 1 || c.s === 2;
export const won = (g: Game) => g.found.every((f) => f.length === 13);
export const clone = (g: Game): Game => JSON.parse(JSON.stringify(g)) as Game;

export const canTab = (c: Card, p: Card[]) => {
  const t = last(p);
  return t ? t.u && red(t) !== red(c) && t.r === c.r + 1 : c.r === 12;
};
export function foundFor(g: Game, c: Card): number {
  for (let i = 0; i < 4; i++) {
    const t = last(g.found[i]!);
    if (t ? t.s === c.s && t.r + 1 === c.r : c.r === 0) return i;
  }
  return -1;
}
export function cardsOf(g: Game, s: Src): Card[] {
  if (s.t === 'waste') return g.waste.length ? [last(g.waste)!] : [];
  if (s.t === 'found') return g.found[s.i]!.length ? [last(g.found[s.i]!)!] : [];
  return g.tab[s.i]!.slice(s.k);
}
function take(g: Game, s: Src): Card[] {
  if (s.t === 'waste') return [g.waste.pop()!];
  if (s.t === 'found') return [g.found[s.i]!.pop()!];
  return g.tab[s.i]!.splice(s.k);
}
function flip(g: Game, s: Src) {
  if (s.t !== 'tab') return;
  const t = last(g.tab[s.i]!);
  if (t) t.u = true;
}

/** Move `s` onto column `i` or a foundation (`i` ignored: the one that fits). False = not allowed, nothing changed. */
export function tryMove(g: Game, s: Src, t: Dest['t'], i: number): boolean {
  const cs = cardsOf(g, s);
  if (!cs.length) return false;
  if (t === 'tab') {
    if ((s.t === 'tab' && s.i === i) || !canTab(cs[0]!, g.tab[i]!)) return false;
    const m = take(g, s);
    flip(g, s);
    g.tab[i]!.push(...m);
    return true;
  }
  if (cs.length !== 1) return false;
  const f = foundFor(g, cs[0]!);
  if (f < 0 || (s.t === 'found' && s.i === f)) return false;
  const m = take(g, s);
  flip(g, s);
  g.found[f]!.push(...m);
  return true;
}

/** Turn `draw` cards from the stock onto the waste; an empty stock takes the waste back. */
export function drawStock(g: Game, draw: number) {
  if (!g.stock.length) {
    g.stock = g.waste.reverse().map((c) => ({ ...c, u: false }));
    g.waste = [];
    return;
  }
  for (let n = 0; n < draw && g.stock.length; n++) {
    const c = g.stock.pop()!;
    c.u = true;
    g.waste.push(c);
  }
}

/** Where a tap sends it: a foundation if it fits, else the first column it fits (filled columns first; no pointless king shuffle). */
export function bestDest(g: Game, s: Src): Dest | null {
  const cs = cardsOf(g, s);
  if (!cs.length || !cs[0]!.u) return null;
  if (cs.length === 1) {
    const f = foundFor(g, cs[0]!);
    if (f >= 0 && !(s.t === 'found' && s.i === f)) return { t: 'found', i: f };
  }
  const order = [...g.tab.keys()].sort((a, b) => Number(g.tab[b]!.length > 0) - Number(g.tab[a]!.length > 0));
  for (const j of order) {
    if ((s.t === 'tab' && s.i === j) || !canTab(cs[0]!, g.tab[j]!)) continue;
    if (!g.tab[j]!.length && s.t === 'tab' && s.k === 0) continue;
    return { t: 'tab', i: j };
  }
  return null;
}

/** Whether `s` may go to `d` (a foundation: the one it fits, whichever `d.i` says). */
export function canMove(g: Game, s: Src, d: Dest): boolean {
  const cs = cardsOf(g, s);
  if (!cs.length || !cs[0]!.u) return false;
  if (d.t === 'tab') return !(s.t === 'tab' && s.i === d.i) && canTab(cs[0]!, g.tab[d.i]!);
  const f = cs.length === 1 ? foundFor(g, cs[0]!) : -1;
  return f >= 0 && !(s.t === 'found' && s.i === f);
}

/** Useful moves, best first: reveal a card, waste to foundation, foundation, waste to column… */
export function moveCands(g: Game): { s: Src; d: Dest; score: number }[] {
  const srcs: Src[] = [];
  const out: { s: Src; d: Dest; score: number }[] = [];
  if (g.waste.length) srcs.push({ t: 'waste', i: 0, k: 0 });
  g.tab.forEach((p, i) => p.forEach((c, k) => c.u && srcs.push({ t: 'tab', i, k })));
  for (const s of srcs) {
    const cs = cardsOf(g, s);
    const c = cs[0]!;
    const reveals = s.t === 'tab' && s.k > 0 && !g.tab[s.i]![s.k - 1]!.u;
    if (cs.length === 1) {
      const f = foundFor(g, c);
      if (f >= 0) out.push({ s, d: { t: 'found', i: f }, score: s.t === 'waste' ? 9 : reveals ? 10 : 8 });
    }
    g.tab.forEach((p, j) => {
      if ((s.t === 'tab' && s.i === j) || !canTab(c, p) || (!p.length && s.t === 'tab' && s.k === 0)) return;
      let sc = 0;
      if (reveals) sc = 7;
      else if (s.t === 'waste') sc = 5;
      else if (s.t === 'tab' && s.k > 0) sc = foundFor(g, g.tab[s.i]![s.k - 1]!) >= 0 ? 3 : 0;
      else if (s.t === 'tab' && s.k === 0) sc = 1;
      if (sc > 0) out.push({ s, d: { t: 'tab', i: j }, score: sc - (p.length ? 0 : 0.5) });
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Would drawing ever turn up a card that can go somewhere? */
function drawHelps(g: Game, draw: number): boolean {
  let st = [...g.stock];
  let w = [...g.waste];
  if (!st.length && !w.length) return false;
  for (let n = 0; n < 120; n++) {
    if (!st.length) {
      if (!w.length) return false;
      st = w.slice().reverse();
      w = [];
    } else for (let m = 0; m < draw && st.length; m++) w.push(st.pop()!);
    const c = last(w);
    if (c && (foundFor(g, c) >= 0 || g.tab.some((p) => canTab(c, p)))) return true;
  }
  return false;
}

export function hint(g: Game, draw: number): Hint {
  const m = moveCands(g)[0];
  if (m) return { type: 'move', s: m.s, d: m.d };
  return { type: drawHelps(g, draw) ? 'draw' : 'none' };
}

/** Make the hinted move (or draw). False = no move left. */
export function step(g: Game, draw: number): boolean {
  const h = hint(g, draw);
  if (h.type === 'none') return false;
  if (h.type === 'draw') drawStock(g, draw);
  else tryMove(g, h.s, h.d.t, h.d.i);
  return true;
}

/** Follow the hints on `g` (mutated) until won, stuck or repeating. */
export function playOut(g: Game, draw: number, limit: number): boolean {
  const seen = new Set<string>();
  for (let n = 0; n < limit; n++) {
    if (won(g)) return true;
    const k = JSON.stringify(g);
    if (seen.has(k)) return false;
    seen.add(k);
    if (!step(g, draw)) return false;
  }
  return won(g);
}

/** Every card face up and the hints can finish it: offer Auto-finish. */
export const canFinish = (g: Game, draw: number) => !won(g) && g.tab.every((p) => p.every((c) => c.u)) && playOut(clone(g), draw, 1500);
