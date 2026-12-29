'use client';
// Solitaire versus: make a challenge, share the link, play the same deal whenever you like, then compare.
// `/versus` = make one; `/versus#CODE` = that challenge (start, play, wait, leaderboard).
import { engine, seededRng } from '@cardtable/engine';
import { Klondike } from '@cardtable/rules';
import type { Seat, VersusSummary, VersusView } from '@cardtable/schema';
import { SOLITAIRE_LEVELS, type SolitaireLevel, gameById, resolveGame } from '@cardtable/templates';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { track } from '../analytics';
import { sendTable } from '../cafe/seat';
import type { LocalControls } from '../games/registry';
import { InProcessTransport } from '../net/inProcess';
import { getProfile, setName as saveName } from '../profile';
import { dealSeed } from '../solitaire/deal';
import { LiveTable } from '../table/LiveTable';
import { useRoom } from '../table/useRoom';
import { createChallenge, submitResult, viewChallenge } from './api';
import { type Local, codes, read, write } from './store';

const POLL_MS = 10_000;
const LEVELS = Object.keys(SOLITAIRE_LEVELS) as SolitaireLevel[];
const version = () => gameById('klondike').version;
const newPlayer = () => crypto.randomUUID();

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function definition(level: SolitaireLevel, name: string) {
  const r = resolveGame('klondike', { level }, 'local');
  if (!r.ok) throw new Error(r.error);
  return { def: r.def, seats: [{ id: 's1', name, role: 'gm', plays: true }] satisfies Seat[] };
}

export function Versus() {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    const onHash = () => setCode(location.hash.slice(1).toUpperCase());
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  if (code === null) return <main className="loading">Loading…</main>;
  return code ? <Challenge key={code} code={code} /> : <Create />;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main className="home versus" data-skin="solitaire">
      <a href="/" className="back-link">
        ← All games
      </a>
      {children}
    </main>
  );
}

function Create() {
  const [name, setName] = useState('');
  const [level, setLevel] = useState<SolitaireLevel>('easy');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mine, setMine] = useState<string[]>([]);
  useEffect(() => {
    setName(getProfile().name);
    setMine(codes());
  }, []);

  const make = async (e: FormEvent) => {
    e.preventDefault();
    const who = name.trim();
    if (!who) return setError('Add your name, so your friend knows who they are playing.');
    setBusy(true);
    setError(null);
    try {
      saveName(who);
      const { def, seats } = definition(level, who);
      const player = newPlayer();
      const { code } = await createChallenge({ seed: dealSeed(def, seats), level, version: version(), name: who, player });
      write(code, { player, name: who });
      track('versus_created', { level });
      location.hash = code;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Page>
      <h1>Solitaire versus</h1>
      <p className="muted">You and your friend get the same deal. Each plays on their own phone, whenever they like. Scores show once you have finished.</p>
      <form className="form" onSubmit={make}>
        <label>
          Your name
          <input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
        </label>
        <fieldset>
          <legend>Level</legend>
          {LEVELS.map((l) => (
            <label key={l} className="bot-level">
              <input type="radio" name="level" checked={level === l} onChange={() => setLevel(l)} />
              <span>
                <strong>{SOLITAIRE_LEVELS[l].name}</strong> <small>{SOLITAIRE_LEVELS[l].about}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Dealing…' : 'Create challenge'}
        </button>
      </form>
      {mine.length > 0 && (
        <section>
          <h2>Your challenges</h2>
          <ul>
            {mine.map((c) => (
              <li key={c}>
                <a href={`/versus#${c}`}>Challenge {c}</a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function Share({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = `${location.origin}/versus#${code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Beat my Solitaire', url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
      }
      track('invite_link_shared', { method: 'versus' });
    } catch {} // closed the share sheet
  };
  return (
    <>
      <button type="button" className="secondary" onClick={() => void share()} aria-live="polite">
        {copied ? 'Link copied ✓' : 'Send the link to a friend'}
      </button>
      <p className="muted versus-link">
        {typeof location === 'object' ? location.host : ''}/versus#{code}
      </p>
    </>
  );
}

function Challenge({ code }: { code: string }) {
  const [local, setLocal] = useState<Local | null>(() => read(code));
  const [view, setView] = useState<VersusView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [playing, setPlaying] = useState(false);
  /** This phone's id here: kept once a game starts. */
  const [player] = useState(() => local?.player ?? newPlayer());
  const keep = (next: Local) => {
    write(code, next);
    setLocal(next);
  };
  useEffect(() => setName(local?.name ?? getProfile().name), []);

  /** Send a result that has not arrived, else just look. */
  const refresh = async () => {
    try {
      const l = read(code);
      let v = await viewChallenge(code, player);
      if (l?.result && !v.results) v = await submitResult(code, player, l.name, l.result);
      setView(v);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // Also while waiting: the other result appears by itself.
  useEffect(() => {
    if (playing) return;
    void refresh();
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [playing]);

  const finish = (result: VersusSummary) => {
    const l = read(code)!;
    const { saved: _, ...rest } = l;
    keep({ ...rest, result });
    setPlaying(false);
    track('versus_finished', { won: result.won });
  };

  if (playing && view) return <Board code={code} view={view} onFinish={finish} />;

  // A finished game that hasn't arrived is never offered again: send it first.
  if (!view || (local?.result && !view.results))
    return (
      <Page>
        <h1>Solitaire versus</h1>
        {error ? <p role="alert">{error}</p> : <p>{local?.result ? 'Sending your result…' : 'Loading…'}</p>}
        {local?.result && <p>Your result is saved on this phone: {local.result.home} of 52 cards home in {clock(local.result.seconds)}. It is sent as soon as the server answers.</p>}
      </Page>
    );

  const level = SOLITAIRE_LEVELS[view.level].name;
  if (view.results) {
    const alone = view.results.length === 1;
    return (
      <Page>
        <h1>{alone ? 'Waiting for your friend' : 'Leaderboard'}</h1>
        <p className="muted">
          {level} deal{alone ? '. You’ll see how you did against them when they finish. You can close this and come back with the same link.' : ''}
        </p>
        <ol className="versus-board">
          {view.results.map((r, i) => (
            <li key={i} className={r.you ? 'you' : undefined}>
              <strong>
                {alone ? '' : `${i + 1}. `}
                {r.name}
                {r.you ? ' (you)' : ''}
              </strong>
              <span>{r.won ? 'Won' : `${r.home} of 52 cards home`}</span>
              <small>
                {clock(r.seconds)} · {r.moves} move{r.moves === 1 ? '' : 's'} · {r.undos} undo{r.undos === 1 ? '' : 's'}
              </small>
            </li>
          ))}
        </ol>
        <Share code={code} />
        <a href="/versus" className="back-link">
          New challenge
        </a>
      </Page>
    );
  }

  const stale = view.version !== version();
  const begin = () => {
    const who = name.trim();
    if (!who) return setError('Add your name first.');
    saveName(who);
    keep({ ...local, player, name: who, startedAt: local?.startedAt ?? Date.now() });
    setPlaying(true);
  };
  return (
    <Page>
      <h1>{view.creator ? 'Your challenge is ready' : `${view.from} challenges you`}</h1>
      <p className="muted">
        Solitaire, {level}. The same deal for everyone.
        {!view.creator && view.finished > 0 ? ' Their score shows when you finish.' : ''}
      </p>
      {view.creator && !local?.startedAt && <Share code={code} />}
      {!view.creator && !local?.startedAt && (
        <label className="form">
          Your name
          <input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
        </label>
      )}
      {stale ? (
        <p role="alert">This deal was made with another version of the game. Reload the page, or make a new challenge.</p>
      ) : (
        <>
          <p>{local?.startedAt ? 'Your game is in progress, and the timer is running.' : 'The timer starts when you tap Start, and you only get one go.'}</p>
          <button type="button" className="primary" onClick={begin}>
            {local?.startedAt ? 'Continue my game' : 'Start my game'}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Page>
  );
}

/** The game itself: the Solitaire screen on the challenge's deal, saved after every move. */
function Board({ code, view, onFinish }: { code: string; view: VersusView; onFinish: (r: VersusSummary) => void }) {
  const router = useRouter();
  const [transport] = useState(() => {
    const l = read(code)!;
    if (l.saved) return InProcessTransport.restore(engine, l.saved);
    const { def, seats } = definition(view.level, l.name);
    return new InProcessTransport(engine, def, seats, seededRng(view.seed));
  });
  const room = useRoom(transport, engine);
  const [now, setNow] = useState(Date.now);
  const startedAt = read(code)?.startedAt ?? now;
  useEffect(() => {
    transport.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
    const save = () => write(code, { ...read(code)!, saved: transport.save() });
    save();
    transport.onChange = save;
    sendTable({ type: 'solo', game: 'klondike' }); // at a cafe's table: counts as play
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      sendTable({ type: 'solo', game: null });
      transport.close();
    };
  }, []);

  const k = room.snapshot?.rules?.klondike;
  const finish = () => {
    if (!k) return;
    const home = Klondike.FOUNDATIONS.reduce((n, f) => n + (room.snapshot!.zones[f]?.cards.length ?? 0), 0);
    onFinish({ won: k.won, moves: k.moves, undos: read(code)?.undos ?? 0, seconds: Math.round((Date.now() - startedAt) / 1000), home });
  };
  useEffect(() => {
    if (k?.won) finish();
  }, [k?.won]);

  const controls: LocalControls = {
    undoCount: transport.undoCount,
    undo: (n) => {
      const l = read(code)!;
      write(code, { ...l, undos: (l.undos ?? 0) + Math.min(n, transport.undoCount) });
      transport.undo(n);
    },
    restart: () => {},
    newGame: () => {},
    home: () => router.push('/'),
    versus: { finish },
  };
  return (
    <main className="play versus-play" data-skin="solitaire">
      <p className="versus-timer" role="timer">
        Versus · {clock(Math.max(0, Math.round((now - startedAt) / 1000)))}
      </p>
      <LiveTable room={room} local={controls} />
    </main>
  );
}
