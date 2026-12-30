'use client';
import { nameOfGame, levelOf } from '@cardtable/templates';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { isSignedIn, signOut } from '../auth/auth';
import { Avatar } from '../avatar/Avatar';
import { ProfileSheet, ThemeRow } from '../home/Home';
import { type Me, me, userApi } from '../lobby/api';
import { clearAccountXp, setAccountXp, sync, useXp } from '../progress';
import { useProfile } from '../profile';
import { XpBar } from '../xp/XpBar';
import { trophies } from '../xp/trophies';

type Person = { id: string; name: string; xp: number };
export type ProfileData = {
  id: string;
  name: string;
  friendCode: string;
  xp: number;
  games: { gameId: string; played: number; wins: number; competitive: boolean }[];
  recent: { id: string; gameId: string; won: boolean | null; players: number; xp: number; playedAt: string }[];
  friends: Person[];
  incoming: Person[];
  outgoing: Person[];
  leaderboards: Record<string, { id: string; name: string; wins: number; played: number }[]>;
};

const gameName = (id: string) => nameOfGame(id) ?? id;
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const toSignIn = () => window.location.replace('/signin?next=/profile');

/** `/profile`: the signed-in player's level, trophies, games, friends' leaderboards and friends. */
export function ProfilePage() {
  const device = useProfile();
  const xp = useXp();
  const [p, setP] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  /** Partner cafes this account works for: the way to their pages. */
  const [cafes, setCafes] = useState<NonNullable<Me['cafes']>>([]);
  useEffect(() => void me().then((u) => setCafes(u?.cafes ?? [])), []);

  const load = useCallback(async () => {
    try {
      await sync(); // games played while signed out (or offline) first
      const data = await userApi<ProfileData>('GET', '/me/profile');
      setAccountXp(data.xp);
      setP(data);
      setError(null);
    } catch (e) {
      if (!isSignedIn()) return toSignIn();
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!isSignedIn()) return toSignIn();
    void load();
  }, [load]);

  // The name friends see is the one this phone uses at the table.
  const name = device?.name ?? '';
  useEffect(() => {
    if (p && name.trim() && name.trim() !== p.name) void userApi('PATCH', '/me/profile', { name }).then(() => setP((x) => x && { ...x, name: name.trim() }), () => {});
  }, [p, name]);

  const out = () => void signOut().then(() => (clearAccountXp(), window.location.replace('/')));

  if (!p)
    return (
      <main className="home">
        <a href="/" className="back-link">
          ← All games
        </a>
        {error ? <p role="alert">{error}</p> : <p className="muted">Loading your profile…</p>}
      </main>
    );

  const competitive = p.games.filter((g) => g.competitive);
  const list = trophies({ games: p.games, xp: p.xp, friends: p.friends.length });
  return (
    <main className="home profile-page">
      <a href="/" className="back-link">
        ← All games
      </a>
      <header className="profile-head">
        <Avatar name={name || p.name} />
        <div className="grow">
          <h1>{name || p.name || 'Player'}</h1>
          <p className="muted">Level {levelOf(xp ?? p.xp).level}</p>
        </div>
        <button type="button" className="btn small" onClick={() => setSettings(true)}>
          Settings
        </button>
      </header>

      {/* `form`: the same on/off switch as in the settings and the lobby. */}
      <div className="form">
        <ThemeRow />
      </div>

      {cafes.length > 0 && (
        <section aria-labelledby="work-title" className="profile-card">
          <h2 id="work-title">Your cafes</h2>
          {cafes.map((c) => (
            <p key={c.id} className="row">
              <strong className="grow">{c.name}</strong>
              {c.role === 'admin' && (
                <a className="btn small" href={`/partner#${c.id}`}>
                  Settings
                </a>
              )}
              <a className="btn small" href={`/staff?cafe=${c.id}`}>
                Tables
              </a>
            </p>
          ))}
        </section>
      )}

      <section aria-labelledby="xp-title" className="profile-card">
        <h2 id="xp-title">Experience</h2>
        <XpBar xp={xp ?? p.xp} />
        <p className="muted small-print">Every finished game earns XP, a win earns more, and more players earn a little extra.</p>
      </section>

      <section aria-labelledby="trophies-title" className="profile-card">
        <h2 id="trophies-title">
          Trophies <small className="muted">{list.filter((t) => t.earned).length} of {list.length}</small>
        </h2>
        <ul className="trophies">
          {list.map((t) => (
            <li key={t.id} className={t.earned ? 'earned' : undefined} aria-label={`${t.name}: ${t.about}. ${t.earned ? 'Earned' : `${t.have} of ${t.goal}`}`}>
              <span className="trophy-icon" aria-hidden="true">
                {t.icon}
              </span>
              <strong>{t.name}</strong>
              <small>{t.earned ? t.about : `${t.have} / ${t.goal}`}</small>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="games-title" className="profile-card">
        <h2 id="games-title">Games played</h2>
        {p.games.length ? (
          <>
            <ul className="game-counts">
              {p.games.map((g) => (
                <li key={g.gameId}>
                  <span>{gameName(g.gameId)}</span>
                  <span className="muted">
                    {g.played} played{g.competitive ? ` · ${g.wins} won` : ''}
                  </span>
                </li>
              ))}
            </ul>
            <h3>Recent</h3>
            <ul className="recent-games">
              {p.recent.slice(0, 10).map((r) => (
                <li key={r.id}>
                  <span>{gameName(r.gameId)}</span>
                  <span className="muted">
                    {r.won === null ? 'Finished' : r.won ? 'Won' : 'Lost'} · {when(r.playedAt)}
                  </span>
                  <span className="xp-gain">+{r.xp} XP</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="muted">No games yet. Finish one and it shows up here.</p>
        )}
      </section>

      {competitive.length > 0 && (
        <section aria-labelledby="boards-title" className="profile-card">
          <h2 id="boards-title">Leaderboards</h2>
          <p className="muted small-print">You and your friends, by wins.{p.friends.length ? '' : ' Add friends below to see them here.'}</p>
          {competitive.map((g) => (
            <Leaderboard key={g.gameId} gameId={g.gameId} rows={p.leaderboards[g.gameId] ?? []} me={p.id} />
          ))}
        </section>
      )}

      <Friends p={p} reload={load} />

      <p className="profile-foot">
        <button type="button" className="btn" onClick={out}>
          Sign out
        </button>
      </p>
      {settings && <ProfileSheet onClose={() => setSettings(false)} />}
    </main>
  );
}

function Leaderboard({ gameId, rows, me }: { gameId: string; rows: ProfileData['leaderboards'][string]; me: string }) {
  return (
    <table className="leaderboard">
      <caption>{gameName(gameId)}</caption>
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">Player</th>
          <th scope="col">Wins</th>
          <th scope="col">Played</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id} className={r.id === me ? 'me' : undefined}>
            <td>{i + 1}</td>
            <td>{r.id === me ? `${r.name} (you)` : r.name}</td>
            <td>{r.wins}</td>
            <td>{r.played}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Your code to share, add a friend by theirs, answer requests, and the friends you have. */
function Friends({ p, reload }: { p: ProfileData; reload: () => Promise<void> }) {
  const [code, setCode] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
      setNote({ ok: true, text: ok });
      await reload();
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      const r = await userApi<{ status: string }>('POST', '/me/friends', { code: code.trim() });
      setCode('');
      return r;
    }, 'Request sent. You become friends when they accept.');
  };
  const copy = () => void navigator.clipboard?.writeText(p.friendCode).then(() => setNote({ ok: true, text: 'Code copied.' }), () => {});
  return (
    <section aria-labelledby="friends-title" className="profile-card">
      <h2 id="friends-title">Friends</h2>
      <div className="friend-code">
        <span>
          Your friend code <strong className="code">{p.friendCode}</strong>
        </span>
        <button type="button" className="btn small" onClick={copy}>
          Copy
        </button>
      </div>
      <form className="friend-add" onSubmit={add}>
        <label className="grow">
          Add a friend by their code
          <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={10} autoCapitalize="characters" autoComplete="off" placeholder="e.g. 7D7D6CE2F9" required />
        </label>
        <button type="submit" className="btn primary-btn" disabled={busy}>
          Add
        </button>
      </form>
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      {p.incoming.length > 0 && (
        <>
          <h3>Requests</h3>
          <ul className="people">
            {p.incoming.map((f) => (
              <li key={f.id}>
                <Avatar name={f.name} small />
                <span className="grow">{f.name}</span>
                <button type="button" className="btn small primary-btn" disabled={busy} onClick={() => void act(() => userApi('POST', `/me/friends/${f.id}/accept`), `${f.name} is now your friend.`)}>
                  Accept
                </button>
                <button type="button" className="btn small" disabled={busy} onClick={() => void act(() => userApi('DELETE', `/me/friends/${f.id}`), 'Request declined.')}>
                  Decline
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {p.friends.length ? (
        <ul className="people">
          {p.friends.map((f) => (
            <li key={f.id}>
              <Avatar name={f.name} small />
              <span className="grow">
                {f.name} <small className="muted">Level {levelOf(f.xp).level}</small>
              </span>
              <button type="button" className="btn small" disabled={busy} onClick={() => void act(() => userApi('DELETE', `/me/friends/${f.id}`), `${f.name} removed.`)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No friends yet. Share your code, or add theirs.</p>
      )}
      {p.outgoing.length > 0 && (
        <>
          <h3>Waiting for them</h3>
          <ul className="people">
            {p.outgoing.map((f) => (
              <li key={f.id}>
                <Avatar name={f.name} small />
                <span className="grow">{f.name}</span>
                <button type="button" className="btn small" disabled={busy} onClick={() => void act(() => userApi('DELETE', `/me/friends/${f.id}`), 'Request cancelled.')}>
                  Cancel
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
