'use client';
// Multi-round games (rules.rounds / rules.history, any pattern): round summary, score sheet, Scores sheet, final standings.
// Bid / Won columns show only in exact-bid games (Judgement), whose results carry them.
import { type RulesView, type SeatId, type Snapshot, counterKey } from '@cardtable/schema';
import { useState } from 'react';
import { ordinal, seatName, suitSymbol } from './model';

type History = NonNullable<RulesView['history']>;
const total = (snap: Snapshot, s: SeatId) => snap.counters[counterKey({ counter: 'score', seat: s })] ?? 0;
const players = (snap: Snapshot) => snap.seats.filter((s) => s.plays).map((s) => s.id);
export const Trump = ({ suit }: { suit: RulesView['trump'] }) =>
  suit ? <strong className={`kt-suit${suit === 'H' || suit === 'D' ? ' red' : ''}`}>{suitSymbol(suit)}</strong> : <strong>none</strong>;

/** The round that just ended: who scored what. Shown once per round to whoever is watching; `next` = what comes now. */
export function RoundSummary({ snap, viewer, next }: { snap: Snapshot; viewer: SeatId; next?: React.ReactNode }) {
  const h: History = snap.rules?.history ?? [];
  const [seen, setSeen] = useState(() => h.length); // only rounds finished while you watch
  const last = h.at(-1);
  if (!last || h.length <= seen || snap.phase !== 'playing') return null;
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const bids = last.results.some((r) => r.bid !== undefined);
  const mine = last.results.find((r) => r.seat === viewer);
  const head = !mine ? '' : bids ? (mine.points ? ` · you made it! +${mine.points}` : ` · you missed (bid ${mine.bid}, won ${mine.won})`) : ` · you ${mine.points >= 0 ? '+' : ''}${mine.points}`;
  return (
    <div className="overlay jd-summary-backdrop">
      <div className="overlay-box jd-summary" role="dialog" aria-label="Round result">
        <h2>
          Round {last.round} done{head}
        </h2>
        <table className="kt-scores jd-table">
          <thead>
            <tr>
              <th />
              {bids && <th>Bid</th>}
              {bids && <th>Won</th>}
              <th>Points</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {last.results.map((r) => (
              <tr key={r.seat} className={r.points > 0 ? 'made' : 'missed'}>
                <td>{name(r.seat)}</td>
                {bids && <td>{r.bid}</td>}
                {bids && <td>{r.won}</td>}
                <td className="kt-delta pts">{bids ? (r.points ? `✓ +${r.points}` : '✗ 0') : r.points > 0 ? `+${r.points}` : r.points}</td>
                <td className="kt-delta">{total(snap, r.seat)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {next && <p className="jd-next">{next}</p>}
        <button type="button" className="btn primary-btn" onClick={() => setSeen(h.length)}>
          Next round
        </button>
      </div>
    </div>
  );
}

/** Every round so far (points, and tricks won / bid), with the totals. */
export function ScoreSheet({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const seats = players(snap);
  const h: History = snap.rules?.history ?? [];
  const bids = h.some((x) => x.results.some((r) => r.bid !== undefined));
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
          {h.map((x) => (
            <tr key={x.round}>
              <td>
                {x.round}
                {x.cards !== undefined && ` · ${x.cards}`}
                {x.trump ? suitSymbol(x.trump) : ''}
              </td>
              {seats.map((s) => {
                const r = x.results.find((y) => y.seat === s);
                return (
                  <td key={s} className={r && r.points > 0 ? 'made' : 'missed'}>
                    {r ? (r.points > 0 ? `+${r.points}` : r.points) : ''}
                    {r?.bid !== undefined && (
                      <small>
                        {' '}
                        {r.won}/{r.bid}
                      </small>
                    )}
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
      {bids && <p className="kt-muted jd-key">+points, then tricks won / bid. Round · cards and trump.</p>}
    </div>
  );
}

/** The Scores button's sheet. */
export function Scoreboard({ snap, viewer, onClose }: { snap: Snapshot; viewer: SeatId; onClose: () => void }) {
  const done = snap.rules?.history?.length ?? 0;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay-box jd-board" role="dialog" aria-label="Scores" onClick={(e) => e.stopPropagation()}>
        <h2>
          Scores after {done} of {snap.rules?.rounds} rounds
        </h2>
        {done ? <ScoreSheet snap={snap} viewer={viewer} /> : <p>No round finished yet. Points come at the end of each round.</p>}
        <button type="button" className="btn primary-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/** Game over: everyone by total (ties share a place), then the whole score sheet. */
export function FinalStandings({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const order = [...players(snap)].sort((x, y) => total(snap, y) - total(snap, x));
  const place = (s: SeatId) => 1 + order.filter((o) => total(snap, o) > total(snap, s)).length;
  const winners = snap.rules?.winners ?? [];
  return (
    <div className="jd-final" aria-label="Final standings">
      <p className="kt-result-you">
        {winners.includes(viewer)
          ? winners.length > 1
            ? 'You share the win!'
            : 'You win!'
          : `${winners.map((s) => seatName(snap, viewer, s)).join(' and ')} ${winners.length > 1 ? 'share the win' : 'wins'}!`}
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
      <ScoreSheet snap={snap} viewer={viewer} />
    </div>
  );
}
