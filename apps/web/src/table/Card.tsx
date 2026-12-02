import { type ViewCard, parseCardId } from '@cardtable/schema';
import { cardText, isVisible, suitSymbol } from './model';

/** Card faces drawn in code (no image assets): rank/suit corners, a centre pip or face letter, joker, and a back. */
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
      <text x="4" y="15" className="corner">{rank}</text>
      <text x="4" y="27" className="corner-suit">{sym}</text>
      <g transform="rotate(180 30 42)">
        <text x="4" y="15" className="corner">{rank}</text>
        <text x="4" y="27" className="corner-suit">{sym}</text>
      </g>
      <text x="30" y="52" textAnchor="middle" className={c.rank === 'JK' ? 'pip joker' : 'pip'}>{big}</text>
      {c.rank === 'JK' && <text x="29" y="70" textAnchor="middle" className="joker-label">JOKER</text>}
    </svg>
  );
}

function Back() {
  return (
    <svg viewBox="0 0 60 84" className="card-svg" role="img" aria-label="hidden card">
      <rect x="0.5" y="0.5" width="59" height="83" rx="5" className="back-bg" />
      <rect x="5" y="5" width="50" height="74" rx="3" className="back-pattern" />
    </svg>
  );
}
