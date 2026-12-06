'use client';
// Judgement (exact bids) table parts: the round strip, bid chips and bid/won lines. Round summary, score sheet and
// final standings are generic multi-round parts (./Rounds).
import { hookBan } from '@cardtable/rules';
import { type RulesView, type SeatId, type Snapshot } from '@cardtable/schema';
import { Trump } from './Rounds';

export type Bids = NonNullable<RulesView['bids']>;

const bidSum = (b: Bids) => Object.values(b.bids).reduce((n, v) => n + v, 0);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** "bid 2 · won 1" for a player tile; "bidding…" / "no bid yet" before their bid. */
export function bidLine(snap: Snapshot, b: Bids, s: SeatId): string {
  const bid = b.bids[s];
  if (bid === undefined) return snap.turn === s && snap.rules?.phase === 'bid' ? 'bidding…' : 'no bid yet';
  return `bid ${bid} · won ${b.won[s] ?? 0}`;
}

/** The header strip: "Round 3 of 8 · 5 cards · Trump ♦ · Bids total 4 for 5 tricks". */
export function BidsStrip({ snap, b }: { snap: Snapshot; b: Bids }) {
  const rv = snap.rules!;
  const sum = bidSum(b);
  if (b.spades) {
    const team = (t: SeatId[]) => t.reduce((n, s) => n + (b.bids[s] ?? 0), 0);
    return (
      <div className="kt-strip jd-strip" role="status" aria-label="Round">
        <span className="kt-item">
          Round <strong>{rv.round}</strong>
        </span>
        <span className="kt-item">
          Trump <Trump suit={rv.trump} />
        </span>
        <span className="kt-item">
          Team bids {team(b.spades.teams[0]!)} · {team(b.spades.teams[1]!)}
        </span>
        <span className="kt-item kt-muted">Game to {b.spades.target}</span>
      </div>
    );
  }
  return (
    <div className="kt-strip jd-strip" role="status" aria-label="Round">
      <span className="kt-item">
        Round <strong>{rv.round}</strong>/{rv.rounds}
      </span>
      <span className="kt-item">
        <strong>{b.cards}</strong> card{b.cards === 1 ? '' : 's'}
      </span>
      <span className="kt-item">
        Trump <Trump suit={rv.trump} />
      </span>
      <span className="kt-item kt-muted">
        Bids {sum}/{b.cards}
      </span>
      {b.blind && rv.phase === 'bid' && <span className="kt-item jd-blind">Blind round</span>}
    </div>
  );
}

/** A seat's partner in Spades (null in other games). */
export const partnerOf = (b: Bids, s: SeatId) => b.spades?.teams.find((t) => t.includes(s))?.find((x) => x !== s) ?? null;

/** Your bid: one chip per number 0…cards. The dealer's banned number is greyed out, with the reason. */
export function BidChips({ snap, viewer, b, onBid }: { snap: Snapshot; viewer: SeatId; b: Bids; onBid: (n: number) => void }) {
  const ban = hookBan(b, snap.rules!.dealer, viewer);
  return (
    <div className="jd-bid" role="group" aria-label="Your bid">
      <p className="jd-bid-head">Tricks you’ll win?</p>
      <div className="jd-chips" style={{ ['--n' as string]: b.cards + 1 }}>
        {Array.from({ length: b.cards + 1 }, (_, n) => (
          <button
            key={n}
            type="button"
            className="chip jd-chip"
            disabled={n === ban}
            aria-label={n === ban ? `Can't bid ${n}` : `Bid ${n}`}
            title={n === ban ? `The dealer can't make the bids add up to ${b.cards}` : undefined}
            onClick={() => onBid(n)}
          >
            {n}
          </button>
        ))}
      </div>
      {ban !== null && <p className="jd-ban">Dealer: not {ban}</p>}
      {b.spades && <p className="jd-ban">0 = nil: +100 if you win no tricks, −100 if you win any.</p>}
    </div>
  );
}

/** Round summary footer: what the next round is. */
export function NextRound({ snap, b }: { snap: Snapshot; b: Bids }) {
  const rv = snap.rules!;
  if (b.spades) return <>Next: round {rv.round}. Bid again.</>;
  return (
    <>
      Next: round {rv.round} of {rv.rounds}, {plural(b.cards, 'card')}, trump <Trump suit={rv.trump} />
      {b.blind ? '. Blind round: bid before you look!' : ''}
    </>
  );
}
