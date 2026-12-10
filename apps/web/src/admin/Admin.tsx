'use client';
import { ALL_GAMES, type GameId } from '@cardtable/templates';
import { useCallback, useEffect, useState } from 'react';
import { GameArt } from '../home/Home';
import { type GameSetting, adminApi } from '../lobby/api';
import { isSignedIn, signIn as supabaseSignIn, signOut } from './auth';
import { ContentAdmin } from './ContentAdmin';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** One switch per game. A game with no saved setting is on. Each tap saves straight away; a failed save flips back. */
export function Admin() {
  const [admin, setAdmin] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, GameSetting>>({});
  const [busy, setBusy] = useState<GameId | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<'games' | 'content'>('games');
  const [signIn, setSignIn] = useState(false);

  const load = useCallback(() => {
    if (!isSignedIn()) return setSignIn(true);
    setSignIn(false);
    adminApi<{ admin: string; games: GameSetting[] }>('GET', '/games').then(
      (r) => (setNote(null), setAdmin(r.admin), setSettings(Object.fromEntries(r.games.map((g) => [g.gameId, g])))),
      (e: Error) => (setNote({ ok: false, text: e.message }), setSignIn(!isSignedIn())),
    );
  }, []);
  useEffect(load, [load]);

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
            <button type="button" className="link" onClick={() => void signOut().then(() => (setAdmin(null), setSettings({}), setNote(null), setSignIn(true)))}>
              Sign out
            </button>
          </p>
        )}
      </header>
      {signIn && <SignIn onSignedIn={load} refused={note?.text} />}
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
      {!signIn && tab === 'games' && note && (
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

/** Our own sign-in screen: email + password checked by Supabase; only ADMIN_EMAILS get past the server after that. */
function SignIn({ onSignedIn, refused }: { onSignedIn: () => void; refused?: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await supabaseSignIn(email.trim(), password);
      setPassword('');
      onSignedIn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="admin-signin" onSubmit={submit} aria-labelledby="admin-signin-title">
      <h2 id="admin-signin-title">Sign in</h2>
      <p className="muted">For Card Table admins only.</p>
      <label>
        Email
        <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Password
        <span className="admin-password">
          <input type={show ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="btn small" aria-pressed={show} onClick={() => setShow(!show)}>
            {show ? 'Hide' : 'Show'}
          </button>
        </span>
      </label>
      {(error ?? refused) && <p role="alert">{error ?? refused}</p>}
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
