'use client';
import { ALL_GAMES, type GameId } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { GameArt } from '../home/Home';
import { type GameSetting, type Stage, type Stats, adminApi } from '../lobby/api';
import { isSignedIn, signOut } from '../auth/auth';
import { Cafes } from './Cafes';
import { ContentAdmin } from './ContentAdmin';
import { GoLive } from './GoLive';
import { Inbox } from './Inbox';
import { Overview } from './Overview';
import { type Section, Shell } from '../work/Shell';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

type Tab = 'overview' | 'games' | 'golive' | 'content' | 'cafes' | 'inbox';
const SECTIONS: Section<Tab>[] = [
  { title: 'Card Table', items: [['overview', 'Overview'], ['cafes', 'Cafes'], ['inbox', 'Inbox']] },
  { title: 'Games', items: [['games', 'Games'], ['golive', 'Go live'], ['content', 'Question packs']] },
];
const STAGES: { stage: Stage; label: string; now: string }[] = [
  { stage: 'live', label: 'Rolled out', now: 'rolled out: everyone can play it' },
  { stage: 'testing', label: 'Testing', now: 'in testing: only admins see it' },
  { stage: 'off', label: 'Off', now: 'off: nobody can start it' },
];
const plural = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

/** What was played, where each game is (rolled out, testing, off) and the content. A tap on a game saves straight away. */
export function Admin() {
  const [admin, setAdmin] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, GameSetting>>({});
  const [busy, setBusy] = useState<GameId | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [stats, setStats] = useState<Stats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

  // Signed out (or the session ran out): the one sign-in page brings admins back here.
  const toSignIn = () => window.location.replace('/signin?next=/admin');
  useEffect(() => {
    if (!isSignedIn()) return toSignIn();
    adminApi<{ admin: string; games: GameSetting[] }>('GET', '/games').then(
      (r) => (setAdmin(r.admin), setSettings(Object.fromEntries(r.games.map((g) => [g.gameId, g])))),
      (e: Error) => (isSignedIn() ? setNote({ ok: false, text: e.message }) : toSignIn()),
    );
  }, []);
  useEffect(() => {
    if (admin) adminApi<Stats>('GET', '/stats').then(setStats, (e: Error) => setStatsError(e.message));
  }, [admin]);

  const move = async (id: GameId, name: string, stage: Stage) => {
    setBusy(id);
    setNote(null);
    try {
      const saved = await adminApi<GameSetting>('PUT', `/games/${id}`, { stage });
      setSettings((s) => ({ ...s, [id]: saved }));
      setNote({ ok: true, text: `${name} is now ${STAGES.find((s) => s.stage === stage)!.now}. Phones pick it up within a minute.` });
    } catch (e) {
      setNote({ ok: false, text: `${name} was not changed: ${(e as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const open = (t: Tab) => (setTab(t), setNote(null));
  const foot = (
    <>
      <a href="/">← All games</a>
      {admin && <small>Signed in as {admin}</small>}
      <button type="button" className="link" onClick={() => void signOut().then(toSignIn)}>
        Sign out
      </button>
    </>
  );
  return (
    <Shell name="Card Table" label="Admin" sections={admin ? SECTIONS : []} at={tab} onPick={open} foot={foot}>
      {!admin && note && (
        <p>
          <button type="button" className="btn" onClick={() => void signOut().then(toSignIn)}>
            Sign in with another account
          </button>
        </p>
      )}
      {admin && tab === 'overview' && (stats ? <Overview stats={stats} /> : statsError ? <p role="alert">The counts did not load: {statsError}</p> : <p className="muted">Loading…</p>)}
      {admin && tab === 'cafes' && <Cafes />}
      {admin && tab === 'inbox' && <Inbox />}
      {admin && tab === 'content' && (
        <>
          <p className="lead">The packs the question-and-answer games play. Changes reach new games within a minute; games already being played carry on.</p>
          <ContentAdmin />
        </>
      )}
      {admin && tab === 'games' && <p className="lead">Rolled out: everyone can play it. Testing: only admins see it and can host it, and friends join with the room’s link. Off: nobody can start it. Games already being played carry on.</p>}
      {note && tab !== 'content' && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      {admin && tab === 'golive' && <GoLive settings={settings} busy={busy !== null} onLive={(id, name) => void move(id, name, 'live')} />}
      {admin && tab === 'games' && (
        <ul className="admin-games">
          {ALL_GAMES.map((g) => {
            const s = settings[g.id];
            const stage = s?.stage ?? 'live';
            const n = stats?.all.games.find((x) => x.gameId === g.id);
            return (
              <li key={g.id} className={stage === 'off' ? 'off' : undefined}>
                <GameArt id={g.id} />
                <span className="admin-game">
                  <strong>{g.name}</strong>
                  {!g.online ? <small>One phone only: not counted here</small> : stats && <small>{n ? `${plural(n.games, 'game')} · ${plural(n.rounds, 'round')} · ${plural(n.players, 'player')}` : 'Not played yet'}</small>}
                  {s && <small>{`Changed ${when(s.updatedAt)} · ${s.updatedBy}`}</small>}
                </span>
                <span className="admin-stage" role="group" aria-label={g.name}>
                  {STAGES.map((x) => (
                    <button key={x.stage} type="button" aria-pressed={stage === x.stage} disabled={busy !== null} onClick={() => stage !== x.stage && void move(g.id, g.name, x.stage)}>
                      {x.label}
                    </button>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}

