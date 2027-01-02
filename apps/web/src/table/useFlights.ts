import type { CardId, RulesView, SeatId } from '@cardtable/schema';
import { LAND_ASPECT } from './LandCard';
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react';

type Land = NonNullable<RulesView['land']>;
type News = Land['news'][number];
/** A place on the table, measured from the table's own corner, so scrolling does not move it. */
export type Spot = { x: number; y: number; w: number };
/** One card on its way. No `id` = face down. `mid` = it stops there, big, so everyone sees what was played or taken. */
export type Flight = { key: number; id: CardId | null; from: Spot; mid: Spot | null; to: Spot; delay: number };

/** What the table looked like after the last move. */
export type Before = { discard: CardId | null; n: number; hand: readonly CardId[]; held: Record<SeatId, number>; at: ReadonlyMap<CardId, SeatId> };
/** A card's journey: from a card that lay on a table, a player (their hand), or the draw pile; to its place, a player or the played pile. */
export type Move = { id: CardId | null; from: { card: CardId } | { seat: SeatId } | 'stock'; to: 'place' | 'discard' | { seat: SeatId }; show: boolean };

const cardsAt = (g: Land) => new Map(g.order.flatMap((s) => [...g.tables[s]!.bank, ...g.tables[s]!.sets.flatMap((x) => [...x.builds, ...x.cards])].map((c) => [c, s] as const)));
export const lookAt = (g: Land, hand: readonly CardId[]): Before => ({ discard: g.discard, n: g.news.at(-1)?.n ?? 0, hand, held: Object.fromEntries(g.order.map((s) => [s, g.tables[s]!.hand])), at: cardsAt(g) });

/** Which cards moved since `was`, and the news line that explains the ones shown big. */
export function movesSince(was: Before, g: Land, hand: readonly CardId[], me: SeatId): { moves: Move[]; say: News | null } {
  const fresh = g.news.filter((n) => n.n > was.n);
  const taken = fresh.findLast((n) => n.what === 'took' || n.what === 'swapped' || n.what === 'shared');
  const played = fresh.findLast((n) => n.what === 'play' && n.card === g.discard);
  const moves: Move[] = [];
  if (g.discard && g.discard !== was.discard && played) moves.push({ id: g.discard, from: was.at.has(g.discard) ? { card: g.discard } : { seat: played.seat }, to: 'discard', show: played.seat !== me });
  for (const [id, seat] of cardsAt(g)) {
    const before = was.at.get(id);
    if (before === seat) continue;
    moves.push({ id, from: before ? { card: id } : { seat }, to: 'place', show: !!before && !!taken });
  }
  // Cards out of a hand (Shakedown) are known only to the two players: the rest see their backs.
  const grab = fresh.find((n) => n.what === 'took' && !n.card);
  for (const id of hand) if (!was.hand.includes(id)) moves.push({ id, from: grab?.seat === me ? { seat: grab.to! } : 'stock', to: 'place', show: grab?.seat === me });
  for (const s of g.order) {
    if (s === me) continue;
    const more = g.tables[s]!.hand - (was.held[s] ?? 0);
    const from = grab?.seat === s ? { seat: grab.to! } : ('stock' as const);
    for (let i = 0; i < Math.min(more, 5); i++) moves.push({ id: null, from, to: { seat: s }, show: from !== 'stock' });
  }
  return { moves, say: moves.some((m) => m.show) ? (taken ?? played ?? null) : null };
}

/** Cards fly from where they were to where they are: played, paid, stolen, drawn. Nothing moves for people who asked for less motion. */
export function useFlights(root: RefObject<HTMLElement | null>, g: Land | undefined, hand: readonly CardId[], me: SeatId, /** The card you just let go of, and where (on the screen). */ dropped?: RefObject<{ card: CardId; x: number; y: number; w: number } | null>) {
  const last = useRef<{ me: SeatId; turn: SeatId | null; look: Before; spots: Map<CardId, Spot> } | null>(null);
  const keys = useRef(0);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [say, setSay] = useState<{ news: News; key: number; at: Spot } | null>(null);
  const land = useCallback((key: number) => {
    setFlights((f) => f.filter((x) => x.key !== key));
    setSay((s) => (s?.key === key ? null : s));
  }, []);

  useLayoutEffect(() => {
    const el = root.current;
    if (!g || !el) return;
    const o = el.getBoundingClientRect();
    const spot = (e: Element | null): Spot | null => {
      const r = e?.getBoundingClientRect();
      return r?.width ? { x: r.left - o.left, y: r.top - o.top, w: r.width } : null;
    };
    const seatOf = (s: SeatId) => el.querySelector(`[data-seat="${CSS.escape(s)}"]`);
    const spots = new Map(
      [...el.querySelectorAll<HTMLElement>('[data-card]')].flatMap((e) => {
        // A table that is not the one on show: its cards come from and go to that player's name.
        const page = e.closest<HTMLElement>('[inert]')?.dataset.page;
        const at = page ? nameSpot(spot(seatOf(page))) : spot(e);
        return at ? [[e.dataset.card!, at] as const] : [];
      }),
    );
    const was = last.current;
    last.current = { me, turn: g.turn, look: lookAt(g, hand), spots };
    // The first look, or another player's view (test mode passes the phone): nothing moved.
    if (!was || was.me !== me || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { moves, say: news } = movesSince(was.look, g, hand, me);
    const [stock, discard] = [...el.querySelectorAll('.lg-pile .land-card, .lg-pile .lg-slot')].map(spot);
    const seatSpot = (s: SeatId): Spot | null => {
      if (s !== me) return nameSpot(spot(seatOf(s)));
      const at = spot(el.querySelector('.lg-bottom'));
      return at && { x: at.x + at.w / 2 - 40, y: at.y + 40, w: 80 };
    };
    const shown = moves.filter((m) => m.show);
    // What was played stops first; what it takes follows.
    const takes = shown.filter((m) => m.to !== 'discard');
    // The big stop is in the clear above your hand (or the question): smaller where little room is left.
    // When your turn starts the page scrolls to your own table (LandGrab): aim for where it will be.
    const top = g.turn === me && was.turn !== me ? Math.min(o.top, innerHeight - o.height) : o.top;
    const clear = (spot(el.querySelector('.lg-bottom'))?.y ?? innerHeight * 0.6 - o.top) + o.top;
    const big = Math.max(48, Math.min(112, (clear - 72) / LAND_ASPECT));
    const w = takes.length > 3 ? Math.min(76, big) : big;
    const gap = Math.min(w + 8, (o.width - w) / Math.max(1, takes.length - 1));
    const y = Math.max(8, (clear - big * LAND_ASPECT - 56) / 2) - top;
    let small = 0;
    const d = dropped?.current;
    if (dropped) dropped.current = null;
    const next = moves.flatMap((m): Flight[] => {
      const from = d && d.card === m.id && m.from !== 'stock' && 'seat' in m.from ? { x: d.x - d.w / 2 - o.left, y: d.y - (d.w * LAND_ASPECT) / 2 - o.top, w: d.w } : m.from === 'stock' ? stock : 'card' in m.from ? was.spots.get(m.from.card) : seatSpot(m.from.seat);
      const to = m.to === 'discard' ? discard : m.to === 'place' ? spots.get(m.id!) : seatSpot(m.to.seat);
      if (!from || !to) return [];
      const i = takes.indexOf(m);
      const mid = !m.show ? null : i < 0 ? { x: (o.width - big) / 2, y, w: big } : { x: (o.width - w) / 2 + (i - (takes.length - 1) / 2) * gap, y, w };
      const delay = i >= 0 ? i * 90 + (shown.length > takes.length ? 1100 : 0) : m.show ? 0 : small++ * 80;
      const f = { key: ++keys.current, id: m.id, from, mid, to, delay };
      // The card is in the air: its place stays empty until it lands.
      const place = m.to === 'discard' ? el.querySelectorAll('.lg-pile')[1]?.querySelector('.land-card') : m.to === 'place' ? el.querySelector(`[data-card="${CSS.escape(m.id!)}"]`) : null;
      place?.animate([{ opacity: 0 }, { opacity: 0 }], { duration: delay + flightMs(f) });
      return [f];
    });
    if (!next.length) return;
    setFlights((f) => [...f, ...next]);
    const lead = next.findLast((f) => f.mid);
    if (news && lead) setSay({ news, key: lead.key, at: { x: 0, y: y + lead.mid!.w * LAND_ASPECT + 10, w: o.width } });
  }, [root, g, hand, me]);

  return { flights, say, land };
}

/** A card's size and place on a player's name. */
const nameSpot = (s: Spot | null): Spot | null => s && { x: s.x + 6, y: s.y, w: 26 };

export const flightMs = (f: Pick<Flight, 'mid'>) => (f.mid ? 1900 : 480);
