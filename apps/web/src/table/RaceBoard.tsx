'use client';
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import type { SeatId } from '@cardtable/schema';
import { useDismiss } from '../dismiss';
import { backdrop } from './backdrop';

/** A race game's board (Goose, …): a printed picture, pieces that hop square by square, and squares that open when tapped. */

/** The picture upright and turned on its side for wide screens (`turn` = degrees). Sizes and spots are in its own pixels. */
export type RaceArt = { src: string; wide: string; w: number; h: number; turn: 90 | -90; /** The numbers are at the foot of the squares, not the top. */ foot?: boolean };
/** A square: the middle of its number, the middle of its far edge, and how wide it is. */
export type Spot = readonly [nx: number, ny: number, ex: number, ey: number, wide?: number];
export type SquareInfo = { title: string; text: string };
type Move = { seat: SeatId; from: number; legs: readonly { to: number }[] };
/** Where the moving piece is: `leg` of `move`, or still waiting on the dice (`rolling`). `places` = every piece in this throw. */
export type Walk = { seat: SeatId; at: number; move: number; leg: number; ms: number; rolling: boolean; places: Record<SeatId, number> };

const WIDE = 60;
const ROLL_MS = 800;
/** A stop is held long enough to read what happened there. */
const STOP_MS = 700;

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Every stop on the way, with how long each is held. */
export function walkSteps(moves: readonly Move[], still = false): Walk[] {
  const places = Object.fromEntries(moves.map((m) => [m.seat, m.from]));
  const out: Walk[] = [];
  const add = (move: number, leg: number, at: number, ms: number, rolling = false) => {
    const { seat } = moves[move]!;
    places[seat] = at;
    out.push({ seat, at, move, leg, ms, rolling, places: { ...places } });
  };
  if (moves[0]) add(0, 0, moves[0].from, ROLL_MS, true);
  moves.forEach((m, i) => {
    let at = m.from;
    m.legs.forEach(({ to }, leg) => {
      const hop = Math.max(60, Math.min(240, 2600 / Math.max(1, Math.abs(to - at))));
      const step = Math.sign(to - at);
      while (!still && at !== to) add(i, leg, (at += step), hop);
      at = to;
      add(i, leg, to, STOP_MS);
    });
  });
  return out;
}

/** Plays the latest throw once, when it is new: not on arrival, a reload or an undo. null = nothing is moving. */
export function useWalk(last: { n: number; moves: readonly Move[] } | null | undefined): Walk | null {
  const [walk, setWalk] = useState<Walk | null>(null);
  const n = last?.n ?? 0;
  const seen = useRef(n);
  useLayoutEffect(() => {
    const fresh = n > seen.current;
    seen.current = n;
    if (!fresh || !last) return setWalk(null);
    const steps = walkSteps(last.moves, calm());
    let timer: ReturnType<typeof setTimeout>;
    const go = (i: number) => {
      const step = steps[i] ?? null;
      setWalk(step);
      if (step) timer = setTimeout(() => go(i + 1), step.ms);
    };
    go(0);
    return () => clearTimeout(timer);
  }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  return walk;
}

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

export const Dice = ({ values, rolling }: { values: readonly number[]; rolling?: boolean }) => (
  <span className={`rb-dice${rolling ? ' roll' : ''}`} role="img" aria-label={rolling ? 'Rolling' : `Dice: ${values.join(' and ')}`}>
    {values.map((v, i) => (
      <span key={i} className="rb-die">
        {Array.from({ length: 9 }, (_, p) => (
          // While they tumble they show another face, so the number is a surprise.
          <i key={p} className={PIPS[rolling ? (v % 6) + 1 : v]!.includes(p) ? 'p' : ''} />
        ))}
      </span>
    ))}
  </span>
);

const middle = ([nx, ny, ex, ey]: Spot) => ({ x: (nx + ex) / 2, y: (ny + ey) / 2 });
/** A square's own box (a little past its number, to its far edge), and how far it leans: 0 = its number on top. */
function box(spot: Spot) {
  const [nx, ny, ex, ey, w = WIDE] = spot;
  const len = Math.hypot(ex - nx, ey - ny);
  const h = len + 26;
  const back = 13 / len;
  return { x: (nx + ex) / 2 - (ex - nx) * back, y: (ny + ey) / 2 - (ey - ny) * back, sw: w, sh: h, a: (Math.atan2(ey - ny, ex - nx) * 180) / Math.PI - 90 };
}
const vars = (v: Record<string, number>) => Object.fromEntries(Object.entries(v).map(([k, n]) => [`--${k}`, String(Math.round(n * 10) / 10)])) as CSSProperties;

export function RaceBoard({ art, spots, info, tokens, walk }: { art: RaceArt; spots: Record<number, Spot>; info: Record<number, SquareInfo>; tokens: readonly { seat: SeatId; name: string; at: number; node: ReactNode }[]; walk: Walk | null }) {
  const [open, setOpen] = useState<{ n: number; x: number; y: number } | null>(null);
  // On a small phone the board is taller than the screen: follow the moving piece.
  const mover = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => void mover.current?.scrollIntoView?.({ block: 'nearest' }), [walk?.at, walk?.rolling]);
  const placed = tokens.map((t) => ({ ...t, at: walk?.places[t.seat] ?? t.at }));
  const where = (n: number) => (n ? `on ${n}` : 'not on the board yet');
  return (
    <div className="rb-room">
      <div className="rb" role="group" aria-label="Board" style={vars({ w: art.w, h: art.h, turn: art.turn, side: Math.sign(art.turn) })}>
        <picture>
          <source media="(orientation: landscape)" srcSet={art.wide} />
          <img src={art.src} alt="" draggable={false} />
        </picture>
        {Object.entries(info).map(([k, { title }]) => {
          const n = Number(k);
          return (
            <button
              key={n}
              type="button"
              className={`rb-square${walk?.at === n && !walk.rolling ? ' on' : ''}${spots[n]![4] ? ' big' : ''}`}
              style={vars(box(spots[n]!))}
              aria-label={`${n}, ${title}: what it does`}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setOpen({ n, x: r.x + r.width / 2 - innerWidth / 2, y: r.y + r.height / 2 - innerHeight / 2 });
              }}
            >
              <i aria-hidden="true">i</i>
            </button>
          );
        })}
        {placed.map((t) => {
          const here = placed.filter((o) => o.at === t.at);
          const i = here.indexOf(t) - (here.length - 1) / 2;
          const moving = walk?.seat === t.seat && !walk.rolling;
          const { x, y } = middle(spots[t.at]!);
          // Waiting to start: one below the other, so every colour shows.
          const off = t.at ? 0 : (placed.indexOf(t) - (placed.length - 1) / 2) * 46;
          return (
            <span key={t.seat} ref={walk?.seat === t.seat ? mover : undefined} className={`rb-piece${moving ? ' moving' : ''}`} role="img" aria-label={`${t.name}, ${where(t.at)}`} style={{ ...vars({ x, y: y + off, i: moving || !t.at ? 0 : i, ms: moving ? walk.ms : 200 }), zIndex: moving ? 9 : 2 }}>
              <span className={moving ? `hop${t.at % 2}` : ''}>{t.node}</span>
            </span>
          );
        })}
      </div>
      {open && <Square n={open.n} from={open} art={art} spot={spots[open.n]!} info={info[open.n]!} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** One square, lifted off the board: its picture the right way up and what it does. */
function Square({ n, from, art, spot, info, onClose }: { n: number; from: { x: number; y: number }; art: RaceArt; spot: Spot; info: SquareInfo; onClose: () => void }) {
  useDismiss(onClose);
  const b = box(spot);
  const s = Math.min(260 / b.sw, 280 / b.sh);
  return (
    <div className="sheet-backdrop rb-backdrop" {...backdrop(onClose)}>
      <div className="rb-card" role="dialog" aria-modal="true" aria-labelledby="rb-title" style={{ ['--fx' as string]: `${from.x}px`, ['--fy' as string]: `${from.y}px` }}>
        <div className="rb-big" style={{ width: b.sw * s, height: b.sh * s }}>
          <img src={art.src} alt="" draggable={false} style={{ width: art.w, height: art.h, transform: `translate(${(b.sw * s) / 2}px, ${(b.sh * s) / 2}px) rotate(${(art.foot ? 180 : 0) - b.a}deg) scale(${s}) translate(${-b.x}px, ${-b.y}px)` }} />
        </div>
        <h2 id="rb-title">
          {n} · {info.title}
        </h2>
        <p>{info.text}</p>
        <button type="button" className="btn primary-btn" autoFocus onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}
