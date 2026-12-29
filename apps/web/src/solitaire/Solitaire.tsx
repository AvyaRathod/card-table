'use client';
// Solitaire (Klondike) screen: the board, the bottom bar (New, Restart, level, Hint, Undo 5, Undo), Auto-finish, sound
// and the win box. Layout and feel from Uday's Solitaire (github.com/tany071/udays-solitaire); the cards are the app's
// own CardFace. The klondike pattern checks and makes every move: this screen sends `stock` / `place` / `autoStep`.
import { Klondike } from '@cardtable/rules';
import type { ViewCard } from '@cardtable/schema';
import { SOLITAIRE_LEVELS, type SolitaireLevel } from '@cardtable/templates';
import { recordFinished } from '../progress';
import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ScreenProps } from '../games/registry';
import { CardFace } from '../table/Card';
import { saveSound, soundOn } from '../table/sound';

const HINT_MS = 3500;
const STEP_MS = 110;
const LEVELS = Object.keys(SOLITAIRE_LEVELS) as SolitaireLevel[];
const STUCK = 'No more moves. Try Undo, or start a new game.';

// A soft card "tick": a short filtered noise burst.
let audio: AudioContext | null = null;
function tick() {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    const n = Math.floor(audio.sampleRate * 0.035);
    const buf = audio.createBuffer(1, n, audio.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    const src = audio.createBufferSource();
    src.buffer = buf;
    const f = audio.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1600;
    const v = audio.createGain();
    v.gain.value = 0.55;
    src.connect(f);
    f.connect(v);
    v.connect(audio.destination);
    src.start();
  } catch {}
}

const ICON: Record<string, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  undo: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  rew: (
    <>
      <polygon points="11 19 2 12 11 5 11 19" />
      <polygon points="22 19 13 12 22 5 22 19" />
    </>
  ),
  re: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </>
  ),
  lay: (
    <>
      <path d="m12 2 10 5-10 5L2 7z" />
      <path d="m2 17 10 5 10-5" />
      <path d="m2 12 10 5 10-5" />
    </>
  ),
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v10h14V10" />
    </>
  ),
  vol: (
    <>
      <path d="M11 5 6 9H2v6h4l5 4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />
    </>
  ),
  mute: (
    <>
      <path d="M11 5 6 9H2v6h4l5 4z" />
      <path d="m22 9-6 6m0-6 6 6" />
    </>
  ),
  bulb: (
    <>
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6M10 22h4" />
    </>
  ),
  spark: <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3z" />,
};
const Icon = ({ name }: { name: string }) => (
  <svg className="sol-icon" viewBox="0 0 24 24" aria-hidden="true">
    {ICON[name]}
  </svg>
);

/** A card's identity for animation: its id, or its place while it is face down. */
const keyOf = (c: ViewCard, zone: string, at: number) => ('id' in c ? c.id : `${zone}:${at}`);
const up = (c: ViewCard | undefined) => !!c && 'id' in c && c.faceUp;

export function Solitaire({ snap, sendRules, local }: ScreenProps) {
  const k = snap.rules?.klondike;
  const turn = typeof snap.def.turn === 'object' && snap.def.turn.pattern === 'klondike' ? snap.def.turn : null;
  const level: SolitaireLevel = turn?.winnable ? 'easy' : turn?.draw === 3 ? 'hard' : 'medium';
  const cards = (z: string) => snap.zones[z]?.cards ?? [];
  const g = Klondike.fromZones(snap.zones);
  const moves = k?.moves ?? 0;
  const undoCount = local?.undoCount ?? 0;

  const [sound, setSound] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [lit, setLit] = useState<{ cards: string[]; pile: string } | null>(null);
  const [auto, setAuto] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  const toastT = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(k);
  latest.current = k;
  useEffect(() => setSound(soundOn()), []);

  const say = (msg: string, ms = 2500) => {
    setToast(msg);
    clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToast(null), ms);
  };
  // A tick on every move and undo; a stale hint goes.
  const lastMoves = useRef(moves);
  useEffect(() => {
    if (moves === lastMoves.current) return;
    lastMoves.current = moves;
    setLit(null);
    if (sound) tick();
  }, [moves, sound]);
  // XP for a win (Solitaire decides it on screen; the same key as a finished game, so it counts once).
  useEffect(() => {
    if (k?.won) recordFinished(snap, snap.seats[0]?.id ?? 's1', true);
  }, [k?.won]); // once, when it is won
  // Stuck: nothing left to do.
  useEffect(() => {
    if (!k || k.won || auto || !undoCount || k.hint.kind !== 'none') return;
    const t = setTimeout(() => say(STUCK, 4000), 350);
    return () => clearTimeout(t);
  }, [k?.hint.kind, moves, auto]); // eslint-disable-line react-hooks/exhaustive-deps

  const shake = (el: Element | null | undefined) =>
    el instanceof HTMLElement && el.animate?.([{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }], { duration: 200 });

  /** A tap: the stock turns cards; a face-up card goes to the best place it can, or shakes. */
  const tap = (zone: string, at: number, el?: Element | null) => {
    if (auto || !sendRules) return;
    if (zone === 'stock') return g.stock.length || g.waste.length ? sendRules({ type: 'stock' }) : undefined;
    const s = Klondike.srcOf(g, zone, at);
    if (!s || s.t === 'found' || !Klondike.bestDest(g, s)) return void shake(el);
    sendRules({ type: 'place', from: zone, at });
  };
  /** Where an element sits: its zone and card position (a pile itself = past its last card). */
  const placeOf = (el: Element | null) => {
    const p = el?.closest<HTMLElement>('[data-z]');
    if (!p) return null;
    const zone = p.dataset.z!;
    return { zone, at: p.dataset.at === undefined ? cards(zone).length : Number(p.dataset.at), el: p };
  };

  // Drag a face-up card (and what's on it); drop on a column or a foundation.
  const drag = useRef<{ zone: string; at: number; x: number; y: number; id: number; el: HTMLElement; els: HTMLElement[] | null } | null>(null);
  const justDragged = useRef(false);
  const dropRef = useRef<(zone: string, at: number, on: Element | undefined) => void>(() => {});
  dropRef.current = (zone, at, on) => {
    const d = placeOf(on?.closest('[data-drop]') ?? null);
    const s = Klondike.srcOf(g, zone, at);
    const dest = d && Klondike.destOf(d.zone);
    if (s && dest && Klondike.canMove(g, s, dest)) sendRules?.({ type: 'place', from: zone, at, to: d.zone });
  };
  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.button > 0 || auto) return;
    const el = (e.target as Element).closest<HTMLElement>('.sol-card.up');
    const at = placeOf(el);
    if (!el || !at || at.zone === 'stock') return;
    drag.current = { zone: at.zone, at: at.at, x: e.clientX, y: e.clientY, id: e.pointerId, el, els: null };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.els) {
        if (Math.hypot(dx, dy) < 8) return;
        d.els = d.zone.startsWith('t') ? [...(board.current?.querySelectorAll<HTMLElement>(`.sol-card[data-z="${d.zone}"]`) ?? [])].filter((c) => Number(c.dataset.at) >= d.at) : [d.el];
        d.els.forEach((c) => c.classList.add('lifted'));
      }
      d.els.forEach((c) => (c.style.transform = `translate(${dx}px,${dy}px)`));
    };
    const end = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      drag.current = null;
      if (!d.els) return;
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 60);
      const els = d.els;
      const hit = e.type === 'pointerup' ? document.elementsFromPoint(e.clientX, e.clientY).find((n) => !els.some((c) => c.contains(n)) && !!n.closest('[data-drop]')) : undefined;
      els.forEach((c) => {
        c.style.transform = '';
        c.classList.remove('lifted');
      });
      dropRef.current(d.zone, d.at, hit);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  // Cards glide from where they were to where they are (skipped with reduced motion).
  const rects = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const els = [...(board.current?.querySelectorAll<HTMLElement>('.sol-card[data-key]') ?? [])];
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map<string, DOMRect>();
    for (const el of els) {
      const n = el.getBoundingClientRect();
      next.set(el.dataset.key!, n);
      const o = rects.current.get(el.dataset.key!);
      if (calm || !o || !el.animate) continue;
      const dx = o.left - n.left;
      const dy = o.top - n.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.style.zIndex = '100';
      const a = el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
      a.onfinish = a.oncancel = () => (el.style.zIndex = '');
    }
    rects.current = next;
  });

  if (!k) return <div className="loading">Loading…</div>;

  const showHint = () => {
    const h = k.hint;
    if (h.kind === 'none') return say(STUCK, 4000);
    if (h.kind === 'draw') {
      setLit({ cards: [], pile: 'stock' });
      say('No move on the table. Draw a card.');
    } else {
      setLit({ cards: cards(h.from).slice(h.at).map((c, i) => keyOf(c, h.from, h.at + i)), pile: h.to });
      say(h.to.startsWith('f') ? 'Move this card up to the top' : 'Move this card to the highlighted column');
    }
    setTimeout(() => setLit(null), HINT_MS);
  };
  const runFinish = () => {
    if (auto || !sendRules) return;
    setAuto(true);
    let steps = 0;
    const loop = () => {
      const now = latest.current;
      if (!now || now.won || now.hint.kind === 'none' || steps++ > 400) return setAuto(false);
      sendRules({ type: 'autoStep' });
      setTimeout(loop, STEP_MS);
    };
    loop();
  };
  const toggleSound = () => {
    const on = !sound;
    setSound(on);
    saveSound(on);
    if (on) tick();
  };

  const cardEl = (c: ViewCard, zone: string, at: number, top: string) => {
    const key = keyOf(c, zone, at);
    const live = up(c) || zone === 'stock';
    return (
      <div
        key={key}
        className={`sol-card${up(c) ? ' up' : ''}${lit?.cards.includes(key) ? ' hint' : ''}`}
        style={{ top }}
        data-key={key}
        data-z={zone}
        data-at={at}
        role={live ? 'button' : undefined}
        tabIndex={live ? 0 : undefined}
        onKeyDown={(e: KeyboardEvent) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), tap(zone, at, e.currentTarget))}
      >
        <CardFace card={c} />
      </div>
    );
  };
  const topOf = (zone: string) => {
    const z = cards(zone);
    return z.length ? cardEl(z[z.length - 1]!, zone, z.length - 1, '0') : null;
  };
  const stockLeft = g.stock.length;
  const nextLevel = LEVELS[(LEVELS.indexOf(level) + 1) % LEVELS.length]!;

  return (
    <div className={`sol sol-game${auto ? ' busy' : ''}`}>
      <header className="sol-head">
        <button type="button" className="sol-ib" aria-label="Back to the Solitaire menu" onClick={local?.home}>
          <Icon name="home" />
        </button>
        <h2>Solitaire</h2>
        <div className="sol-head-r">
          <span className="sol-moves" aria-live="polite">
            {moves} move{moves === 1 ? '' : 's'}
          </span>
          <button type="button" className="sol-ib" aria-label={sound ? 'Sound on' : 'Sound off'} aria-pressed={sound} onClick={toggleSound}>
            <Icon name={sound ? 'vol' : 'mute'} />
          </button>
        </div>
      </header>

      <div
        className="sol-board"
        ref={board}
        onPointerDown={onPointerDown}
        onClick={(e) => {
          if (justDragged.current) return;
          const p = placeOf(e.target as Element);
          if (p) tap(p.zone, p.at, p.el);
        }}
      >
        <div className="sol-row sol-top">
          <div
            className={`sol-pile${stockLeft ? '' : ' empty'}${lit?.pile === 'stock' ? ' hintp' : ''}`}
            data-z="stock"
            role="button"
            tabIndex={stockLeft ? -1 : 0}
            aria-label={stockLeft ? `Stock, ${stockLeft} cards: tap to turn over` : 'Stock empty: tap to turn the waste back over'}
            onKeyDown={(e) => !stockLeft && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), tap('stock', 0))}
          >
            {stockLeft ? topOf('stock') : '↺'}
          </div>
          <div className="sol-pile" data-z="waste" aria-label="Waste">
            {topOf('waste')}
          </div>
          <div />
          {Klondike.FOUNDATIONS.map((f, i) => (
            <div key={f} className={`sol-pile empty${lit?.pile === f ? ' hintp' : ''}`} data-z={f} data-drop aria-label={`Foundation ${i + 1}`}>
              {topOf(f) ?? 'A'}
            </div>
          ))}
        </div>
        <div className="sol-row">
          {Klondike.COLUMNS.map((t, i) => {
            let y = 0;
            let gap = 0;
            const els = cards(t).map((c, at) => {
              const el = cardEl(c, t, at, `calc(var(--sw) * ${y.toFixed(2)})`);
              gap = up(c) ? 0.5 : 0.2;
              y += gap;
              return el;
            });
            return (
              <div key={t} className={`sol-pile${lit?.pile === t ? ' hintp' : ''}`} data-z={t} data-drop aria-label={`Column ${i + 1}`} style={{ height: `calc(var(--sw) * ${(1.4 + y - gap).toFixed(2)})` }}>
                {els}
              </div>
            );
          })}
        </div>
      </div>

      {k.finish && !auto && (
        <button type="button" className="sol-finish" onClick={runFinish}>
          <Icon name="spark" />
          Auto-finish
        </button>
      )}
      {toast && (
        <div className="sol-toast" role="status">
          {toast}
        </div>
      )}

      <nav className="sol-nav" aria-label="Game">
        {local?.versus ? (
          <button type="button" onClick={() => confirm('Finish now? Your result is sent as it stands, and you can’t play this deal again.') && local.versus?.finish()}>
            <Icon name="spark" />
            Finish now
          </button>
        ) : (
          <>
        <button type="button" onClick={() => (moves === 0 || confirm('Start a new game? Your current game will be lost.')) && local?.newGame({ level })}>
          <Icon name="plus" />
          New
        </button>
        <button type="button" disabled={!undoCount} onClick={() => confirm('Restart this deal from the beginning?') && local?.restart()}>
          <Icon name="re" />
          Restart
        </button>
        <button
          type="button"
          aria-label={`Level: ${SOLITAIRE_LEVELS[level].name}. Tap for ${SOLITAIRE_LEVELS[nextLevel].name} (a new game).`}
          onClick={() => (moves === 0 || confirm('Switch level? This starts a new game.')) && local?.newGame({ level: nextLevel })}
        >
          <Icon name="lay" />
          {SOLITAIRE_LEVELS[level].name}
        </button>
          </>
        )}
        <button type="button" onClick={showHint}>
          <Icon name="bulb" />
          Hint
        </button>
        <button type="button" disabled={!undoCount} onClick={() => local?.undo(5)}>
          <Icon name="rew" />
          Undo 5
        </button>
        <button type="button" disabled={!undoCount} onClick={() => local?.undo(1)}>
          <Icon name="undo" />
          Undo
        </button>
      </nav>

      {k.won && !local?.versus && (
        <div className="sol-win" role="dialog" aria-label="You won">
          <div>
            <h2>You won!</h2>
            <p>Finished in {moves} moves.</p>
            <button type="button" className="sol-big" onClick={() => local?.newGame({ level })}>
              Play again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
