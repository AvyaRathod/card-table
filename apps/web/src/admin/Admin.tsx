'use client';
import { ALL_GAMES, type GameId } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { GameArt } from '../home/Home';
import { type GameSetting, adminApi } from '../lobby/api';
import { isSignedIn, signOut } from '../auth/auth';
import { ContentAdmin } from './ContentAdmin';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** One switch per game. A game with no saved setting is on. Each tap saves straight away; a failed save flips back. */
export function Admin() {
  const [admin, setAdmin] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, GameSetting>>({});
  const [busy, setBusy] = useState<GameId | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<'games' | 'content'>('games');

  // Signed out (or the session ran out): the one sign-in page brings admins back here.
  const toSignIn = () => window.location.replace('/signin?next=/admin');
  useEffect(() => {
    if (!isSignedIn()) return toSignIn();
    adminApi<{ admin: string; games: GameSetting[] }>('GET', '/games').then(
      (r) => (setAdmin(r.admin), setSettings(Object.fromEntries(r.games.map((g) => [g.gameId, g])))),
      (e: Error) => (isSignedIn() ? setNote({ ok: false, text: e.message }) : toSignIn()),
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
        <h1>Admin</h1>
        {admin && (
          <p className="muted">
            Signed in as {admin} ·{' '}
            <button type="button" className="link" onClick={() => void signOut().then(toSignIn)}>
              Sign out
            </button>
          </p>
        )}
      </header>
      {!admin && note && (
        <p>
          <button type="button" className="btn" onClick={() => void signOut().then(toSignIn)}>
            Sign in with another account
          </button>
        </p>
      )}
      {admin && (
        <div className="admin-tabs" role="tablist" aria-label="Admin">
          <button type="button" role="tab" aria-selected={tab === 'games'} onClick={() => setTab('games')}>
            Games
          </button>
          <button type="button" role="tab" aria-selected={tab === 'content'} onClick={() => (setTab('content'), setNote(null))}>
            Questions &amp; answers
          </button>
        </div>
      )}
      {admin && tab === 'content' && (
        <>
          <p className="lead">The packs the question-and-answer games play. Changes reach new games within a minute; games already being played carry on.</p>
          <ContentAdmin />
        </>
      )}
      {admin && tab === 'games' && <p className="lead">Switch a game off to hide it from everyone. Games already being played carry on.</p>}
      {tab === 'games' && note && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      {admin && tab === 'games' && (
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

