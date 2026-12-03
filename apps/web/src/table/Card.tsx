import { type ViewCard, parseCardId } from '@cardtable/schema';
import { cardText, isVisible, suitSymbol } from './model';

/** Card faces drawn in code (no image assets): big rank/suit corners, a centre pip or face letter, joker, and a back. */
export function CardFace({ card }: { card: ViewCard }) {
  // Visible-but-face-down cards (e.g. your own hand) still show their face to you; only redacted cards show the back.
  if (!isVisible(card)) return <Back />;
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
