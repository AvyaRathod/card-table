import { type CardId, LAND_COLOURS, LAND_COLOUR_IDS, type LandAct, type LandColour, landFace } from '@cardtable/schema';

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
/** A note's paper and ink, by value. */
const MONEY: Record<number, readonly [paper: string, ink: string]> = {
  1: ['#f4ead0', '#7a5a1e'], 2: ['#fbdcc6', '#a4451a'], 3: ['#d9efcf', '#2c6e2f'], 4: ['#cfe5f8', '#1d5590'], 5: ['#e5d6f5', '#64359c'], 10: ['#ffe28a', '#8a5a00'], 15: ['#fbc4c4', '#a01f2f'],
};
/** An action card's colour says what it does: takes, stops, collects, builds, draws. */
const TAKES = '#b3283a', STOPS = '#0f7173', COLLECTS = '#2f7d3b', BUILDS = '#2f56a8', DRAWS = '#6b3fa0';
const FAMILY: Record<LandAct, string> = {
  no: STOPS,
  takeover: TAKES, snatch: TAKES, swap: TAKES, bankraid: TAKES, streetraid: TAKES, eviction: TAKES, sweep: TAKES, audit: TAKES, shakedown: TAKES, bankswap: TAKES,
  payup: COLLECTS, treat: COLLECTS, bigbill: COLLECTS, callin: COLLECTS, double: COLLECTS,
  floor: BUILDS, tower: BUILDS, kiosk: BUILDS,
  fresh: DRAWS, fullhand: DRAWS, encore: DRAWS,
};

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

const INK = '#1c1c1c';
const PAPER = '#fffdf6';

/** What each set looks like: one flat picture on the ground line y=82, in the set's colour. */
function Scene({ c }: { c: LandColour }) {
  const f = LAND_INK[c][0];
  const dark = '#00000038';
  const pane = '#fff7d6';
  switch (c) {
    case 'clay':
      return (
        <>
          <path d="M12 82V58l14-13 14 13v24zM42 82V52l13-12 13 12v30z" fill={f} />
          <path d="M9 60l17-16 17 16M39 54l16-15 16 15" fill="none" stroke="#5a3118" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M22 82V69h8v13zM51 82V68h8v14zM51 56h8v7h-8z" fill={pane} />
          <path d="M82 82V50" stroke={INK} strokeWidth="2.4" />
          <circle cx="82" cy="47" r="10" fill="#ffd54f" opacity=".45" />
          <path d="M78 42h8l-1.5 10h-5z" fill="#ffc933" stroke={INK} strokeWidth="1.4" />
        </>
      );
    case 'sky':
      return (
        <>
          <path d="M14 78l4-34h12l4 34z" fill="#fff" stroke={dark} />
          <path d="M16.8 54h14.400l1 8H15.800zM15 70h18l1 8H14z" fill="#d6453d" />
          <path d="M17 44v-7h14v7zM15 37l9-7 9 7z" fill="#24485c" />
          <path d="M31 38l30-6v14z" fill="#ffe27a" opacity=".75" />
          <path d="M52 70h34l-6 9H58z" fill="#24485c" />
          <path d="M68 68V42l16 24zM65 68V48L54 66z" fill="#fff" stroke={dark} />
          <path d="M0 76q6-5 12.5 0t12.5 0 12.5 0 12.5 0 12.5 0 12.5 0 12.5 0 12.5 0V88H0z" fill="#3f9fcb" />
        </>
      );
    case 'pink':
      return (
        <>
          {([[24, 56, 1], [52, 48, 1.25], [79, 58, 0.95]] as const).map(([x, y, k]) => (
            <g key={x}>
              <path d={`M${x} ${y}V84M${x} 74q-9-2-11-9 10 0 11 9M${x} 78q9-2 11-9-10 0-11 9`} fill="#3f8f4f" stroke="#3f8f4f" strokeWidth="2.2" />
              <g transform={`translate(${x} ${y}) scale(${k})`}>
                {[0, 72, 144, 216, 288].map((r) => (
                  <ellipse key={r} cy="-7.5" rx="5.4" ry="7" transform={`rotate(${r})`} fill={f} stroke="#a52a63" strokeWidth=".8" />
                ))}
                <circle r="4.2" fill="#ffd54f" />
              </g>
            </g>
          ))}
          <path d="M0 82h100v6H0z" fill="#58a765" />
        </>
      );
    case 'orange':
      return (
        <>
          <path d="M20 50v32M80 50v32" stroke="#6b3d14" strokeWidth="3" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path key={i} d={`M${14 + i * 12} 36h12v15a6 6 0 0 1-12 0z`} fill={i % 2 ? '#fff' : f} stroke={dark} strokeWidth=".6" />
          ))}
          {[28, 38, 48, 58, 68, 74].map((x, i) => (
            <circle key={x} cx={x} cy="66" r="5" fill={['#e2502b', '#f5b52f', '#7fb23c'][i % 3]} />
          ))}
          <path d="M16 67h68v15H16z" fill="#a8662a" />
          <path d="M16 74h68" stroke="#6b3d14" strokeWidth="1.4" />
        </>
      );
    case 'red':
      return (
        <>
          <path d="M12 34h76v48H12z" fill="#4a1420" />
          <path d="M50 34L30 82h40z" fill="#ffe9a8" opacity=".55" />
          <path d="M50 51l3.7 8 8.8 1-6.5 6 1.7 8.700L50 70.400l-7.7 4.300L44 66l-6.5-6 8.8-1z" fill="#ffc933" />
          <path d="M12 34h24q-2 26-15 34v14h-9zM88 34H64q2 26 15 34v14h9z" fill={f} />
          <path d="M20 36q0 24-5 34M28 36q-1 20-9 30M80 36q0 24 5 34M72 36q1 20 9 30" fill="none" stroke={dark} strokeWidth="1.6" />
          <path d="M8 31h84v7H8z" fill="#ffc933" />
        </>
      );
    case 'yellow':
      return (
        <>
          <g stroke="#e8a400" strokeWidth="3" strokeLinecap="round">
            {[-80, -55, -30, 0, 30, 55, 80].map((r) => (
              <path key={r} d="M50 40v-6" transform={`rotate(${r} 50 64)`} />
            ))}
          </g>
          <circle cx="50" cy="64" r="18" fill={f} stroke="#e8a400" strokeWidth="1.5" />
          <path d="M0 74q22-16 48 2t52-6v18H0z" fill="#8fbf4a" />
          <path d="M0 82q30-10 60 0t40-2v8H0z" fill="#5f9a35" />
        </>
      );
    case 'green':
      return (
        <>
          <path d="M23 82V62M53 82V56M80 82V66" stroke="#6b4423" strokeWidth="4.5" />
          <path d="M23 38l14 30H9zM80 46l12 25H68z" fill={f} />
          <circle cx="53" cy="50" r="16" fill="#3c9a5f" />
          <circle cx="47" cy="45" r="5" fill="#fff" opacity=".2" />
          <path d="M0 82q50-6 100 0v6H0z" fill="#7cc08f" />
        </>
      );
    case 'blue':
      return (
        <>
          <path d="M10 82V56h16v26zM72 82V52h18v30z" fill="#6f87d6" />
          <path d="M28 82V44h18v38z" fill={f} />
          <path d="M49 82V40l10-9 10 9v42z" fill="#14286b" />
          <path d="M59 31v-4" stroke="#14286b" strokeWidth="2" />
          <path d="M32 50h4v4h-4zM39 50h4v4h-4zM32 58h4v4h-4zM39 58h4v4h-4zM32 66h4v4h-4zM39 66h4v4h-4zM53 45h4v4h-4zM61 45h4v4h-4zM53 54h4v4h-4zM61 54h4v4h-4zM53 63h4v4h-4zM61 63h4v4h-4zM14 62h3v4h-3zM20 62h3v4h-3zM77 58h3v4h-3zM83 58h3v4h-3z" fill="#ffe27a" />
        </>
      );
    case 'tram':
      return (
        <>
          <path d="M0 35h100" stroke={INK} strokeWidth="1.2" />
          <path d="M42 46l8-11 8 11" fill="none" stroke={INK} strokeWidth="1.8" />
          <rect x="14" y="45" width="72" height="31" rx="7" fill="#d6453d" />
          <path d="M14 62h72v7H14z" fill="#fff3d6" />
          <path d="M20 50h12v10H20zM36 50h12v10H36zM52 50h12v10H52zM68 50h12v10H68z" fill="#cfe9f5" />
          <circle cx="30" cy="78" r="5" fill={f} />
          <circle cx="70" cy="78" r="5" fill={f} />
          <path d="M0 83.500h100" stroke={f} strokeWidth="2.5" />
        </>
      );
    case 'works':
      return (
        <>
          {([[30, 48, 1], [68, 54, 0.8]] as const).map(([x, y, k]) => (
            <g key={x}>
              <path d={`M${x} ${y}V84`} stroke="#5f6f69" strokeWidth={3 * k} />
              <g transform={`translate(${x} ${y}) scale(${k})`} fill="#fff" stroke="#5f6f69" strokeWidth="1">
                {[10, 130, 250].map((r) => (
                  <path key={r} d="M0 0q5-9 0-21-4 11 0 21" transform={`rotate(${r})`} />
                ))}
                <circle r="2.8" />
              </g>
            </g>
          ))}
          <path d="M0 78q8-5 16.7 0t16.7 0 16.7 0 16.7 0 16.7 0 16.7 0V88H0z" fill="#4fa6b8" />
        </>
      );
  }
}

/** The strip along the top. In a stack it is all you see of the cards behind, so it says what the card is worth and its name. */
function Band({ value, title, fills, ink = '#fff' }: { value: number; title: string; fills: readonly string[]; ink?: string }) {
  const w = 100 / fills.length;
  return (
    <g>
      {fills.map((f, i) => (
        <rect key={i} x={i * w} width={w + 0.5} height="26" fill={f} />
      ))}
      <path d="M0 26h100" stroke="#00000045" strokeWidth="1.2" />
      <circle cx="13" cy="13" r="9.5" fill="#fff" stroke="#00000055" />
      <text x="13" y="17.4" textAnchor="middle" className="lc-worth">
        {value}
      </text>
      <text x="61" y="16.6" textAnchor="middle" className="lc-title" fontSize={Math.min(11.5, 118 / title.length)} fill={ink}>
        {title}
      </text>
    </g>
  );
}

/** Rent for 1, 2, 3… streets, the full set last. */
function Ladder({ colour, y, h = 34 }: { colour: LandColour; y: number; h?: number }) {
  const { rents } = LAND_COLOURS[colour];
  const w = 90 / rents.length;
  return (
    <g>
      {rents.map((r, i) => {
        const full = i === rents.length - 1;
        const [fill, ink] = full ? LAND_INK[colour] : ['#efe9da', INK];
        return (
          <g key={i} transform={`translate(${6 + i * w} ${y})`}>
            <rect width={w - 2} height={h} rx="4.5" fill={fill} />
            <text x={(w - 2) / 2} y="9" textAnchor="middle" className="lc-tiny" fontSize={rents.length > 3 ? 6.6 : 8} fill={ink}>
              {full ? 'FULL' : i + 1}
            </text>
            <text x={(w - 2) / 2} y={h - 4} textAnchor="middle" className="lc-rent" fontSize={h > 30 ? 19 : 13} fill={ink}>
              {r}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** A wheel of the colours a card works for. */
const Wheel = ({ colours, r }: { colours: readonly LandColour[]; r: number }) => (
  <g stroke={PAPER} strokeWidth="1.2">
    {colours.map((c, i) => {
      const [a, b] = [i, i + 1].map((k) => (k / colours.length) * 2 * Math.PI - Math.PI / 2) as [number, number];
      return <path key={c} d={`M0 0L${r * Math.cos(a)} ${r * Math.sin(a)}A${r} ${r} 0 0 1 ${r * Math.cos(b)} ${r * Math.sin(b)}Z`} fill={LAND_INK[c][0]} />;
    })}
  </g>
);

/**
 * A Land Grab card (our own design). Every card has the same strip on top: worth, then name. `as` = the set a wild was
 * laid in, which colours it. `plain` = a picture beside words that already name it.
 */
export function LandCard({ id, as, plain }: { id: CardId; as?: LandColour; plain?: boolean }) {
  const f = landFace(id);
  const label = `${f.name}, worth ${f.value}. ${f.text}${as && f.kind === 'wild' ? ` Now ${LAND_COLOURS[as].set}.` : ''}`;
  return (
    <svg viewBox="0 0 100 140" className="land-card" {...(plain ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}>
      <rect width="100" height="140" fill={PAPER} />
      {f.kind === 'street' && (
        <>
          <rect y="26" width="100" height="60" fill={LAND_INK[f.colours[0]][0]} opacity=".2" />
          <Scene c={f.colours[0]} />
          <rect y="85" width="100" height="55" fill={PAPER} />
          <Band value={f.value} title={f.name} fills={[LAND_INK[f.colours[0]][0]]} ink={LAND_INK[f.colours[0]][1]} />
          <text x="50" y="96" textAnchor="middle" className="lc-small">
            {LAND_COLOURS[f.colours[0]].set}
          </text>
          <Ladder colour={f.colours[0]} y={101} />
        </>
      )}
      {f.kind === 'wild' && (
        <>
          {f.colours.length === 2 ? (
            f.colours.map((c, i) => (
              <g key={c} opacity={as && as !== c ? 0.4 : 1}>
                <rect x="4" y={31 + i * 53} width="92" height="50" rx="7" fill={LAND_INK[c][0]} opacity=".22" />
                <text x="50" y={44 + i * 53} textAnchor="middle" className="lc-small">
                  {LAND_COLOURS[c].set}
                </text>
                <Ladder colour={c} y={49 + i * 53} h={28} />
              </g>
            ))
          ) : (
            <>
              <g transform="translate(50 67)">
                <Wheel colours={f.colours} r={35} />
                <circle r="15" fill={PAPER} />
                <path d="M0-10l2.9 6.2 6.8.8-5 4.7 1.3 6.700L0 5l-6 3.4 1.3-6.7-5-4.7 6.8-.8z" fill="#e8a400" />
              </g>
              <Lines text="Any colour. Can’t be used to pay." n={18} y={117} gap={12} className="lc-text" />
            </>
          )}
          {as ? <Band value={f.value} title="Wild" fills={[LAND_INK[as][0]]} ink={LAND_INK[as][1]} /> : <Band value={f.value} title="Wild" fills={['#22262b']} />}
          {/* Laid down it wears its set's colour; the corner keeps showing it can move. */}
          <g>
            {f.colours.length === 2 ? f.colours.map((c, i) => <rect key={c} x={as ? 82 : 76 + i * 10} y={as ? 4 + i * 9 : 6} width={as ? 14 : 10} height={as ? 9 : 14} fill={LAND_INK[c][0]} stroke="#fff" strokeWidth="1" />) : <g transform="translate(86 13)"><Wheel colours={f.colours} r={9} /></g>}
          </g>
        </>
      )}
      {f.kind === 'money' && <Note value={f.value} />}
      {f.kind === 'rent' && (
        <>
          {f.colours.length === 2 ? (
            f.colours.map((c, i) => (
              <g key={c}>
                <path d={i ? 'M100 26V104H0z' : 'M0 26H100L0 104z'} fill={LAND_INK[c][0]} />
                <text x={i ? 95 : 5} y={i ? 99 : 37} textAnchor={i ? 'end' : 'start'} className="lc-tiny" fontSize="8" fill={LAND_INK[c][1]}>
                  {LAND_COLOURS[c].set}
                </text>
              </g>
            ))
          ) : (
            <g transform="translate(50 66)">
              <Wheel colours={f.colours} r={36} />
            </g>
          )}
          <circle cx="50" cy="66" r="21" fill={PAPER} stroke={INK} strokeWidth="1.5" />
          <text x="50" y={f.mult === 2 ? 74 : 71} textAnchor="middle" className="lc-title" fontSize={f.mult === 2 ? 22 : 14} fill={INK}>
            {f.mult === 2 ? '×2' : 'RENT'}
          </text>
          <Lines text={`${f.one ? 'One player pays' : 'Everyone pays'} you ${f.mult === 2 ? 'double ' : ''}rent`} n={17} y={118} gap={12} className="lc-text" />
          <Band value={f.value} title={f.name} fills={['#22262b']} />
        </>
      )}
      {f.kind === 'action' && (
        <>
          <rect y="26" width="100" height="114" fill={FAMILY[f.act]} opacity=".12" />
          <circle cx="50" cy="60" r="27" fill={FAMILY[f.act]} />
          <circle cx="50" cy="60" r="23.5" fill="none" stroke="#fff" strokeOpacity=".45" strokeDasharray="2 2.5" />
          <path d={ICON[f.act]} transform="translate(32 42) scale(.9)" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <Lines text={f.text} n={17} y={lines(f.text, 17).length > 3 ? 99 : 104} gap={11} className="lc-text" />
          <Band value={f.value} title={f.name} fills={[FAMILY[f.act]]} />
        </>
      )}
      <rect x=".8" y=".8" width="98.4" height="138.4" rx="7.5" fill="none" stroke="#00000059" strokeWidth="1.6" />
    </svg>
  );
}

/** A banknote: its value in the strip, large in the middle and again at the foot. */
function Note({ value }: { value: number }) {
  const [paper, ink] = MONEY[value] ?? MONEY[1]!;
  return (
    <>
      <rect width="100" height="140" fill={paper} />
      <rect x="6" y="32" width="88" height="102" rx="6" fill="none" stroke={ink} strokeWidth="1.6" />
      <rect x="9.5" y="35.5" width="81" height="95" rx="4" fill="none" stroke={ink} strokeWidth=".7" />
      <g fill="none" stroke={ink} strokeWidth=".7" opacity=".6" transform="translate(50 83)">
        {[0, 20, 40, 60, 80, 100, 120, 140, 160].map((r) => (
          <ellipse key={r} rx="37" ry="17" transform={`rotate(${r})`} />
        ))}
      </g>
      <circle cx="50" cy="83" r="24" fill={paper} stroke={ink} strokeWidth="2" />
      <text x="50" y={value > 9 ? 94 : 96} textAnchor="middle" className="lc-title" fontSize={value > 9 ? 31 : 38} fill={ink}>
        {value}
      </text>
      <path d="M14 42h9M14 42v9M86 42h-9M86 42v9M14 124h9M14 124v-9M86 124h-9M86 124v-9" stroke={ink} strokeWidth="2" />
      <Band value={value} title="Money" fills={[ink]} />
    </>
  );
}

/** The back of every card: the draw pile. */
export const LandBack = () => (
  <svg viewBox="0 0 100 140" className="land-card" aria-hidden="true">
    <rect width="100" height="140" fill={PAPER} />
    <rect x="6" y="6" width="88" height="128" rx="6" fill="#17302b" />
    <g transform="translate(50 70)">
      <Wheel colours={LAND_COLOUR_IDS} r={31} />
      <circle r="20" fill="#17302b" />
      <path d="M-11 11V-2L0-12 11-2V11zM-3 11V3h6v8" fill="none" stroke="#ffd54f" strokeWidth="3" strokeLinejoin="round" />
    </g>
    <rect x=".8" y=".8" width="98.4" height="138.4" rx="7.5" fill="none" stroke="#00000059" strokeWidth="1.6" />
  </svg>
);

/** A card too small to read: its strip, one picture and one large figure. `foot` = a set's count on a street; a banked card shows its worth. */
export function LandSmall({ id, as, foot }: { id: CardId; as?: LandColour; foot?: string }) {
  const f = landFace(id);
  const street = f.kind === 'street' || f.kind === 'wild';
  const c = as ?? (street ? f.colours[0]! : undefined);
  const [fill, ink] = f.kind === 'action' ? [FAMILY[f.act], '#fff'] : f.kind === 'money' ? [(MONEY[f.value] ?? MONEY[1]!)[1], '#fff'] : c && street ? LAND_INK[c] : ['#22262b', '#fff'];
  const paper = f.kind === 'money' ? (MONEY[f.value] ?? MONEY[1]!)[0] : PAPER;
  return (
    <svg viewBox="0 0 100 140" className="land-card" role="img" aria-label={`${f.name}, worth ${f.value}. ${f.text}`}>
      <rect width="100" height="140" fill={paper} />
      {c && street ? (
        <>
          <rect y="26" width="100" height="62" fill={fill} opacity=".2" />
          <Scene c={c} />
          <rect y="88" width="100" height="52" fill={fill} />
          <text x="50" y="128" textAnchor="middle" className="lc-title" fontSize="42" fill={ink}>
            {foot}
          </text>
        </>
      ) : (
        <text x="50" y="106" textAnchor="middle" className="lc-title" fontSize={f.value > 9 ? 58 : 70} fill={fill}>
          {f.value}
        </text>
      )}
      <rect width="100" height="26" fill={fill} />
      {f.kind === 'wild' && (
        // The other colours it could be: this one can move.
        <g stroke="#fff" strokeWidth="2.5">
          {f.colours.length === 2 ? <rect x="70" y="5" width="22" height="16" rx="3" fill={LAND_INK[f.colours.find((x) => x !== c)!][0]} /> : <circle cx="83" cy="13" r="9" fill="#e8a400" />}
        </g>
      )}
      <path d="M0 26h100" stroke="#00000045" strokeWidth="2" />
      <rect x="1" y="1" width="98" height="138" rx="7.5" fill="none" stroke="#0000006b" strokeWidth="2.5" />
    </svg>
  );
}
