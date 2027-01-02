import type { CardId } from '@cardtable/schema';
import { type PointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LandCard } from './LandCard';
import { fanOf } from './landFan';
import { cue } from './landSound';

// How cards answer to a finger or the mouse, ported from github.com/aarsh-mehta/mono-deal (FannedCards, peek-hand-touch, usePointerCardDrag).

/** Where a card was let go: it flies on from there. */
export type Dropped = { card: CardId; x: number; y: number; w: number };
type Grab = { card: CardId; id: number; x: number; y: number; x0: number; y0: number; w: number; lift: boolean; moving: boolean; sliding: boolean; slide: ((x: number) => CardId) | null; over: Element | null };
/** `lift` = it may be dragged; `slide` = a finger moving sideways raises other cards instead, and says which one. */
export type Grip = (card: CardId, lift: boolean, slide?: (x: number) => CardId) => { onPointerDown: (e: PointerEvent<HTMLElement>) => void };

/** The click that ends a drag is not a tap on whatever lies there. */
function swallowClick() {
  const stop = (e: MouseEvent) => e.stopPropagation();
  addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', stop, { capture: true }), 60);
}

/**
 * Drag a card. `onDrop` gets the card and what it was let go on: the nearest `data-drop` ('bank', 'streets', a set's
 * colour, 'play'); it returns true once the card is played, which keeps it hidden until the table answers.
 */
export function useCardDrag(onDrop: (card: CardId, on: string) => boolean) {
  const [held, setHeld] = useState<CardId | null>(null);
  const [gone, setGone] = useState<CardId | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const dropped = useRef<Dropped | null>(null);
  const at = useRef<Grab | null>(null);
  const place = () => {
    const d = at.current;
    if (d && ghost.current) Object.assign(ghost.current.style, { width: `${d.w}px`, transform: `translate(${d.x}px, ${d.y}px) translate(-50%, -50%) scale(1.08)` });
  };
  useLayoutEffect(place, [held]);
  // A played card whose move was refused comes back to the hand.
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => setGone(null), 2000);
    return () => clearTimeout(t);
  }, [gone]);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  // On the window, not the card: a quick flick leaves the card before its first move event.
  useEffect(() => {
    const over = (d: Grab, el: Element | null) => {
      if (d.over === el) return;
      d.over?.removeAttribute('data-over');
      el?.setAttribute('data-over', '');
      d.over = el;
    };
    /** Whether this movement takes the card out. With a finger: a pull up does, a slide raises the cards it passes. */
    const pulls = (d: Grab, dx: number, dy: number) => {
      if (!d.slide) return d.lift && Math.hypot(dx, dy) >= 8;
      if (!d.sliding) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) <= 10) return false;
        if (d.lift && dy < 0 && -dy >= Math.abs(dx) * 0.5) return true;
        d.sliding = true;
      }
      if (d.lift && -dy >= 24 && -dy >= Math.abs(dx) * 0.25) return true;
      d.card = d.slide(d.x);
      return false;
    };
    const move = (e: globalThis.PointerEvent) => {
      const d = at.current;
      if (!d || e.pointerId !== d.id) return;
      Object.assign(d, { x: e.clientX, y: e.clientY });
      if (!d.moving) {
        if (!pulls(d, d.x - d.x0, d.y - d.y0)) return;
        d.moving = true;
        setHeld(d.card);
      }
      place();
      over(d, document.elementFromPoint(d.x, d.y)?.closest('.table.land [data-drop]') ?? null);
    };
    const end = (e: globalThis.PointerEvent) => {
      const d = at.current;
      if (!d || e.pointerId !== d.id) return;
      const on = d.moving && e.type === 'pointerup' && d.over?.getAttribute('data-drop');
      over(d, null);
      at.current = null;
      setHeld(null);
      if (d.moving) swallowClick();
      if (!on) return;
      dropped.current = { card: d.card, x: d.x, y: d.y, w: d.w };
      if (drop.current(d.card, on)) setGone(d.card);
      else dropped.current = null;
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    return () => (removeEventListener('pointermove', move), removeEventListener('pointerup', end), removeEventListener('pointercancel', end));
  }, []);
  const grip: Grip = (card, lift, slide) => ({
    onPointerDown: (e) => {
      // One finger owns the card; a second one on the screen changes nothing.
      if (e.button !== 0 || !e.isPrimary) return;
      at.current = { card, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, w: e.currentTarget.offsetWidth, lift, moving: false, sliding: false, slide: e.pointerType === 'mouse' ? null : (slide ?? null), over: null };
    },
  });
  return { held, gone, ghost: ghost as RefObject<HTMLDivElement | null>, dropped, grip };
}

/** Your hand, fanned. The card under the mouse or finger rises, straightens and pushes its neighbours aside. */
export function LandHand({ cards, picked, canTap, canDrag, hidden, shake, grip, onTap }: {
  cards: readonly CardId[];
  picked: readonly CardId[];
  canTap: boolean;
  canDrag: boolean;
  /** In the air, or on its way to the table. */
  hidden: readonly (CardId | null)[];
  /** It can't go there. */
  shake: CardId | null;
  grip: Grip;
  onTap: (c: CardId) => void;
}) {
  const rail = useRef<HTMLUListElement>(null);
  const [size, setSize] = useState({ rail: 360, w: 88 });
  const [raised, setRaised] = useState<number | null>(null);
  const last = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = rail.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.querySelector<HTMLElement>('[data-card]')?.offsetWidth;
      if (el.offsetWidth && w) setSize((s) => (s.rail === el.offsetWidth && s.w === w ? s : { rail: el.offsetWidth, w }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [cards.length > 0]);
  // Cards came or went, or one was picked: nothing stays raised.
  const now = `${cards.join()}|${picked.join()}`;
  useEffect(() => setRaised(null), [now]);
  const peek = raised !== null && raised < cards.length ? raised : null;
  const fan = fanOf(cards.length, size.rail, size.w, peek);
  const raise = (i: number | null, buzz = false) => {
    if (buzz && i !== last.current) cue('peek');
    last.current = i;
    setRaised(i);
  };
  const under = (clientX: number) => {
    const r = rail.current!.getBoundingClientRect();
    return fan.at(clientX - r.left - r.width / 2);
  };
  const slide = (x: number) => {
    const i = under(x);
    raise(i, true);
    return cards[i]!;
  };
  const mouse = (e: PointerEvent) => e.pointerType === 'mouse';
  return (
    <ul ref={rail} className={`lg-hand${peek === null ? '' : ' peeking'}`} aria-label="Your hand" onPointerMove={(e) => mouse(e) && !e.buttons && cards.length > 0 && raise(under(e.clientX))} onPointerLeave={(e) => mouse(e) && raise(null)}>
      {cards.map((c, i) => {
        const { x, tilt, z } = fan.cards[i]!;
        const g = grip(c, canDrag, slide);
        return (
          <li
            key={c}
            data-card={c}
            className={`${i === peek ? 'up' : ''}${picked.includes(c) ? ' picked' : ''}${hidden.includes(c) ? ' held' : ''}`}
            style={{ zIndex: z, transform: `translateX(calc(-50% + ${x.toFixed(1)}px)) translateY(calc(${(Math.abs(i - (cards.length - 1) / 2) * 1.5).toFixed(1)}px - var(--up, 0px))) rotate(${tilt.toFixed(2)}deg)` }}
            onPointerDown={(e) => {
              if (!mouse(e)) raise(i);
              g.onPointerDown(e);
            }}
          >
            <button
              type="button"
              className={`lg-card${picked.includes(c) ? ' picked' : ''}${shake === c ? ' shake' : ''}`}
              disabled={!canTap}
              aria-pressed={picked.includes(c)}
              onFocus={(e) => e.currentTarget.matches(':focus-visible') && raise(i)}
              onBlur={() => setRaised(null)}
              onClick={() => onTap(c)}
            >
              <LandCard id={c} />
            </button>
          </li>
        );
      })}
      {!cards.length && <li className="lg-empty">Your hand is empty. You draw 5 at your next turn.</li>}
    </ul>
  );
}
