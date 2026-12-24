'use client';
import { useEffect, useState } from 'react';
import { adminApi } from '../lobby/api';

type Enquiry = { id: number; venue: string; name: string; area: string; contact: string; note: string; createdAt: string };
type GameRequest = { id: number; game: string; players: string; how: string; email: string; createdAt: string };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The same game however it was typed ("Carrom ", "carrom"), the most asked for first. */
export function byGame(list: readonly GameRequest[]): GameRequest[][] {
  const groups = new Map<string, GameRequest[]>();
  for (const r of list) {
    const key = r.game.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') || r.game;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

/** What came in through the marketing site: games players ask for (/about) and venues that want a game night (/venues). */
export function Inbox() {
  const [box, setBox] = useState<{ venues: Enquiry[]; games: GameRequest[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminApi<{ venues: Enquiry[]; games: GameRequest[] }>('GET', '/inbox').then(setBox, (e: Error) => setError(e.message));
  }, []);
  if (error) return <p role="alert">The inbox did not load: {error}</p>;
  if (!box) return <p className="muted">Loading…</p>;
  return (
    <>
      <h2>Venues</h2>
      {!box.venues.length && <p className="muted">No venue has written in yet.</p>}
      <ul className="admin-inbox">
        {box.venues.map((v) => (
          <li key={v.id}>
            <strong>{v.venue}</strong> <small className="muted">{v.area}</small>
            <p>
              {v.name} · {v.contact}
            </p>
            {v.note && <p>{v.note}</p>}
            <small className="muted">{when(v.createdAt)}</small>
          </li>
        ))}
      </ul>
      <h2>Games people ask for</h2>
      {!box.games.length && <p className="muted">Nobody has asked for a game yet.</p>}
      <ul className="admin-inbox">
        {byGame(box.games).map((g) => (
          <li key={g[0]!.id}>
            <strong>{g[0]!.game}</strong> <small className="muted">asked for {g.length === 1 ? 'once' : `${g.length} times`}</small>
            {g.map((r) => (
              <div key={r.id}>
                {r.how && <p>{r.how}</p>}
                <small className="muted">{[when(r.createdAt), r.players && `${r.players} players`, r.email].filter(Boolean).join(' · ')}</small>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}
