'use client';
import type { RulesView, SeatId, Snapshot } from '@cardtable/schema';
import type { ResultProps } from '../games/registry';
import { seatName } from './model';
import { Standings } from './party';
import { Trump } from './Rounds';

type Whist = NonNullable<RulesView['whist']>;

/** German Whist: trump, and how many cards are left to win; then the score of the half that counts. */
export function WhistStrip({ snap, viewer, w }: { snap: Snapshot; viewer: SeatId; w: Whist }) {
  const left = (snap.zones.draw?.cards.length ?? 0) + (snap.zones.up?.cards.length ?? 0);
  return (
    <div className="kt-strip jd-strip" role="status" aria-label="Round">
      <span className="kt-item">
        Trump <Trump suit={snap.rules!.trump} />
      </span>
      {w.stage === 'collect' ? (
        <>
          <span className="kt-item">Cards to win: {left} left</span>
          <span className="kt-item kt-muted">Tricks don’t count yet</span>
        </>
      ) : (
        <span className="kt-item">
          Tricks:{' '}
          {snap.seats
            .filter((s) => s.plays)
            .map((s) => `${seatName(snap, viewer, s.id)} ${w.won[s.id] ?? 0}`)
            .join(' · ')}
        </span>
      )}
    </div>
  );
}

export function WhistStandings({ snap, viewer }: ResultProps) {
  const won = snap.rules?.whist?.won ?? {};
  const rows = snap.seats
    .filter((s) => s.plays)
    .map((s) => [s.id, won[s.id] ?? 0] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([s, n]) => [s, seatName(snap, viewer, s), `${n} trick${n === 1 ? '' : 's'}`] as const);
  return <Standings rows={rows} ranked />;
}
