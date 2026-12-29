'use client';
import type { CafeGames } from '@cardtable/schema';
import { ALL_GAMES } from '@cardtable/templates';
import { type FormEvent, useEffect, useState } from 'react';
import { Switch } from '../admin/ContentAdmin';
import { GameArt } from '../home/Home';
import { refreshOffGames } from '../lobby/api';
import { usePrefs } from '../profile';
import { cafeApi } from './lib';
import { NoteLine, SaveBar, useAction, useUnsaved } from './parts';

const MAX_FEATURED = 12;

/** Which games guests see here, and which come first. Games that aren't open to everyone yet are left out. */
export function Games({ cafeId }: { cafeId: string }) {
  const [saved, setSaved] = useState<CafeGames | null>(null);
  const [draft, setDraft] = useState<CafeGames>({ hidden: [], featured: [] });
  const [search, setSearch] = useState('');
  const { busy, note, setNote, run } = useAction();
  const prefs = usePrefs();
  const load = () =>
    run(async () => {
      const g = await cafeApi<CafeGames>(cafeId, 'GET', '/games');
      setSaved(g);
      setDraft(g);
    });
  useEffect(() => {
    void refreshOffGames();
    void load();
  }, [cafeId]);
  const dirty = !!saved && JSON.stringify(saved) !== JSON.stringify(draft);
  useUnsaved(dirty);
  if (!saved)
    return note ? (
      <>
        <NoteLine note={note} />
        <button type="button" className="btn" onClick={() => void load()}>
          Try again
        </button>
      </>
    ) : (
      <p className="muted">Loading…</p>
    );

  const change = (d: CafeGames) => (setDraft(d), setNote(null));
  const { hidden, featured } = draft;
  const away = [...(prefs?.offGames ?? []), ...(prefs?.testingGames ?? [])];
  const games = ALL_GAMES.filter((g) => !away.includes(g.id));
  const name = (id: string) => ALL_GAMES.find((g) => g.id === id)?.name ?? id;
  const move = (i: number, by: number) => {
    const next = [...featured];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    change({ ...draft, featured: next });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const g = await cafeApi<CafeGames>(cafeId, 'PUT', '/games', draft);
      setSaved(g);
      setDraft(g);
      return 'Saved. Guests see it within a minute.';
    });
  };
  return (
    <form className="setup" onSubmit={submit}>
      <p className="lead">Every game is on until you switch it off. Pick up to {MAX_FEATURED} to show first.</p>
      <h2>Shown first</h2>
      {featured.length ? (
        <ol className="admin-items">
          {featured.map((id, i) => (
            <li key={id}>
              <span className="pc-grow">
                {i + 1}. {name(id)}
              </span>
              <button type="button" className="btn small" aria-label={`Move ${name(id)} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button type="button" className="btn small" aria-label={`Move ${name(id)} down`} disabled={i === featured.length - 1} onClick={() => move(i, 1)}>
                ↓
              </button>
              <button type="button" className="btn small" aria-label={`Stop showing ${name(id)} first`} onClick={() => change({ ...draft, featured: featured.filter((x) => x !== id) })}>
                ✕
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">None yet: games come in Card Table’s own order. Tap “Show first” on a game below.</p>
      )}
      <h2>All games</h2>
      <label className="admin-field">
        Search <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a game" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      </label>
      <ul className="admin-games">
        {games
          .filter((g) => g.name.toLowerCase().includes(search.trim().toLowerCase()))
          .map((g) => {
            const on = !hidden.includes(g.id);
            return (
              <li key={g.id} className={on ? undefined : 'off'}>
                <GameArt id={g.id} />
                <span className="admin-game">
                  <strong>{g.name}</strong>
                  {!on && <small>Guests don’t see it</small>}
                </span>
                {on && !featured.includes(g.id) && (
                  <button type="button" className="btn small" aria-label={`Show ${g.name} first`} disabled={featured.length >= MAX_FEATURED} onClick={() => change({ ...draft, featured: [...featured, g.id] })}>
                    Show first
                  </button>
                )}
                <Switch label={g.name} on={on} onChange={(v) => change(v ? { ...draft, hidden: hidden.filter((x) => x !== g.id) } : { hidden: [...hidden, g.id], featured: featured.filter((x) => x !== g.id) })} />
              </li>
            );
          })}
      </ul>
      <SaveBar note={note} busy={busy} disabled={!dirty} />
    </form>
  );
}
