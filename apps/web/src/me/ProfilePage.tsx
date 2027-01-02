'use client';
import { nameOfGame, levelOf } from '@cardtable/templates';
import QRCode from 'qrcode';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { isSignedIn, signOut } from '../auth/auth';
import { Avatar } from '../avatar/Avatar';
import { ProfileSheet, ThemeRow } from '../home/Home';
import { useDismiss } from '../dismiss';
import { type Me, me, userApi } from '../lobby/api';
import { clearAccountXp, setAccountXp, sync, useXp } from '../progress';
import { useProfile } from '../profile';
import { backdrop } from '../table/backdrop';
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

/** `/profile`: the signed-in player's level, trophies, games and friends' leaderboards; friends and settings open from the top. */
export function ProfilePage() {
  const device = useProfile();
  const xp = useXp();
  const [p, setP] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'friends' | 'settings' | null>(null);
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
        <button type="button" className="btn icon-btn" onClick={() => setSheet('friends')} aria-label={p.incoming.length ? `Friends, ${p.incoming.length} waiting for your answer` : 'Friends'}>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
            <path d="M1.5 11h6M4.5 8v6M19 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM9 20c0-3.6 2.7-5.5 6.5-5.5S22 16.4 22 20" />
          </svg>
          {p.incoming.length > 0 && <span className="friend-count">{p.incoming.length}</span>}
        </button>
        <button type="button" className="btn icon-btn" onClick={() => setSheet('settings')} aria-label="Settings">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
            <path strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM10.3 2.5h3.4l.6 2.7 1.9 1.1 2.6-.8 1.7 2.9-2 1.9v3.4l2 1.9-1.7 2.9-2.6-.8-1.9 1.1-.6 2.7h-3.4l-.6-2.7-1.9-1.1-2.6.8-1.7-2.9 2-1.9v-3.4l-2-1.9 1.7-2.9 2.6.8 1.9-1.1Z" />
          </svg>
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
          <p className="muted small-print">You and your friends, by wins.{p.friends.length ? '' : ' Add friends to see them here.'}</p>
          {competitive.map((g) => (
            <Leaderboard key={g.gameId} gameId={g.gameId} rows={p.leaderboards[g.gameId] ?? []} me={p.id} />
          ))}
        </section>
      )}

      <p className="profile-foot">
        <button type="button" className="btn" onClick={out}>
          Sign out
        </button>
      </p>
      {sheet === 'friends' && <Friends p={p} reload={load} onClose={() => setSheet(null)} />}
      {sheet === 'settings' && <ProfileSheet onClose={() => setSheet(null)} />}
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

/** Your QR to scan, your code to share, add a friend by theirs, answer requests, and the friends you have. */
function Friends({ p, reload, onClose }: { p: ProfileData; reload: () => Promise<void>; onClose: () => void }) {
  useDismiss(onClose);
  const [code, setCode] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<{ link: string; svg: string } | null>(null);
  const count = p.friends.length;
  // Asked again every few seconds while it is on show: that keeps the QR working, and shows a friend who just scanned it.
  useEffect(() => {
    let gone = false;
    const ask = async () => {
      if (document.hidden) return;
      const r = await userApi<{ token: string; friends: number }>('POST', '/me/friends/qr').catch(() => null);
      if (!r || gone) return;
      const link = `${window.location.origin}/friend#${r.token}`;
      const svg = await QRCode.toString(link, { type: 'svg', margin: 1 });
      if (gone) return;
      setQr((q) => (q?.link === link ? q : { link, svg }));
      if (r.friends > count) setNote({ ok: true, text: 'You have a new friend.' });
      if (r.friends !== count) void reload();
    };
    void ask();
    const timer = setInterval(() => void ask(), 4000);
    return () => ((gone = true), clearInterval(timer));
  }, [count, reload]);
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
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <section role="dialog" aria-modal="true" aria-labelledby="friends-title" className="sheet friends-sheet">
        <header className="sheet-head">
          <h2 id="friends-title">Friends</h2>
          <button type="button" className="btn small" onClick={onClose}>
            Close
          </button>
        </header>
        {qr && (
          <div className="friend-qr">
            <img className="qr" alt="Your friend QR code" src={`data:image/svg+xml;utf8,${encodeURIComponent(qr.svg)}`} />
            <p>Your friend points their phone’s camera here, and you’re friends.</p>
          </div>
        )}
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
          <p className="muted">No friends yet. Let someone scan your QR, or share your code.</p>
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
    </div>
  );
}
