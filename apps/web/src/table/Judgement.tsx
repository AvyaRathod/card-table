'use client';
// Judgement (exact bids) table parts: the round strip, bid chips, bid/won lines, round summary, score sheet, final standings.
import { hookBan } from '@cardtable/rules';
import { type RulesView, type SeatId, type Snapshot, counterKey } from '@cardtable/schema';
import { useState } from 'react';
import { ordinal, seatName, suitSymbol } from './model';

export type Bids = NonNullable<RulesView['bids']>;

const total = (snap: Snapshot, s: SeatId) => snap.counters[counterKey({ counter: 'score', seat: s })] ?? 0;
const players = (snap: Snapshot) => snap.seats.filter((s) => s.plays).map((s) => s.id);
const bidSum = (b: Bids) => Object.values(b.bids).reduce((n, v) => n + v, 0);
const Trump = ({ suit }: { suit: RulesView['trump'] }) =>
  suit ? <strong className={`kt-suit${suit === 'H' || suit === 'D' ? ' red' : ''}`}>{suitSymbol(suit)}</strong> : <strong>none</strong>;

/** "bid 2 · won 1" for a player tile; "bidding…" / "no bid yet" before their bid. */
export function bidLine(snap: Snapshot, b: Bids, s: SeatId): string {
  const bid = b.bids[s];
  if (bid === undefined) return snap.turn === s && snap.rules?.phase === 'bid' ? 'bidding…' : 'no bid yet';
  return `bid ${bid} · won ${b.won[s] ?? 0}`;
}

/** The header strip: "Round 3 of 8 · 5 cards · Trump ♦ · Bids 4 for 5 tricks". */
export function BidsStrip({ snap, b }: { snap: Snapshot; b: Bids }) {
  const rv = snap.rules!;
  const sum = bidSum(b);
  const all = Object.keys(b.bids).length === players(snap).length;
  return (
    <div className="kt-strip jd-strip" role="status" aria-label="Round">
      <span className="kt-item">
        Round <strong>{rv.round}</strong> of {b.rounds}
      </span>
      <span className="kt-item">
        <strong>{b.cards}</strong> card{b.cards === 1 ? '' : 's'}
      </span>
      <span className="kt-item">
        Trump <Trump suit={rv.trump} />
      </span>
      <span className="kt-item kt-muted">
        {all ? `Bids total ${sum} for ${b.cards} trick${b.cards === 1 ? '' : 's'}: ${sum > b.cards ? 'someone will miss' : 'someone will win extra'}` : `Bids so far: ${sum}`}
      </span>
      {b.blind && rv.phase === 'bid' && <span className="kt-item jd-blind">Blind round: bid before you look</span>}
    </div>
  );
}

/** Your bid: one chip per number 0…cards. The dealer's banned number is greyed out, with the reason. */
export function BidChips({ snap, viewer, b, onBid }: { snap: Snapshot; viewer: SeatId; b: Bids; onBid: (n: number) => void }) {
  const ban = hookBan(b, snap.rules!.dealer, viewer);
  const others = bidSum(b);
  return (
    <div className="jd-bid" role="group" aria-label="Your bid">
      <p className="jd-bid-head">How many tricks will you win? Tap your bid:</p>
      <div className="jd-chips">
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
      {ban !== null && (
        <p className="jd-ban">
          You deal, so you bid last. Not {ban}: the others bid {others}, and {others} + {ban} = {b.cards} cards. Someone has to miss.
        </p>
      )}
    </div>
  );
}

/** One round's results: who made their bid and the points. Shown once per round to whoever is watching. */
export function RoundSummary({ snap, viewer, b }: { snap: Snapshot; viewer: SeatId; b: Bids }) {
  const [seen, setSeen] = useState(() => b.history.length); // only rounds finished while you watch
  const last = b.history.at(-1);
  if (!last || b.history.length <= seen || snap.phase !== 'playing') return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const mine = last.results.find((r) => r.seat === viewer);
  return (
    <div className="overlay jd-summary-backdrop">
      <div className="overlay-box jd-summary" role="dialog" aria-label="Round result">
        <h2>
          Round {last.round} done{mine ? (mine.points ? ` · you made it! +${mine.points}` : ` · you missed (bid ${mine.bid}, won ${mine.won})`) : ''}
        </h2>
        <table className="kt-scores jd-table">
          <thead>
            <tr>
              <th />
              <th>Bid</th>
              <th>Won</th>
              <th>Points</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {last.results.map((r) => (
              <tr key={r.seat} className={r.points ? 'made' : 'missed'}>
                <td>{name(r.seat)}</td>
                <td>{r.bid}</td>
                <td>{r.won}</td>
                <td className="kt-delta">{r.points ? `✓ +${r.points}` : '✗ 0'}</td>
                <td className="kt-delta">{total(snap, r.seat)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="jd-next">
          Next: round {snap.rules!.round} of {b.rounds}, {b.cards} card{b.cards === 1 ? '' : 's'}, trump <Trump suit={snap.rules!.trump} />
          {b.blind ? '. Blind round: bid before you look!' : ''}
        </p>
        <button type="button" className="btn primary-btn" onClick={() => setSeen(b.history.length)}>
          Next round
        </button>
      </div>
    </div>
  );
}

/** Every round so far (✓ made / ✗ missed and points), with the totals. */
export function ScoreSheet({ snap, viewer, b }: { snap: Snapshot; viewer: SeatId; b: Bids }) {
  const seats = players(snap);
  return (
    <div className="jd-sheet-wrap">
      <table className="kt-scores jd-sheet" aria-label="Score sheet">
        <thead>
          <tr>
            <th>Round</th>
            {seats.map((s) => (
              <th key={s}>{seatName(snap, viewer, s)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {b.history.map((h) => (
            <tr key={h.round}>
              <td>
                {h.round} · {h.cards}
                {h.trump ? suitSymbol(h.trump) : ''}
              </td>
              {seats.map((s) => {
                const r = h.results.find((x) => x.seat === s);
                return (
                  <td key={s} className={r?.points ? 'made' : 'missed'} title={r ? `bid ${r.bid}, won ${r.won}` : undefined}>
                    {r ? (r.points ? `+${r.points}` : '0') : ''}
                    {r && <small> {r.won}/{r.bid}</small>}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr className="jd-total">
            <td>Total</td>
            {seats.map((s) => (
              <td key={s}>{total(snap, s)}</td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="kt-muted jd-key">+points, then tricks won / bid. Round · cards and trump.</p>
    </div>
  );
}

/** The Scores button's sheet. */
export function Scoreboard({ snap, viewer, b, onClose }: { snap: Snapshot; viewer: SeatId; b: Bids; onClose: () => void }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay-box jd-board" role="dialog" aria-label="Scores" onClick={(e) => e.stopPropagation()}>
        <h2>Scores after {b.history.length} of {b.rounds} rounds</h2>
        {b.history.length ? <ScoreSheet snap={snap} viewer={viewer} b={b} /> : <p>No round finished yet. Points come at the end of each round.</p>}
        <button type="button" className="btn primary-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/** Game over: everyone by total (ties share a place), then the whole score sheet. */
export function FinalStandings({ snap, viewer, b }: { snap: Snapshot; viewer: SeatId; b: Bids }) {
  const order = [...players(snap)].sort((x, y) => total(snap, y) - total(snap, x));
  const place = (s: SeatId) => 1 + order.filter((o) => total(snap, o) > total(snap, s)).length;
  const winners = snap.rules?.winners ?? [];
  return (
    <div className="jd-final" aria-label="Final standings">
      <p className="kt-result-you">
        {winners.includes(viewer) ? (winners.length > 1 ? 'You share the win!' : 'You win!') : `${winners.map((s) => seatName(snap, viewer, s)).join(' and ')} ${winners.length > 1 ? 'share the win' : 'wins'}!`}
      </p>
      <ol className="standings-list">
        {order.map((s) => (
          <li key={s} className={winners.includes(s) ? 'first' : undefined}>
            <span className="place">{ordinal(place(s))}</span>
            <span className="who">{seatName(snap, viewer, s)}</span>
            <span className="tag">{total(snap, s)} pts</span>
          </li>
        ))}
      </ol>
      <ScoreSheet snap={snap} viewer={viewer} b={b} />
    </div>
  );
}
