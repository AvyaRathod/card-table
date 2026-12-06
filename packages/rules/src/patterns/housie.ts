import { type GameState, type RulesIntent, type RulesView, type SeatId, parseTextCard } from '@cardtable/schema';
import { type RulesState, type Run, emit, moveCards, turnOrder, isGm, slots } from '../eval';
import { type PartyPattern, NO_CLOCK, type Allowed } from './contract';

// ---- housie (tambola): the app is the host's helper. Random tickets, numbers drawn for the host to call out, claims checked. ----

/** The housie pattern's zones: the 90 numbers still in the bag, and those drawn. Neither shows any faces. */
const H = { bag: 'bag', called: 'called' };
type Housie = NonNullable<RulesState['housie']>;
type PrizeName = Housie['prizes'][number]['prize'];
const PRIZES: PrizeName[] = ['line1', 'line2', 'line3', 'corners', 'full1', 'full2', 'full3'];
const BINGO_PRIZES: PrizeName[] = ['bingo1', 'bingo2', 'full1'];

/** Small seeded generator (mulberry32): tickets from the crypto-shuffled bag, so every client replays the same. */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const fnv = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const shuffled = <T>(xs: T[], rand: () => number) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/**
 * A standard ticket: 3×9, 15 numbers, 5 a row, every column 1–3 numbers (column c: 1–9, 10–19, …, 80–90), ascending
 * down each column. Columns are placed most-filled first onto the emptiest rows, so the rows always end at 5 each.
 */
export function housieTicket(rand: () => number): number[][] {
  const counts = Array<number>(9).fill(1);
  for (let extra = 6; extra > 0; ) {
    const c = Math.floor(rand() * 9);
    if (counts[c]! < 3) counts[c]!++, extra--;
  }
  const grid = [0, 1, 2].map(() => Array<number>(9).fill(0));
  const load = [0, 0, 0];
  const cols = shuffled([...counts.keys()], rand).sort((a, b) => counts[b]! - counts[a]!);
  for (const c of cols) {
    const rows = shuffled([0, 1, 2], rand).sort((a, b) => load[a]! - load[b]!).slice(0, counts[c]).sort();
    const lo = c === 0 ? 1 : c * 10;
    const hi = c === 8 ? 90 : c * 10 + 9;
    const nums = shuffled(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), rand).slice(0, rows.length).sort((a, b) => a - b);
    rows.forEach((r, i) => ((grid[r]![c] = nums[i]!), load[r]!++));
  }
  return grid;
}

/** A Bingo card: 5×5, column c (B I N G O) holds 5 of 15c+1…15c+15, ascending down; the centre is free (0). */
export function bingoCard(rand: () => number): number[][] {
  const cols = [0, 1, 2, 3, 4].map((c) => shuffled(Array.from({ length: 15 }, (_, i) => 15 * c + i + 1), rand).slice(0, 5).sort((a, b) => a - b));
  return [0, 1, 2, 3, 4].map((r) => cols.map((col, c) => (r === 2 && c === 2 ? 0 : col[r]!)));
}

/** A Bingo card's 12 lines (5 rows, 5 columns, 2 diagonals), each without the free centre. */
export function bingoLines(card: number[][]): number[][] {
  const at = (r: number, c: number) => card[r]![c]!;
  const idx = [0, 1, 2, 3, 4];
  const lines = [...idx.map((r) => idx.map((c) => at(r, c))), ...idx.map((c) => idx.map((r) => at(r, c))), idx.map((i) => at(i, i)), idx.map((i) => at(i, 4 - i))];
  return lines.map((l) => l.filter((n) => n > 0));
}

/** The numbers a prize needs: a row's 5, the first and last of the top and bottom rows, or all 15. */
export function prizeNumbers(ticket: number[][], prize: PrizeName): number[] {
  const row = (r: number) => ticket[r]!.filter((n) => n > 0);
  if (prize === 'line1' || prize === 'line2' || prize === 'line3') return row(Number(prize.at(-1)) - 1);
  if (prize === 'corners') return [row(0)[0]!, row(0).at(-1)!, row(2)[0]!, row(2).at(-1)!];
  return ticket.flat().filter((n) => n > 0);
}

function housieAllowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const h = rs.housie!;
  if (h.over) return [];
  const a: Allowed[] = [];
  if (isGm(state, seat)) a.push({ type: 'call' }, { type: 'check' });
  if (h.tickets[seat]) a.push({ type: 'mark' });
  return a;
}

function startHousie(run: Run, bingo: boolean) {
  const { state } = run;
  const rand = mulberry(fnv(slots(state, { zone: H.bag }).map((c) => c.id).join()));
  const tickets = Object.fromEntries(turnOrder(state).map((s) => [s, bingo ? bingoCard(rand) : housieTicket(rand)]));
  run.rs.phase = 'play';
  run.rs.housie = {
    host: state.seats.find((s) => s.role === 'gm')?.id ?? null, tickets, marks: {}, called: [],
    prizes: (bingo ? BINGO_PRIZES : PRIZES).map((prize) => ({ prize, winner: null })), check: null, over: false,
  };
  emit(run, { type: 'shuffle', zone: { zone: H.bag } }); // a fresh order for the draws, unrelated to the tickets
}

function housieIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const h = run.rs.housie!;
  switch (ri.type) {
    case 'call': {
      const top = slots(run.state, { zone: H.bag }).at(-1);
      if (!top) return 'all the numbers are out';
      h.called.push(parseTextCard(top.id)!.n + 1);
      moveCards(run, { zone: H.bag }, { zone: H.called }, 1, false);
      return null;
    }
    case 'mark': {
      if (!h.tickets[seat]!.flat().includes(ri.n)) return 'that number is not on your ticket';
      const m = (h.marks[seat] ??= []);
      h.marks[seat] = m.includes(ri.n) ? m.filter((x) => x !== ri.n) : [...m, ri.n];
      return null;
    }
    case 'check': {
      const ticket = h.tickets[ri.seat];
      if (!ticket) return 'that player has no ticket';
      const group = ri.prize === 'full' || ri.prize === 'bingo';
      const open = h.prizes.find((p) => (group ? p.prize.startsWith(ri.prize) : p.prize === ri.prize) && !p.winner);
      if (!open) return group ? `every ${ri.prize === 'full' ? 'full house' : 'Bingo'} is won` : 'that prize is already won';
      // Bingo: any complete line; else show the line closest to done.
      const called = (n: number) => h.called.includes(n);
      const need = open.prize.startsWith('bingo')
        ? bingoLines(ticket).sort((a, b) => b.filter(called).length / b.length - a.filter(called).length / a.length)[0]!
        : prizeNumbers(ticket, open.prize);
      const ok = need.every(called);
      h.check = { seat: ri.seat, prize: open.prize, ok, ticket, need };
      if (!ok) return null;
      open.winner = ri.seat;
      run.log.push(`${ri.seat} won ${open.prize}`);
      if (h.prizes.every((p) => p.winner)) {
        h.over = true;
        run.rs.phase = 'over';
        run.rs.winners = run.rs.gameWinners = [...new Set(h.prizes.map((p) => p.winner!))];
        emit(run, { type: 'end' });
      }
      return null;
    }
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function housieView({ tickets, marks, called, ...h }: Housie): Pick<RulesView, 'housie' | 'tickets'> {
  const mine: NonNullable<RulesView['tickets']> = {};
  for (const [s, ticket] of Object.entries(tickets)) mine[s] = { ticket, marks: marks[s] ?? [] };
  if (h.host) mine[h.host] = { ...(mine[h.host] ?? { ticket: null, marks: [] }), called };
  return { housie: { ...h, count: called.length }, tickets: mine };
}

export const housie: PartyPattern<'housie'> = {
  name: 'housie',
  zones: Object.values(H),
  owns: (rs) => !!rs.housie,
  moveHint: 'use the buttons',
  start: (run, p) => startHousie(run, p.bingo),
  allowed: housieAllowed,
  // The new host calls and checks.
  event: (run, e) => {
    if (e.kind === 'gmChanged') run.rs.housie!.host = e.seat;
  },
  intent: housieIntent,
  view: (rs) => housieView(rs.housie!),
  deadline: () => NO_CLOCK,
  timeout: () => {},
};
