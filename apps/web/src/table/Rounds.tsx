'use client';
// Multi-round games (rules.rounds / rules.history, any pattern): round summary, score sheet, Scores sheet, final standings.
// Bid / Won columns show only in exact-bid games (Judgement), whose results carry them.
import { backdrop } from './backdrop';
import { NEXT_ROUND_SECONDS } from '@cardtable/rules';
import { type RedactedEvent, type RulesIntent, type RulesView, type SeatId, type Snapshot, counterKey } from '@cardtable/schema';
import { type ReactNode, useEffect, useState } from 'react';
import { nextRoundDeadline, secondsLeft } from './hints';
import { Avatar } from '../avatar/Avatar';
import { barsOf, useChart, useResultPage } from './Result';
import { claimPattern, ordinal, seatName, suitSymbol } from './model';

type History = NonNullable<RulesView['history']>;
const total = (snap: Snapshot, s: SeatId) => snap.counters[counterKey({ counter: 'score', seat: s })] ?? 0;
const players = (snap: Snapshot) => snap.seats.filter((s) => s.plays).map((s) => s.id);
export const Trump = ({ suit }: { suit: RulesView['trump'] }) =>
  suit ? <strong className={`kt-suit${suit === 'H' || suit === 'D' ? ' red' : ''}`}>{suitSymbol(suit)}</strong> : <strong>none</strong>;

/** Ticks while mounted, for countdowns. */
export function useNow(ms = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** "42s" with a shrinking bar: `deadline` from the log (server time), else `seconds` from when this mounted. */
export function Countdown({ deadline, seconds, label }: { deadline: number | null; seconds: number; label: (left: number) => ReactNode }) {
  const now = useNow();
  const [opened] = useState(() => Date.now());
  const left = secondsLeft(deadline ?? opened + seconds * 1000, now, seconds);
  return (
    <span className="countdown" role="timer" aria-label={`${left} seconds left`}>
      <span className="cd-text">{label(left)}</span>
      <span className="cd-bar" aria-hidden="true">
        <span style={{ width: `${(left / seconds) * 100}%` }} />
      </span>
    </span>
  );
}

/**
 * Between rounds of a GameDef.rounds game (rules phase `summary`): the next deal comes by itself after a short pause, or
 * when the host taps Next round. After the last round the host ends the game or keeps going; everyone else waits.
 */
function RoundControls({ snap, gm, log, sendRules }: { snap: Snapshot; gm: boolean; log: RedactedEvent[]; sendRules?: (i: RulesIntent) => void }) {
  const rv = snap.rules!;
  const [more, setMore] = useState(3);
  if (rv.round < (rv.rounds ?? 0))
    return (
      <div className="rc">
        <Countdown deadline={nextRoundDeadline(log)} seconds={NEXT_ROUND_SECONDS} label={(n) => `Round ${rv.round + 1} of ${rv.rounds} deals in ${n}s`} />
        {gm && sendRules && (
          <button type="button" className="btn primary-btn rc-main" onClick={() => sendRules({ type: 'nextRound' })}>
            Next round
          </button>
        )}
      </div>
    );
  if (!gm || !sendRules) return <p className="rc-wait">Waiting for the host to decide: end the game here, or keep going…</p>;
  return (
    <div className="rc" role="group" aria-label="Game over or keep going">
      <p className="rc-ask">
        Game over after {rv.round} round{rv.round > 1 ? 's' : ''} — end game here or keep going?
      </p>
      <div className="rc-more">
        <button type="button" className="btn small" aria-label="One round fewer" disabled={more <= 1} onClick={() => setMore(more - 1)}>
          −
        </button>
        <button type="button" className="btn primary-btn rc-main" onClick={() => sendRules({ type: 'continueGame', extraRounds: more })}>
          Keep going: +{more} round{more > 1 ? 's' : ''}
        </button>
        <button type="button" className="btn small" aria-label="One round more" disabled={more >= 20} onClick={() => setMore(more + 1)}>
          +
        </button>
      </div>
      <button type="button" className="btn rc-end" onClick={() => sendRules({ type: 'endGame' })}>
        End game here
      </button>
    </div>
  );
}

/**
 * The round that just ended: who scored what. `next` = what comes now; `outcome` = a game's own result line (Kaali
 * Teeri: did the bid team make it). Games that deal on at once (Judgement) show it once per round to whoever is
 * watching; GameDef.rounds games hold it on screen for everyone while the rules wait (phase `summary`).
 */
export function RoundSummary(p: { looking?: boolean; snap: Snapshot; viewer: SeatId; next?: ReactNode; outcome?: ReactNode; log?: RedactedEvent[]; sendRules?: (i: RulesIntent) => void }) {
  const { snap, viewer, next, outcome } = p;
  const h: History = snap.rules?.history ?? [];
  const [seen, setSeen] = useState(() => h.length); // only rounds finished while you watch
  const last = h.at(-1);
  const held = snap.rules?.phase === 'summary';
  if (!last || p.looking || snap.phase !== 'playing' || (!held && (snap.def.rounds || h.length <= seen))) return null;
  const gm = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  const name = (s: SeatId) => seatName(snap, viewer, s);
  const bids = last.results.some((r) => r.bid !== undefined);
  const mine = last.results.find((r) => r.seat === viewer);
  const head = !mine ? '' : bids ? (mine.points > 0 ? ` · you made it! +${mine.points}` : ` · you missed (bid ${mine.bid}, won ${mine.won})`) : ` · you ${mine.points >= 0 ? '+' : ''}${mine.points}`;
  return (
    <div className="overlay jd-summary-backdrop">
      <div className="overlay-box jd-summary" role="dialog" aria-label="Round result">
        <h2>
          Round {last.round}
          {snap.def.rounds ? ` of ${snap.rules!.rounds}` : ''} done{head}
        </h2>
        {outcome}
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
                <td className="kt-delta pts">{bids ? (r.points > 0 ? `✓ +${r.points}` : `✗ ${r.points}`) : r.points > 0 ? `+${r.points}` : r.points}</td>
                <td className="kt-delta">{total(snap, r.seat)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {next && <p className="jd-next">{next}</p>}
        {held ? (
          <RoundControls snap={snap} gm={gm} log={p.log ?? []} sendRules={p.sendRules} />
        ) : (
          <button type="button" className="btn primary-btn" onClick={() => setSeen(h.length)}>
            Next round
          </button>
        )}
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
    <div className="overlay" {...backdrop(onClose)}>
      <div className="overlay-box jd-board" role="dialog" aria-label="Scores">
        <h2>
          {snap.rules?.hearts
            ? `Scores after ${done} round${done === 1 ? '' : 's'} · game ends at −${snap.rules.hearts.target}`
            : snap.rules?.bids?.spades
              ? `Scores after ${done} round${done === 1 ? '' : 's'} · game to ${snap.rules.bids.spades.target}`
              : `Scores after ${done} of ${snap.rules?.rounds} rounds`}
        </h2>
        {done ? <ScoreSheet snap={snap} viewer={viewer} /> : <p>No round finished yet. Points come at the end of each round.</p>}
        <button type="button" className="btn primary-btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/** Who won. Bluff lists every finisher, the winner first. */
export const winnersOf = (snap: Snapshot): SeatId[] => {
  const all = snap.rules?.winners ?? [];
  return claimPattern(snap.def) ? all.slice(0, 1) : all;
};

/** "Asha wins!" */
export function winLine(snap: Snapshot, viewer: SeatId): string {
  const winners = winnersOf(snap);
  if (winners.includes(viewer)) return winners.length > 1 ? 'You share the win!' : 'You win!';
  return `${winners.map((s) => seatName(snap, viewer, s)).join(' and ')} ${winners.length > 1 ? 'share the win' : 'wins'}!`;
}

/** Game over: everyone by total (ties share a place), then the whole score sheet. */
export function FinalStandings({ snap, viewer }: { snap: Snapshot; viewer: SeatId }) {
  const order = [...players(snap)].sort((x, y) => total(snap, y) - total(snap, x));
  const place = (s: SeatId) => 1 + order.filter((o) => total(snap, o) > total(snap, s)).length;
  const winners = snap.rules?.winners ?? [];
  const page = useResultPage();
  useChart(barsOf(order.map((s) => ({ who: [{ seat: s, name: seatName(snap, viewer, s) }], value: `${total(snap, s)} pts` }))));
  return (
    <div className="jd-final" aria-label="Final standings">
      {/* The leaderboard page says it in its title. */}
      {!page && <p className="kt-result-you">{winLine(snap, viewer)}</p>}
      <ol className="standings-list">
        {order.map((s) => (
          <li key={s} className={winners.includes(s) ? 'first' : undefined}>
            <span className="place">{ordinal(place(s))}</span>
            {page && <Avatar name={page.names[s] ?? ''} seat={s} small />}
            <span className="who">{seatName(snap, viewer, s)}</span>
            <span className="tag">{total(snap, s)} pts</span>
          </li>
        ))}
      </ol>
      <ScoreSheet snap={snap} viewer={viewer} />
    </div>
  );
}

/** The room's turn timer. The screen isn't told its length, so the bar starts full when the turn does. */
export function TurnClock({ deadline }: { deadline: number }) {
  const [seconds] = useState(() => Math.max(1, Math.ceil((deadline - Date.now()) / 1000)));
  return <Countdown deadline={deadline} seconds={seconds} label={(n) => `${n}s left`} />;
}
