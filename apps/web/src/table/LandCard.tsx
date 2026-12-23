import { type CardId, LAND_COLOURS, type LandAct, type LandColour, landFace } from '@cardtable/schema';

/** The ten colours, with the ink that reads on each. */
export const LAND_INK: Record<LandColour, readonly [fill: string, ink: string]> = {
  clay: ['#8a5636', '#fff'],
  sky: ['#8fd3f0', '#10303f'],
  pink: ['#d44d8b', '#fff'],
  orange: ['#f08c2e', '#2b1600'],
  red: ['#cf352b', '#fff'],
  yellow: ['#f5cd2f', '#2b2300'],
  green: ['#237a4b', '#fff'],
  blue: ['#2746a6', '#fff'],
  tram: ['#46505a', '#fff'],
  works: ['#a6dcc0', '#123324'],
};
const MONEY: Record<number, string> = { 1: '#f3ead6', 2: '#f7dcc9', 3: '#dcebd3', 4: '#d5e6f3', 5: '#e6daf2', 10: '#fbe6a6', 15: '#f6c9c9' };

/** One simple line picture per action, drawn in a 40×40 box. */
const ICON: Record<LandAct, string> = {
  no: 'M12 21V11a3 3 0 0 1 6 0v8V8a3 3 0 0 1 6 0v11-8a3 3 0 0 1 6 0v14c0 7-5 11-10 11-6 0-8-3-13-11 2-3 5-2 5 0',
  takeover: 'M6 34V18l8-6 8 6v16M22 34V10h12v24M4 34h32M26 16h4M26 22h4M12 24h4',
  snatch: 'M20 4v16M13 14l7 7 7-7M6 26v8h28v-8',
  swap: 'M6 14h26l-7-7M34 26H8l7 7',
  payup: 'M20 6a14 14 0 1 0 .1 0M25 14c-2-3-10-3-10 2s10 3 10 8-8 5-10 2M20 11v18',
  treat: 'M8 18h24v16H8zM6 12h28v6H6zM20 12v22M20 12c-10 0-9-8-4-7 3 1 4 7 4 7s1-6 4-7c5-1 6 7-4 7',
  double: 'M5 12l9 16M14 12L5 28M20 16c0-6 12-6 12 1 0 5-12 7-12 12h13',
  floor: 'M6 34h28M10 34V20h20v14M7 20l13-10 13 10M17 34v-8h6v8',
  tower: 'M12 34V6h16v28M6 34h28M17 12h2M22 12h2M17 18h2M22 18h2M17 24h2M22 24h2',
  fresh: 'M8 10h16v22H8zM14 6h18v22M16 16v10M11 21h10',
  callin: 'M8 6h24v28l-4-3-4 3-4-3-4 3-4-3-4 3zM14 14h12M14 20h12',
  encore: 'M31 14a13 13 0 1 0 2 9M32 5v10H22',
  bankraid: 'M5 16L20 6l15 10zM9 16v13M16 16v13M24 16v13M31 16v13M5 33h30',
  streetraid: 'M8 34V6M8 8h22l-5 7 5 7H8',
  fullhand: 'M6 14l8-3 6 22-8 2zM16 9h9v24h-9zM27 11l8 3-7 21-5-2',
  eviction: 'M8 34V8h14v26M4 34h32M22 20h13M30 15l5 5-5 5',
  kiosk: 'M7 16h26l-3-8H10zM9 16v18h22V16M14 22h12v6H14zM7 16c0 5 6 5 6 0 0 5 7 5 7 0 0 5 7 5 7 0 0 5 6 5 6 0',
  sweep: 'M30 5L19 20M13 18l11 8-5 9-14-9zM12 25l-4 5M17 28l-4 5',
  audit: 'M17 7a10 10 0 1 0 .1 0M25 25l9 9M13 17h8',
  shakedown: 'M12 5h16v8l-3 4v7l3 4v7H12v-7l3-4v-7l-3-4zM4 14l4 3M4 26l4-3M36 14l-4 3M36 26l-4-3',
  bankswap: 'M4 12h13v9H4zM23 21h13v9H23zM22 10h9v7M27 14l4 4 4-4M18 32H9v-7M5 28l4-4 4 4',
  bigbill: 'M4 10h32v20H4zM20 14a6 6 0 1 0 .1 0M8 14v1M32 25v1',
};

/** `text` broken into lines of about `n` letters. */
function lines(text: string, n: number): string[] {
  return text.split(' ').reduce<string[]>((out, w) => {
    const last = out.at(-1);
    return last !== undefined && `${last} ${w}`.length <= n ? [...out.slice(0, -1), `${last} ${w}`] : [...out, w];
  }, []);
}
const Lines = ({ text, n, x = 50, y, gap, className }: { text: string; n: number; x?: number; y: number; gap: number; className: string }) => (
  <text textAnchor="middle" className={className}>
    {lines(text, n).map((l, i) => (
      <tspan key={i} x={x} y={y + i * gap}>
        {l}
      </tspan>
    ))}
  </text>
);

/** A shop awning: striped, with a scalloped edge. */
function Awning({ colours, y = 0 }: { colours: readonly LandColour[]; y?: number }) {
  const n = 10;
  return (
    <g>
      {Array.from({ length: n }, (_, i) => {
        const c = LAND_INK[colours[Math.floor((i * colours.length) / n)]!][0];
        return <path key={i} d={`M${i * 10} ${y}h10v24a5 5 0 0 1-10 0z`} fill={c} opacity={i % 2 ? 0.86 : 1} />;
      })}
    </g>
  );
}

/** A little row of houses in the set's colour. */
const Houses = ({ fill }: { fill: string }) => (
  <g>
    <path d="M14 82V62l11-9 11 9v20zM39 82V50h20v32zM62 82V64l12-10 12 10v18z" fill={fill} stroke="#00000055" strokeWidth="1" />
    <path d="M22 82V72h6v10zM43 55h4v5h-4zM51 55h4v5h-4zM43 65h4v5h-4zM51 65h4v5h-4zM70 82V72h7v10z" fill="#fffdf4" />
    <path d="M8 82.5h84" stroke="#3a3a3a" strokeWidth="1.6" />
  </g>
);

/** Rent for 1, 2, 3… streets, the full set last. */
function Ladder({ colour, y }: { colour: LandColour; y: number }) {
  const { rents } = LAND_COLOURS[colour];
  const w = 88 / rents.length;
  return (
    <g>
      {rents.map((r, i) => (
        <g key={i} transform={`translate(${6 + i * w} ${y})`}>
          <rect width={w - 2} height="21" rx="4" fill={i === rents.length - 1 ? LAND_INK[colour][0] : '#ece7da'} />
          <text x={(w - 2) / 2} y="8" textAnchor="middle" className="lc-tiny" fill={i === rents.length - 1 ? LAND_INK[colour][1] : '#444'}>
            {i + 1 === rents.length ? 'FULL' : `${i + 1}`}
          </text>
          <text x={(w - 2) / 2} y="18.5" textAnchor="middle" className="lc-rent" fill={i === rents.length - 1 ? LAND_INK[colour][1] : '#1d1d1d'}>
            {r}
          </text>
        </g>
      ))}
    </g>
  );
}

const Coin = ({ value }: { value: number }) => (
  <g>
    <circle cx="13" cy="13" r="11" fill="#ffc933" stroke="#7a5600" strokeWidth="1.6" />
    <text x="13" y="17.6" textAnchor="middle" className="lc-worth">
      {value}
    </text>
  </g>
);

/** A Land Grab card (our own design): what it is worth top left; streets under an awning, actions dark with one icon. */
export function LandCard({ id }: { id: CardId }) {
  const f = landFace(id);
  const label = `${f.name}, worth ${f.value}. ${f.text}`;
  const light = f.kind !== 'action';
  return (
    <svg viewBox="0 0 100 140" className="land-card" role="img" aria-label={label}>
      <clipPath id={`lc-${id}`}>
        <rect width="100" height="140" rx="8" />
      </clipPath>
      <g clipPath={`url(#lc-${id})`}>
        <rect width="100" height="140" fill={f.kind === 'money' ? (MONEY[f.value] ?? '#f3ead6') : f.kind === 'action' ? '#1f2a37' : '#fffdf4'} />
        {f.kind === 'street' && (
          <>
            <Awning colours={f.colours} />
            <text x="60" y="17" textAnchor="middle" className="lc-set" fill={LAND_INK[f.colours[0]][1]}>
              {LAND_COLOURS[f.colours[0]].set}
            </text>
            <Houses fill={LAND_INK[f.colours[0]][0]} />
            <Lines text={f.name} n={15} y={lines(f.name, 15).length > 1 ? 93 : 98} gap={11} className="lc-name" />
            <Ladder colour={f.colours[0]} y={113} />
          </>
        )}
        {f.kind === 'wild' && (
          <>
            <Awning colours={f.colours} />
            <text x="50" y="46" textAnchor="middle" className="lc-kind">
              WILD
            </text>
            {f.colours.length === 2 ? (
              f.colours.map((c, i) => (
                <g key={c}>
                  <text x="50" y={61 + i * 41} textAnchor="middle" className="lc-small">
                    {LAND_COLOURS[c].set}
                  </text>
                  <Ladder colour={c} y={65 + i * 41} />
                </g>
              ))
            ) : (
              <Lines text="Any colour. Can’t be used to pay." n={14} y={72} gap={14} className="lc-name" />
            )}
          </>
        )}
        {f.kind === 'money' && (
          <>
            <circle cx="50" cy="74" r="33" fill="#ffc933" stroke="#7a5600" strokeWidth="2.5" />
            <circle cx="50" cy="74" r="27" fill="none" stroke="#7a5600" strokeWidth="1.2" strokeDasharray="3 3" />
            <text x="50" y="87" textAnchor="middle" className="lc-money">
              {f.value}
            </text>
            <text x="50" y="128" textAnchor="middle" className="lc-small">
              MONEY
            </text>
          </>
        )}
        {f.kind === 'rent' && (
          <>
            <g transform="translate(50 62)">
              {f.colours.map((c, i) => {
                const [a, b] = [i, i + 1].map((k) => (k / f.colours.length) * 2 * Math.PI - Math.PI / 2) as [number, number];
                return <path key={c} d={`M0 0L${32 * Math.cos(a)} ${32 * Math.sin(a)}A32 32 0 ${b - a > Math.PI ? 1 : 0} 1 ${32 * Math.cos(b)} ${32 * Math.sin(b)}Z`} fill={LAND_INK[c][0]} />;
              })}
              <circle r="19" fill="#fffdf4" />
              <text y="4.5" textAnchor="middle" className="lc-kind">
                {f.mult === 2 ? '×2' : 'RENT'}
              </text>
            </g>
            <Lines text={f.name} n={16} y={107} gap={10} className="lc-name" />
            <Lines text={f.colours.length > 2 ? `Any colour. ${f.one ? 'One player pays' : 'Everyone pays'}` : `${f.colours.map((c) => LAND_COLOURS[c].set).join(' or ')}`} n={20} y={120} gap={10} className="lc-small" />
          </>
        )}
        {f.kind === 'action' && (
          <>
            <path d={ICON[f.act]} transform="translate(26 22) scale(1.2)" fill="none" stroke="#ffc933" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <Lines text={f.name} n={14} y={86} gap={12} className="lc-act" />
            <Lines text={f.text} n={21} y={101} gap={9.5} className="lc-text" />
          </>
        )}
        <Coin value={f.value} />
        <rect x="1" y="1" width="98" height="138" rx="7.5" fill="none" stroke={light ? '#00000040' : '#ffc93388'} strokeWidth="1.6" />
      </g>
    </svg>
  );
}
