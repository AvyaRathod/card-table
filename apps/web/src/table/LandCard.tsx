import { type CardId, LAND_COLOURS, LAND_COLOUR_IDS, type LandAct, type LandColour, landFace } from '@cardtable/schema';
import type { CSSProperties, ReactNode } from 'react';

// Card faces ported from github.com/aarsh-mehta/mono-deal (client/src/components/cards/design), with our own names, words
// and icons. Drawn 220 units wide; land-cards.css scales a unit (--u) to the width the card is given.

/** A card's height for a width of 1. */
export const LAND_ASPECT = 370 / 220;

/** The ten colours, with the ink that reads on each. */
export const LAND_INK: Record<LandColour, readonly [fill: string, ink: string]> = {
  clay: ['#8b4a2b', '#fff'],
  sky: ['#aee1f7', '#0e2230'],
  pink: ['#c92d84', '#fff'],
  orange: ['#f5921e', '#2b1600'],
  red: ['#d81f28', '#fff'],
  yellow: ['#f6e817', '#3a2a08'],
  green: ['#1b8347', '#fff'],
  blue: ['#1e6fc0', '#fff'],
  tram: ['#1a1a1a', '#fff'],
  works: ['#c9e4c5', '#123324'],
};
const MONEY: Record<number, string> = { 1: '#d9dfc9', 2: '#d5c9cc', 3: '#d3dad3', 4: '#a8c6de', 5: '#a99ad8', 10: '#e6c35a', 15: '#e59a8f' };
/** An action card's colour says what it does: takes, stops, collects, builds, draws. */
const TAKES = '#e3b4ae', STOPS = '#8fb8d4', COLLECTS = '#b9d3b0', BUILDS = '#a9c7de', DRAWS = '#ddd8b8';
const FAMILY: Record<LandAct, string> = {
  no: STOPS,
  takeover: '#a99ad8', snatch: TAKES, swap: TAKES, bankraid: TAKES, streetraid: TAKES, eviction: TAKES, sweep: TAKES, audit: TAKES, shakedown: TAKES, bankswap: TAKES,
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

const TRAM = 'M5 16V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9H5zM5 11h14M8 20l-2 2M16 20l2 2M9 14h.01M15 14h.01';
const WIND = 'M12 11v11M12 9c2-3 2-5 0-8-2 3-2 5 0 8M13.5 10.5c3 2 5 2 8 .5-2-3-5-3-8-.5M10.5 10.5c-3 2-5 2-8 .5 2-3 5-3 8-.5';
const TAP = 'M3 8h10a3 3 0 0 1 3 3v1M3 8V6h5M16 12h5M18.5 15c0 1.5-1.3 2-1.3 3.2a1.3 1.3 0 0 0 2.6 0c0-1.2-1.3-1.7-1.3-3.2z';
const Icon = ({ d, box = 24 }: { d: string; box?: number }) => (
  <svg className="mc-ico" viewBox={`0 0 ${box} ${box}`} style={box === 24 ? undefined : { strokeWidth: 2.6 }}>
    <path d={d} />
  </svg>
);

/** The font size that keeps the longest of `lines` inside `width`, at most `base`. */
const fit = (lines: readonly string[], base: number, width: number) => ({ fontSize: `calc(${Math.min(base, Math.round((width / (Math.max(...lines.map((l) => l.length)) * 0.75)) * 10) / 10)} * var(--u))` });
/** A name on two lines, broken before its last word. */
const twoLines = (name: string) => [name.split(' ').slice(0, -1).join(' '), name.split(' ').at(-1)!].filter(Boolean);
const Lines = ({ of }: { of: readonly string[] }) => of.map((l, i) => <span key={i}>{l}</span>);
const vars = (v: Record<`--${string}`, string>) => v as CSSProperties;

/** `n` little cards fanned out, the front one numbered: "with n streets". */
const Fan = ({ n, colour }: { n: number; colour: LandColour }) => (
  <span className="mc-fan" style={vars({ '--c': LAND_INK[colour][0] })}>
    {Array.from({ length: n }, (_, k) => n - 1 - k).map((d) => (
      <i key={d} style={{ transform: `rotate(${-d * 13}deg) translateX(calc(${-d * 3} * var(--u)))` }}>
        {d === 0 && <b>{n}</b>}
      </i>
    ))}
  </span>
);

const Worth = ({ value, at, red }: { value: number; at: 'tl' | 'br'; red?: boolean }) => <div className={`mc-badge mc-${at}${red ? ' mc-red' : ''}`}>{value}</div>;

function Street({ name, value, colour }: { name: string; value: number; colour: LandColour }) {
  const { set, rents } = LAND_COLOURS[colour];
  const icon = colour === 'tram' ? TRAM : name === 'Reservoir' ? TAP : colour === 'works' ? WIND : null;
  return (
    <div className="mdc mc-prop">
      <div className="mc-inner" />
      <div className="mc-banner" style={{ background: LAND_INK[colour][0], color: LAND_INK[colour][1] }}>
        {icon && <Icon d={icon} />}
        <span>
          <Lines of={twoLines(name.toUpperCase())} />
        </span>
      </div>
      <Worth value={value} at="tl" />
      <div className={`mc-rentbox${rents.length > 3 ? ' mc-many' : ''}`}>
        <div className="mc-hd">
          <span>{set}</span>
          <b>RENT</b>
        </div>
        {rents.map((r, i) => (
          <div className="mc-row" key={i}>
            <Fan n={i + 1} colour={colour} />
            <span className="mc-lead" />
            {i === rents.length - 1 && <span className="mc-full">FULL SET</span>}
            <span className="mc-mm">{r}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A street of either colour. The one it counts as is the right way up; the other is printed upside down. */
function TwoColours({ value, colours }: { value: number; colours: readonly [LandColour, LandColour] }) {
  const [top, bottom] = colours;
  const banner = (c: LandColour, at: string) => (
    <div className={`mc-banner ${at}`} style={{ background: LAND_INK[c][0], color: LAND_INK[c][1] }}>
      <span className="mc-t1">{LAND_COLOURS[c].set.toUpperCase()}</span>
      <span className="mc-t2">WILD</span>
    </div>
  );
  const cell = (c: LandColour, n: number, side: string) => {
    const { rents } = LAND_COLOURS[c];
    return (
      <div className={`mc-cell ${side}`}>
        {n > 0 && n <= rents.length && (
          <>
            <Fan n={n} colour={c} />
            <span className="mc-lead" />
            {n === rents.length && <span className="mc-full">FULL</span>}
            <span className="mc-mm">{rents[n - 1]}</span>
          </>
        )}
      </div>
    );
  };
  const [a, b] = [LAND_COLOURS[top].rents.length, LAND_COLOURS[bottom].rents.length];
  return (
    <div className="mdc mc-wild">
      <div className="mc-inner" />
      {banner(top, 'mc-top')}
      {banner(bottom, 'mc-bot')}
      <Worth value={value} at="tl" />
      <Worth value={value} at="br" />
      <div className="mc-rents">
        <div className="mc-rt">RENT</div>
        {Array.from({ length: Math.max(a, b) }, (_, i) => (
          <div className="mc-wrow" key={i}>
            {cell(bottom, b - i, 'mc-l')}
            {cell(top, i + 1, 'mc-r')}
          </div>
        ))}
        <div className="mc-rt mc-inv">RENT</div>
      </div>
    </div>
  );
}

function AnyColour({ value, as }: { value: number; as?: LandColour }) {
  const rainbow = (
    <div className="mc-rainbow">
      {LAND_COLOUR_IDS.map((c) => (
        <i key={c} style={{ background: LAND_INK[c][0] }} />
      ))}
    </div>
  );
  return (
    <div className="mdc mc-multi">
      <div className="mc-inner" />
      <div className="mc-stack">
        {rainbow}
        <div className="mc-ttl" style={as && { background: LAND_INK[as][0], color: LAND_INK[as][1] }}>
          {as ? LAND_COLOURS[as].set.toUpperCase() : 'WILD STREET'}
        </div>
        {rainbow}
      </div>
      <div className="mc-star">
        <Icon d="M12 2l3 6.5 7 .8-5.2 4.8 1.4 7L12 17.6 5.8 21.1l1.4-7L2 9.3l7-.8z" />
      </div>
      <p>Counts as any colour. Worth {value}: it can’t be used to pay.</p>
    </div>
  );
}

/** Rent, action and money cards: a coloured panel with a big circle. */
const Panel = ({ kind, bg, value, title, text, children }: { kind: 'act' | 'money'; bg: string; value: number; title?: string; text?: string; children: ReactNode }) => (
  <div className={`mdc mc-${kind}`} style={vars({ '--bg': bg })}>
    <div className="mc-frame" />
    <Worth value={value} at="tl" red />
    <Worth value={value} at="br" red={kind === 'act'} />
    {title && <div className="mc-title">{title}</div>}
    {children}
    {text && <div className="mc-desc">{text}</div>}
  </div>
);

function Face({ id, as }: { id: CardId; as?: LandColour }) {
  const f = landFace(id);
  switch (f.kind) {
    case 'street':
      return <Street name={f.name} value={f.value} colour={f.colours[0]} />;
    case 'wild': {
      const [a, b] = f.colours as [LandColour, LandColour];
      return f.colours.length === 2 ? <TwoColours value={f.value} colours={as === b ? [b, a] : [a, b]} /> : <AnyColour value={f.value} {...(as ? { as } : {})} />;
    }
    case 'money':
      return (
        <Panel kind="money" bg={MONEY[f.value] ?? MONEY[1]!} value={f.value}>
          <div className="mc-circle">{f.value}</div>
        </Panel>
      );
    case 'rent': {
      const two = f.colours.length === 2;
      return (
        <Panel kind="act" bg="#d9d4b3" value={f.value} title={f.mult === 2 ? 'DOUBLE RENT' : 'RENT'} text={f.text}>
          <div className={`mc-circle ${two ? 'mc-split' : 'mc-all'}`} style={two ? vars({ '--a': LAND_INK[f.colours[0]!][0], '--b': LAND_INK[f.colours[1]!][0] }) : undefined}>
            <b>{f.mult === 2 ? 'RENT ×2' : 'RENT'}</b>
          </div>
        </Panel>
      );
    }
    case 'action': {
      const name = twoLines(f.name);
      return (
        <Panel kind="act" bg={FAMILY[f.act]} value={f.value} title="ACTION" text={f.text}>
          <div className="mc-circle">
            <Icon d={ICON[f.act]} box={40} />
            <b style={fit(name, 20, 104)}>
              <Lines of={name} />
            </b>
          </div>
        </Panel>
      );
    }
  }
}

/** A Land Grab card. `as` = the set a wild was laid in, which turns it. `plain` = a picture beside words that already name it. */
export function LandCard({ id, as, plain }: { id: CardId; as?: LandColour; plain?: boolean }) {
  const f = landFace(id);
  const label = `${f.name}, worth ${f.value}. ${f.text}${as && f.kind === 'wild' ? ` Now ${LAND_COLOURS[as].set}.` : ''}`;
  return (
    <div className="land-card" {...(plain ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}>
      <Face id={id} {...(as ? { as } : {})} />
    </div>
  );
}

/** The back of every card: the draw pile. */
export const LandBack = () => (
  <div className="land-card" aria-hidden="true">
    <div className="mdc mc-back">
      <div>
        LAND
        <br />
        GRAB
      </div>
    </div>
  </div>
);
