'use client';
import { findGame } from '@cardtable/templates';
import { useState } from 'react';
import type { Period, Stats } from '../lobby/api';

const POSTHOG = 'https://us.posthog.com/project/811191/dashboard/2494685';
const PERIODS: [Period, string][] = [
  ['week', 'Last 7 days'],
  ['month', 'Last 30 days'],
  ['all', 'All time'],
];
const n = (x: number) => x.toLocaleString();

/** What was played in online rooms, in total and by game, and the way to PostHog for everything else. */
export function Overview({ stats }: { stats: Stats }) {
  const [period, setPeriod] = useState<Period>('week');
  const { accounts, games } = stats[period];
  const sum = (k: 'games' | 'rounds' | 'players') => games.reduce((t, g) => t + g[k], 0);
  return (
    <>
      <div className="admin-periods" role="group" aria-label="Period">
        {PERIODS.map(([p, label]) => (
          <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}>
            {label}
          </button>
        ))}
      </div>
      <dl className="admin-tiles">
        {(
          [
            ['Games started', sum('games')],
            ['Rounds', sum('rounds')],
            ['Players', sum('players')],
            [period === 'all' ? 'Accounts' : 'New accounts', accounts],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{n(value)}</dd>
          </div>
        ))}
      </dl>
      <a className="btn primary-btn admin-posthog" href={POSTHOG} target="_blank" rel="noreferrer">
        Open PostHog for visits, funnels and errors ↗
      </a>
      {games.length === 0 ? (
        <p className="muted">No online games in this time.</p>
      ) : (
        <table className="admin-table">
          <caption>By game, most played first</caption>
          <thead>
            <tr>
              <th scope="col">Game</th>
              <th scope="col">Games</th>
              <th scope="col">Finished</th>
              <th scope="col">Rounds</th>
              <th scope="col">Players</th>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.gameId}>
                <th scope="row">{findGame(g.gameId)?.game.name ?? g.gameId}</th>
                <td>{n(g.games)}</td>
                <td>{n(g.finished)}</td>
                <td>{n(g.rounds)}</td>
                <td>{n(g.players)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted">
        Counts online rooms only. Games on one phone (pass and play, Solitaire) are in PostHog. Someone who plays three games counts as three players. A game without
        rounds counts as one round.
      </p>
    </>
  );
}
