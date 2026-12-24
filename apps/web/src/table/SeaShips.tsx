import { BATTLE_SHIPS } from '@cardtable/rules';
import type { CSSProperties, ReactNode } from 'react';

/** Sea Battle's ships, seen from above and drawn bow first, 100 units to a square. Our own designs. */

const DECK = '#8fa0ad';
const DARK = '#4a5a67';
const LIGHT = '#dfe7ec';

/** A gun turret: `x` along the ship, barrels pointing at the bow (or the stern). */
const Gun = ({ x, back, r = 13 }: { x: number; back?: boolean; r?: number }) => (
  <g transform={`translate(${x} 50)${back ? ' scale(-1 1)' : ''}`}>
    <path d={`M0 -5H${-r * 2.2}M0 5H${-r * 2.2}`} stroke={DARK} strokeWidth="5" strokeLinecap="round" />
    <circle r={r} fill={LIGHT} stroke={DARK} strokeWidth="4" />
  </g>
);
const Plane = ({ x, y }: { x: number; y: number }) => <path transform={`translate(${x} ${y})`} d="M-15 0L12 -3L12 3ZM-4 0L6 -13H11L6 0L11 13H6ZM10 0L15 -6H18V6H15Z" fill="#f4f7f9" stroke="#33424e" strokeWidth="1.5" />;

/** A warship's hull `w` long: sharp bow on the left, squared stern. */
const hull = (w: number, m = 16) => `M6 50C28 ${m + 8} 60 ${m} 96 ${m}H${w - 22}Q${w - 8} ${m} ${w - 8} ${m + 14}V${86 - m}Q${w - 8} ${100 - m} ${w - 22} ${100 - m}H96C60 ${100 - m} 28 ${92 - m} 6 50Z`;

const DRAW: readonly ReactNode[] = [
  // Carrier: a wide flight deck, an angled runway, planes and an island
  <>
    <path d="M12 34L70 12H478Q492 12 492 26V74Q492 88 478 88H70L12 66Z" fill="#5d6c78" stroke="#2f3d48" strokeWidth="5" />
    <path d="M40 40L440 26V52L40 62Z" fill="#46545f" />
    <path d="M56 50L432 39" stroke="#fff" strokeWidth="4" strokeDasharray="22 14" />
    <path d="M250 88V70H350V88Z" fill={LIGHT} stroke="#2f3d48" strokeWidth="4" />
    <circle cx="275" cy="79" r="5" fill={DARK} />
    <path d="M300 79H336" stroke={DARK} strokeWidth="6" strokeLinecap="round" />
    <Plane x={110} y={74} />
    <Plane x={160} y={75} />
    <Plane x={210} y={75} />
    <Plane x={400} y={72} />
    <Plane x={450} y={72} />
  </>,
  // Cruiser: guns fore and aft, two funnels
  <>
    <path d={hull(400)} fill={DECK} stroke="#33424e" strokeWidth="5" />
    <path d="M150 30H262Q272 50 262 70H150Q138 50 150 30Z" fill={LIGHT} stroke={DARK} strokeWidth="4" />
    <path d="M160 36V64" stroke="#3b6f9c" strokeWidth="7" strokeLinecap="round" />
    <circle cx="200" cy="50" r="11" fill={DARK} />
    <circle cx="236" cy="50" r="11" fill={DARK} />
    <Gun x={92} />
    <Gun x={126} r={11} />
    <Gun x={312} back />
  </>,
  // Frigate: one gun, a bridge and a helicopter pad
  <>
    <path d={hull(300, 19)} fill="#9fb0a6" stroke="#38483f" strokeWidth="5" />
    <path d="M118 32H176V68H118Q106 50 118 32Z" fill={LIGHT} stroke={DARK} strokeWidth="4" />
    <path d="M126 38V62" stroke="#3b6f9c" strokeWidth="7" strokeLinecap="round" />
    <circle cx="160" cy="50" r="8" fill={DARK} />
    <Gun x={84} r={11} />
    <circle cx="238" cy="50" r="23" fill="#6d7f75" stroke="#fff" strokeWidth="4" />
    <path d="M230 40V60M246 40V60M230 50H246" stroke="#fff" strokeWidth="4.5" />
  </>,
  // Submarine: a slim dark hull, a tower and fins
  <>
    <path d="M250 50L284 26H292V74H284Z" fill="#26333d" />
    <path d="M10 50C10 34 34 28 70 28H210C246 28 268 42 278 50C268 58 246 72 210 72H70C34 72 10 66 10 50Z" fill="#3c4d5a" stroke="#1b262e" strokeWidth="5" />
    <path d="M38 40Q60 35 100 35H200" stroke="#7f94a3" strokeWidth="4" strokeLinecap="round" fill="none" />
    <path d="M132 12H146V88H132Z" fill="#26333d" />
    <rect x="112" y="37" width="58" height="26" rx="13" fill="#5f7483" stroke="#1b262e" strokeWidth="4" />
    <circle cx="130" cy="50" r="5" fill="#ffd54f" />
  </>,
  // Patrol boat: small, quick, with a wake of white trim
  <>
    <path d={hull(200, 22)} fill="#c86b3c" stroke="#5c2c14" strokeWidth="5" />
    <path d="M40 50C52 38 72 33 98 33H172V67H98C72 67 52 62 40 50Z" fill="#f3e6d3" />
    <path d="M96 36H140V64H96Q86 50 96 36Z" fill="#fff" stroke="#5c2c14" strokeWidth="4" />
    <path d="M102 41V59" stroke="#3b6f9c" strokeWidth="7" strokeLinecap="round" />
    <Gun x={72} r={8} />
    <circle cx="160" cy="50" r="7" fill="#5c2c14" />
  </>,
];

export function Ship({ ship, down, className = '', style }: { ship: number; down?: boolean; className?: string; style?: CSSProperties }) {
  const w = BATTLE_SHIPS[ship]!.length * 100;
  return (
    <svg className={`sb-hull${className}`} style={style} viewBox={down ? `0 0 100 ${w}` : `0 0 ${w} 100`} aria-hidden="true">
      <g transform={down ? 'translate(100 0) rotate(90)' : undefined}>{DRAW[ship]}</g>
    </svg>
  );
}

/** Nose up; the stylesheet turns it to face where it flies. */
export const Missile = () => (
  <svg viewBox="0 0 40 100">
    <path d="M13 72Q20 104 27 72Z" fill="#ffb300" />
    <path d="M16 72Q20 92 24 72Z" fill="#fff3c4" />
    <path d="M12 52L3 72H12ZM28 52L37 72H28Z" fill="#c62828" />
    <path d="M20 2C28 14 29 26 29 40V72H11V40C11 26 12 14 20 2Z" fill="#eceff1" stroke="#455a64" strokeWidth="2.5" />
    <path d="M20 2C25 9 27 16 28 23H12C13 16 15 9 20 2Z" fill="#e53935" />
    <circle cx="20" cy="38" r="4.5" fill="#455a64" />
  </svg>
);
