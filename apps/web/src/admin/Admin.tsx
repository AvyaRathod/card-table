'use client';
import { ALL_GAMES, type GameId } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { GameArt } from '../home/Home';
import { type GameSetting, adminApi } from '../lobby/api';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** One switch per game. A game with no saved setting is on. Each tap saves straight away; a failed save flips back. */
export function Admin() {
  const [admin, setAdmin] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, GameSetting>>({});
  const [busy, setBusy] = useState<GameId | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    adminApi<{ admin: string; games: GameSetting[] }>('GET', '/games').then(
      (r) => (setAdmin(r.admin), setSettings(Object.fromEntries(r.games.map((g) => [g.gameId, g])))),
      (e: Error) => setNote({ ok: false, text: e.message }),
    );
  }, []);

  const toggle = async (id: GameId, name: string, enabled: boolean) => {
    setBusy(id);
    setNote(null);
    try {
      const saved = await adminApi<GameSetting>('PUT', `/games/${id}`, { enabled });
      setSettings((s) => ({ ...s, [id]: saved }));
      setNote({ ok: true, text: `${name} is ${enabled ? 'on' : 'off'}. Players see it within a minute.` });
    } catch (e) {
      setNote({ ok: false, text: `${name} was not changed: ${(e as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="admin">
      <header className="admin-head">
        <h1>Games</h1>
        {admin && (
          <p className="muted">
            Signed in as {admin} · <a href="/cdn-cgi/access/logout">Sign out</a>
          </p>
        )}
      </header>
      <p className="lead">Switch a game off to hide it from everyone. Games already being played carry on.</p>
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      {admin && (
        <ul className="admin-games">
          {ALL_GAMES.map((g) => {
            const s = settings[g.id];
            const on = s?.enabled ?? true;
            return (
              <li key={g.id} className={on ? undefined : 'off'}>
                <GameArt id={g.id} />
                <span className="admin-game">
                  <strong>{g.name}</strong>
                  <small>{s ? `${on ? 'On' : 'Off'} since ${when(s.updatedAt)} · ${s.updatedBy}` : 'On'}</small>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={g.name}
                  className="switch"
                  disabled={busy !== null}
                  onClick={() => void toggle(g.id, g.name, !on)}
                >
                  <span aria-hidden="true">{on ? 'On' : 'Off'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
