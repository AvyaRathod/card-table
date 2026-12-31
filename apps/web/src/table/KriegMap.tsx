import { KRIEG_CELLS, KRIEG_COLS, KRIEG_ROWS, kriegGround } from '@cardtable/rules';
import type { KriegKind } from '@cardtable/schema';

/** Kriegsspiel's map and troop blocks: our own drawing, in the manner of a Prussian survey sheet of the 1820s. 100 units to a square. */

const CELLS = Array.from({ length: KRIEG_CELLS }, (_, c) => c);
export const colOf = (c: number) => c % KRIEG_COLS;
export const rowOf = (c: number) => Math.floor(c / KRIEG_COLS);
const mid = (c: number) => [colOf(c) * 100 + 50, rowOf(c) * 100 + 50] as const;
const of = (g: string) => CELLS.filter((c) => kriegGround(c) === g);

const RIVER = 'M-10 640C60 655 100 650 150 650S240 670 250 600S290 548 350 550S440 560 450 500S480 448 550 450S650 455 710 460';
const ROADS = 'M150 -5C156 200 144 420 150 650S156 900 150 1105M550 -5C544 200 556 400 550 450S544 900 550 1105M150 250C260 244 420 258 550 250M150 850C280 842 440 856 550 850';
/** Little strokes running down from a hilltop. */
const hachures = (cx: number, cy: number) =>
  [0, 1, 2].flatMap((ring) =>
    Array.from({ length: 30 + ring * 10 }, (_, i) => {
      const a = (i / (30 + ring * 10)) * 2 * Math.PI + ring;
      const [r, len] = [0.42 + ring * 0.24, 0.17 + ((i * 7) % 5) * 0.012];
      const p = (k: number) => `${(cx + Math.cos(a) * 98 * k).toFixed(1)} ${(cy + Math.sin(a) * 48 * k).toFixed(1)}`;
      return `M${p(r)}L${p(r + len)}`;
    }),
  ).join('');
const TREES = [[18, 24], [46, 17], [76, 26], [30, 48], [60, 45], [84, 56], [16, 72], [46, 76], [74, 82]] as const;
const HOUSES = [[14, 14, 20, 12], [64, 12, 14, 20], [12, 60, 14, 22], [66, 64, 22, 13], [66, 40, 12, 12], [20, 38, 14, 11]] as const;

export function KriegMap() {
  return (
    <svg className="kg-map" viewBox={`0 0 ${KRIEG_COLS * 100} ${KRIEG_ROWS * 100}`} aria-hidden="true">
      <rect width="700" height="1100" fill="#efe6cd" />
      {of('wood').map((c) => <rect key={c} x={colOf(c) * 100 + 3} y={rowOf(c) * 100 + 3} width="94" height="94" rx="26" fill="#cbd3a4" />)}
      {of('village').map((c) => <rect key={c} x={colOf(c) * 100 + 5} y={rowOf(c) * 100 + 5} width="90" height="90" rx="14" fill="#e6c9b0" />)}
      <ellipse cx="400" cy="750" rx="100" ry="50" fill="#ddcba0" />
      <ellipse cx="300" cy="350" rx="100" ry="50" fill="#ddcba0" />
      <path d={hachures(400, 750) + hachures(300, 350)} stroke="#6e5a37" strokeWidth="2" fill="none" />
      <path d={RIVER} fill="none" stroke="#4f7f9c" strokeWidth="50" />
      <path d={RIVER} fill="none" stroke="#a9cbd9" strokeWidth="43" />
      <path d={RIVER} fill="none" stroke="#5f8fab" strokeWidth="1.6" strokeDasharray="30 9 14 12" transform="translate(0 -8)" />
      <path d={RIVER} fill="none" stroke="#5f8fab" strokeWidth="1.6" strokeDasharray="18 12 34 9" transform="translate(0 8)" />
      <path d={ROADS} fill="none" stroke="#3d3323" strokeWidth="17" />
      <path d={ROADS} fill="none" stroke="#f8f1dd" strokeWidth="12" />
      {of('bridge').map((c) => {
        const [x, y] = mid(c);
        return <path key={c} d={`M${x - 13} ${y - 36}V${y + 36}M${x + 13} ${y - 36}V${y + 36}M${x - 21} ${y - 40}L${x - 13} ${y - 32}M${x + 21} ${y - 40}L${x + 13} ${y - 32}M${x - 21} ${y + 40}L${x - 13} ${y + 32}M${x + 21} ${y + 40}L${x + 13} ${y + 32}`} stroke="#2b2418" strokeWidth="5" />;
      })}
      <path d="M335 518V584M350 516V586M365 518V584" stroke="#f8f1dd" strokeWidth="5" strokeDasharray="7 6" />
      {of('wood').map((c) => (
        <g key={c} transform={`translate(${colOf(c) * 100} ${rowOf(c) * 100})`} stroke="#3f5228" strokeWidth="2">
          {TREES.map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r={9 + (i % 3)} fill="#8fa35f" />
              <path d={`M${x + 3} ${y - 6}a8 8 0 0 1 1 13M${x} ${y + 10}v6`} fill="none" />
            </g>
          ))}
        </g>
      ))}
      {of('village').map((c) => (
        <g key={c} transform={`translate(${colOf(c) * 100} ${rowOf(c) * 100})`} fill="#33291c">
          {HOUSES.map(([x, y, w, h], i) => <rect key={i} x={x} y={y} width={w} height={h} />)}
        </g>
      ))}
      <path d={[...Array(8).keys()].map((i) => `M${i * 100} 0V1100`).join('') + [...Array(12).keys()].map((i) => `M0 ${i * 100}H700`).join('')} stroke="#3d3323" strokeOpacity="0.3" strokeWidth="2" />
      <g fontFamily="Georgia, 'Times New Roman', serif" fontSize="22" fontStyle="italic" textAnchor="middle" fill="#2b2418" stroke="#efe6cd" strokeWidth="6" paintOrder="stroke" strokeLinejoin="round">
        <text x="150" y="597">Erlenau</text>
        <text x="550" y="597">Lindhof</text>
        <text x="350" y="897">Haselhof</text>
        <text x="350" y="297">Rabenhof</text>
        <text x="400" y="796">Fox Hill</text>
        <text x="300" y="396">Crow Hill</text>
        <text x="350" y="512">the ford</text>
        <text x="52" y="692">Weidach</text>
      </g>
      <g fontFamily="Georgia, serif" fontSize="19" fontWeight="700" fill="#5a4828" stroke="#efe6cd" strokeWidth="5" paintOrder="stroke">
        {[...'ABCDEFG'].map((l, i) => <text key={l} x={i * 100 + 80} y="20">{l}</text>)}
        {Array.from({ length: KRIEG_ROWS }, (_, i) => <text key={i} x="5" y={i * 100 + 20}>{i + 1}</text>)}
      </g>
    </svg>
  );
}

const INKS = { blue: ['#1d4384', '#b3262b'], red: ['#b3262b', '#1d4384'] } as const;

/** A troop block, marked by arm as in 1824: a line and a wedge for infantry, a split square for cavalry, shot above the line for guns. No kind = someone, but who? */
export function KriegBlock({ side, kind, strength }: { side: 'blue' | 'red'; kind: KriegKind | null; strength?: number }) {
  const [ink, line] = INKS[side];
  return (
    <svg className="kg-block" viewBox="0 0 64 44" aria-hidden="true">
      <rect x="2" y="2" width="60" height="40" rx="3" fill="#fffdf5" />
      {kind === 'infantry' && <path d="M3 41L61 24V41Z" fill={ink} />}
      {kind === 'infantry' && <path d="M3 21H61" stroke={line} strokeWidth="5" />}
      {kind === 'cavalry' && <path d="M61 3V41H3Z" fill={ink} />}
      {kind === 'cavalry' && <path d="M3 37L56 3" stroke={line} strokeWidth="4" />}
      {kind === 'guns' && <path d="M3 41L61 27V41Z" fill={ink} />}
      {kind === 'guns' && <path d="M3 24H61" stroke={line} strokeWidth="4" />}
      {kind === 'guns' && <path d="M35 13a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0M48 13a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0" fill={ink} />}
      {kind === 'general' && <path d="M32 6l4.6 10 11 1.2-8.2 7.4 2.3 10.8L32 30l-9.7 5.4 2.3-10.8-8.2-7.4 11-1.2z" fill={ink} />}
      {kind === null && <text x="32" y="34" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="34" fill={ink}>?</text>}
      {strength !== undefined && kind !== 'general' && Array.from({ length: strength }, (_, i) => <circle key={i} cx={9 + i * 9} cy={kind === 'cavalry' ? 10 : 11} r="3.4" fill="#1c1a17" />)}
      <rect x="2" y="2" width="60" height="40" rx="3" fill="none" stroke={ink} strokeWidth="4" />
    </svg>
  );
}
