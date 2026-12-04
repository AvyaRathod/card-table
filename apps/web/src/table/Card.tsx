import { type Suit, type ViewCard, parseCardId } from '@cardtable/schema';
import { createContext, useContext } from 'react';
import { COLOURS, cardText, isVisible, suitSymbol } from './model';

/** Which back hidden cards show: the table sets `colour` for colour-deck games. */
export const DeckBack = createContext<'standard' | 'colour'>('standard');

/** Card faces drawn in code (no image assets): big rank/suit corners, a centre pip or face letter, joker, and a back. */
export function CardFace({ card }: { card: ViewCard }) {
  const back = useContext(DeckBack);
  // Visible-but-face-down cards (e.g. your own hand) still show their face to you; only redacted cards show the back.
  if (!isVisible(card)) return back === 'colour' ? <ColourBack /> : <Back />;
  if (/^[otprW]/.test(card.id)) return <ColourFace id={card.id} />;
  const c = parseCardId(card.id);
  const red = c.suit === 'H' || c.suit === 'D' || c.rank === 'JK';
  const sym = c.suit ? suitSymbol(c.suit) : '★';
  const rank = c.rank === 'JK' ? 'JK' : c.rank;
  const big = c.rank === 'JK' ? '★' : 'JQK'.includes(c.rank) ? c.rank : sym;
  return (
    <svg viewBox="0 0 60 84" className={`card-svg ${red ? 'red' : 'black'}`} role="img" aria-label={cardText(card.id)}>
      <rect x="0.5" y="0.5" width="59" height="83" rx="5" className="card-bg" />
      <text x={rank === '10' ? 2 : 4} y="18" className={`corner${rank === '10' ? ' ten' : ''}`}>{rank}</text>
      <text x="4.5" y="33" className="corner-suit">{sym}</text>
      <g transform="rotate(180 30 42)">
        <text x={rank === '10' ? 2 : 4} y="18" className={`corner${rank === '10' ? ' ten' : ''}`}>{rank}</text>
        <text x="4.5" y="33" className="corner-suit">{sym}</text>
      </g>
      <text x="33" y="56" textAnchor="middle" className={c.rank === 'JK' ? 'pip joker' : 'pip'}>{big}</text>
      {c.rank === 'JK' && <text x="31" y="72" textAnchor="middle" className="joker-label">JOKER</text>}
    </svg>
  );
}

/** Diagonal lattice inside the back's border, clipped by hand (no clipPath ids to clash between many cards). */
const LATTICE = (() => {
  const [x0, y0, x1, y1, step] = [7, 7, 53, 77, 7];
  const seg: string[] = [];
  // Lines x + y = c and x - y = c, each cut to the frame.
  for (let c = x0 + y0 + step / 2; c < x1 + y1; c += step) {
    const [ax, bx] = [Math.max(x0, c - y1), Math.min(x1, c - y0)];
    if (ax < bx) seg.push(`M${ax} ${c - ax}L${bx} ${c - bx}`);
  }
  for (let c = x0 - y1 + step / 2; c < x1 - y0; c += step) {
    const [ax, bx] = [Math.max(x0, c + y0), Math.min(x1, c + y1)];
    if (ax < bx) seg.push(`M${ax} ${ax - c}L${bx} ${bx - c}`);
  }
  return seg.join('');
})();

/** The app's own back: an indigo lattice with a round table and four seats in the middle. */
function Back() {
  return (
    <svg viewBox="0 0 60 84" className="card-svg back" role="img" aria-label="hidden card">
      <rect x="0.5" y="0.5" width="59" height="83" rx="5" className="back-bg" />
      <rect x="5" y="5" width="50" height="74" rx="3" className="back-frame" />
      <path d={LATTICE} className="back-lattice" />
      <circle cx="30" cy="42" r="11" className="back-table" />
      <circle cx="30" cy="42" r="5.5" className="back-top" />
      <g className="back-seats">
        <circle cx="30" cy="27" r="2.4" />
        <circle cx="30" cy="57" r="2.4" />
        <circle cx="15" cy="42" r="2.4" />
        <circle cx="45" cy="42" r="2.4" />
      </g>
    </svg>
  );
}

// ---- the colour deck (Last Card): solid colour, white symbol, the colour's own glyph so colour is never the only cue ----

/** Each colour's glyph, centred on x,y with radius ~r. */
export function Glyph({ s, x, y, r, className = '' }: { s: Suit; x: number; y: number; r: number; className?: string }) {
  const t = `translate(${x} ${y}) scale(${r})`;
  const cls = `cc-glyph ${className}`;
  if (s === 'S') return <path transform={t} className={cls} d="M0 -1L0.95 0.75L-0.95 0.75Z" />;
  if (s === 'H') return <path transform={t} className={cls} d="M0 -1Q0.18 -0.18 1 0Q0.18 0.18 0 1Q-0.18 0.18 -1 0Q-0.18 -0.18 0 -1Z" />;
  if (s === 'D') return <circle transform={t} className={cls} r="0.85" />;
  return <rect transform={t} className={cls} x="-0.75" y="-0.75" width="1.5" height="1.5" rx="0.2" />;
}

const BIG: Record<string, string> = { reverse: '⇄', draw2: '+2', wild4: '+4' };
const SMALL: Record<string, string> = { skip: '⦸', reverse: '⇄', draw2: '+2', wild: 'W', wild4: '+4' };
const ALL: Suit[] = ['S', 'H', 'D', 'C'];

/** Four glyphs in their colours: the Wild cards' mark (and the back's). */
const Quad = ({ y, r }: { y: number; r: number }) => (
  <g>
    {ALL.map((s, i) => (
      <Glyph key={s} s={s} x={30 + (i % 2 ? 1 : -1) * r * 1.25} y={y + (i > 1 ? 1 : -1) * r * 1.25} r={r} className={COLOURS[s].cls} />
    ))}
  </g>
);

function ColourFace({ id }: { id: string }) {
  const c = parseCardId(id);
  const wild = c.rank === 'wild' || c.rank === 'wild4';
  const corner = (
    <>
      <text x="5" y="16" className="cc-corner">{SMALL[c.rank] ?? c.rank}</text>
      {c.suit && <Glyph s={c.suit} x={9} y={24} r={3.4} className="cc-ink" />}
    </>
  );
  return (
    <svg viewBox="0 0 60 84" className={`card-svg cc ${c.suit ? COLOURS[c.suit].cls : 'wild'}`} role="img" aria-label={cardText(id)}>
      <rect x="0.5" y="0.5" width="59" height="83" rx="5" className="cc-bg" />
      <rect x="3.5" y="3.5" width="53" height="77" rx="3.5" className="cc-frame" />
      {c.suit && <Glyph s={c.suit} x={30} y={44} r={19} className="cc-mark" />}
      {corner}
      <g transform="rotate(180 30 42)">{corner}</g>
      {wild ? (
        <>
          <Quad y={c.rank === 'wild' ? 42 : 35} r={c.rank === 'wild' ? 6.5 : 5} />
          {c.rank === 'wild4' && (
            <text x="30" y="65" textAnchor="middle" className="cc-big cc-plus">
              +4
            </text>
          )}
        </>
      ) : c.rank === 'skip' ? (
        <g className="cc-skip">
          <circle cx="30" cy="42" r="10.5" />
          <path d="M22.6 49.4L37.4 34.6" />
        </g>
      ) : (
        <text x="30" y="53" textAnchor="middle" className={`cc-big${c.rank === '6' || c.rank === '9' ? ' cc-under' : ''}`}>
          {BIG[c.rank] ?? c.rank}
        </text>
      )}
    </svg>
  );
}

/** The colour deck's back: dark ink, a fine frame and the four glyphs. */
function ColourBack() {
  return (
    <svg viewBox="0 0 60 84" className="card-svg cc-back" role="img" aria-label="hidden card">
      <rect x="0.5" y="0.5" width="59" height="83" rx="5" className="cc-back-bg" />
      <rect x="5" y="5" width="50" height="74" rx="3" className="cc-back-frame" />
      <Quad y={42} r={6} />
    </svg>
  );
}
