import type { RulesIntent, RulesView, SeatId } from '@cardtable/schema';
import { type Run, emit, turnOrder } from '../eval';
import { type Dest, type Game, type Src, KLONDIKE_ZONES, bestDest, cardsOf, canFinish, canMove, destOf, foundFor, fromZones, hint, srcOf, won, zoneOf } from '../klondike';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- klondike (Solitaire): one player; every move is a rules intent this pattern checks, then makes on the table ----

type View = NonNullable<RulesView['klondike']>;

/** Hint, Auto-finish and the win, from the table as it is now. */
function refresh(run: Run) {
  const { rs } = run;
  const k = rs.klondike!;
  const g = fromZones(run.state.zones);
  if (won(g)) {
    Object.assign(k, { won: true, finish: false, hint: { kind: 'none' } });
    rs.winners = rs.gameWinners = turnOrder(run.state).slice(0, 1);
    rs.phase = 'over';
    return;
  }
  const h = hint(g, k.draw);
  k.hint = h.type === 'move' ? { kind: 'move', from: zoneOf(h.s), at: h.s.t === 'tab' ? h.s.k : positionOfTop(g, h.s), to: zoneOf(h.d) } : { kind: h.type };
  k.finish = canFinish(g, k.draw);
}
const positionOfTop = (g: Game, s: Src) => (s.t === 'waste' ? g.waste.length : g.found[s.i]!.length) - 1;

/** Turn `draw` cards from the stock onto the waste, face up; an empty stock takes the whole waste back, face down. */
function turnStock(run: Run, g: Game, draw: number) {
  if (g.stock.length) emit(run, { type: 'move', from: { zone: 'stock' }, to: { zone: 'waste' }, cards: { top: Math.min(draw, g.stock.length) }, faceUp: true });
  else emit(run, { type: 'move', from: { zone: 'waste' }, to: { zone: 'stock' }, cards: { top: g.waste.length }, faceUp: false });
}

/** Move `s` to `d` (a foundation: the one it fits) and turn up the column card it uncovers. */
function place(run: Run, g: Game, s: Src, d: Dest) {
  const from = { zone: zoneOf(s) };
  const to = { zone: zoneOf(d.t === 'found' ? { t: 'found', i: foundFor(g, cardsOf(g, s)[0]!) } : d) };
  const len = s.t === 'tab' ? g.tab[s.i]!.length : 0;
  const at = s.t === 'tab' ? Array.from({ length: len - s.k }, (_, n) => s.k + n) : [positionOfTop(g, s)];
  emit(run, { type: 'move', from, to, cards: { at } });
  if (s.t === 'tab' && s.k > 0 && !g.tab[s.i]![s.k - 1]!.u) emit(run, { type: 'flip', zone: from, cards: { at: [s.k - 1] } });
}

function intent(run: Run, _seat: SeatId, ri: RulesIntent): string | null {
  const k = run.rs.klondike!;
  const g = fromZones(run.state.zones);
  switch (ri.type) {
    case 'stock':
      if (!g.stock.length && !g.waste.length) return 'the stock is empty';
      turnStock(run, g, k.draw);
      break;
    case 'place': {
      const s = srcOf(g, ri.from, ri.at);
      if (!s) return 'pick a face-up card';
      const d = ri.to === undefined ? bestDest(g, s) : destOf(ri.to);
      if (!d) return ri.to === undefined ? 'that card has nowhere to go' : 'cards go on a column or a foundation';
      if (!canMove(g, s, d)) return d.t === 'found' ? 'foundations build up by suit from the ace' : 'columns build down in alternating colours; only a king goes in an empty column';
      place(run, g, s, d);
      break;
    }
    case 'autoStep': {
      const h = hint(g, k.draw);
      if (h.type === 'none') return 'no moves left';
      if (h.type === 'draw') turnStock(run, g, k.draw);
      else place(run, g, h.s, h.d);
      break;
    }
    default:
      return `you can't ${ri.type} in Solitaire`;
  }
  k.moves += 1;
  return null;
}

export const klondike: PartyPattern<'klondike'> = {
  name: 'klondike',
  zones: KLONDIKE_ZONES,
  owns: (rs) => !!rs.klondike,
  moveHint: 'tap or drag the cards',
  strict: true,
  start(run, p) {
    const view: View = { draw: p.draw, moves: 0, hint: { kind: 'none' }, finish: false, won: false };
    run.rs.phase = 'play';
    run.rs.klondike = view;
    refresh(run);
  },
  allowed: (_state, rs) => (rs.klondike?.won ? [] : [{ type: 'stock' }, { type: 'place' }, { type: 'autoStep' }]),
  event: (run) => refresh(run),
  intent,
  view: (rs) => ({ klondike: rs.klondike! }),
  deadline: () => NO_CLOCK,
  timeout: () => {},
};
