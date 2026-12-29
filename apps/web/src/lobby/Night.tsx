'use client';
import type { Night, SeatId } from '@cardtable/schema';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { track } from '../analytics';
import { getProfile, setName as saveName } from '../profile';
import { Confetti } from '../table/Confetti';
import { hueOf, initials } from '../table/model';
import { createNight } from './api';
import { saveSeat } from './db';
import { AutoAccept } from './JoinRequests';

const wins = (n: number) => `${n} ${n === 1 ? 'win' : 'wins'}`;

/** `/night`: make the room first; the games are picked in it, one after another. */
export function NightSetup({ onCreated }: { onCreated: (code: string) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setName(getProfile().name), []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      saveName(name);
      const { code, gmToken } = await createNight(name.trim());
      await saveSeat({ code, name: name.trim(), token: gmToken });
      track('game_night_started');
      onCreated(code);
    } catch (err) {
      track('room_create_failed', { game_id: null, night: true });
      setError(`Could not make the room: ${(err as Error).message}`);
      setBusy(false);
    }
  };
  return (
    <form className="form setup" onSubmit={submit}>
      <span className="gn-moon" aria-hidden="true">
        🌙
      </span>
      <h1>Start a game night</h1>
      <p className="gn-lead">One room, as many games as you like.</p>
      <ol className="night-steps">
        <li>
          <strong>Make the room.</strong> Friends join once, with one code.
        </li>
        <li>
          <strong>Play game after game.</strong> You pick each one, or let us pick at random.
        </li>
        <li>
          <strong>End the night.</strong> Everyone sees who won the most.
        </li>
      </ol>
      <label>
        Your name
        <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
      </label>
      <AutoAccept />
      <div className="start-bar">
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || !name.trim()}>
          {busy ? 'One moment…' : 'Make the room'}
        </button>
      </div>
    </form>
  );
}

const Avatar = ({ name }: { name: string }) => (
  <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(name) }}>
    {initials(name)}
  </span>
);
/** Equal wins share a place. */
const placeIn = (night: Night, wins: number) => 1 + night.scores.filter((x) => x.wins > wins).length;
const nameIn = (night: Night, seat: SeatId) => night.scores.find((s) => s.seat === seat)?.name ?? 'Someone';

/** Tonight's wins, most first; equal wins share a place. */
export function NightScores({ night, me, title = 'Tonight so far' }: { night: Night; me?: SeatId | null; title?: string }) {
  if (!night.games.length) return null;
  const most = Math.max(1, ...night.scores.map((s) => s.wins));
  return (
    <section className="night-scores" aria-label={title}>
      <h3>
        {title} · {night.games.length} {night.games.length === 1 ? 'game' : 'games'}
      </h3>
      <ol>
        {night.scores.map((s) => (
          <li key={s.seat} className={[s.seat === me && 'me', s.wins > 0 && s.wins === night.scores[0]!.wins && 'top'].filter(Boolean).join(' ') || undefined} style={{ ['--part' as string]: s.wins / most }}>
            <span className="night-place">{placeIn(night, s.wins)}</span>
            <Avatar name={s.name} />
            <span className="night-name">
              {s.name}
              {s.seat === me && ' (you)'}
            </span>
            <strong>{wins(s.wins)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The games so far, in order, with who won each. */
export function NightGames({ night, title = 'Played so far' }: { night: Night; title?: string }) {
  if (!night.games.length) return null;
  return (
    <section className="night-games" aria-label={title}>
      <h2>{title}</h2>
      <ol>
        {night.games.map((g, i) => (
          <li key={i}>
            <strong>{g.name}</strong>
            <span>{g.winners.length ? `Won by ${g.winners.map((w) => nameIn(night, w)).join(', ')}` : 'No winner'}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What stood out, read from the results alone: a streak, a close race, someone who won their first and last. At most three. */
export function nightMoments(night: Night): { icon: string; text: string }[] {
  const { games, scores } = night;
  const out: { icon: string; text: string }[] = [];
  let best: { seat: SeatId; n: number } | null = null;
  for (const { seat } of scores) {
    let run = 0;
    for (const g of games) {
      run = g.winners.includes(seat) ? run + 1 : 0;
      if (run > 1 && run > (best?.n ?? 1)) best = { seat, n: run };
    }
  }
  if (best) out.push({ icon: '🔥', text: `${nameIn(night, best.seat)} won ${best.n} in a row` });
  const [a, b] = scores;
  if (games.length > 1 && a && b && a.wins > 0 && a.wins - b.wins === 1) out.push({ icon: '⚖️', text: `One win decided it: ${a.wins} to ${b.wins}` });
  const last = games.at(-1);
  if (games.length > 1 && last?.winners.length === 1) out.push({ icon: '🎬', text: `${nameIn(night, last.winners[0]!)} took the last game, ${last.name}` });
  const winners = scores.filter((s) => s.wins > 0).length;
  if (games.length > 2 && winners === scores.length) out.push({ icon: '🤝', text: 'Everyone won at least one' });
  return out.slice(0, 3);
}

/** The top three on their steps: 2nd, 1st, 3rd. Ties stand on the same height; a longer list follows below. */
function Podium({ night, me }: { night: Night; me: SeatId | null }) {
  const top = night.scores.slice(0, 3);
  return (
    <ol className="gn-podium" aria-label="Podium">
      {top.map((s, i) => {
        const place = placeIn(night, s.wins);
        return (
          <li key={s.seat} className={`p${place}`} style={{ order: [1, 0, 2][i], ['--i' as string]: top.length - 1 - i }}>
            <Avatar name={s.name} />
            <strong>
              {s.name}
              {s.seat === me && ' (you)'}
            </strong>
            <span className="gn-step">
              <b>{place}</b>
              <small>{wins(s.wins)}</small>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The host ended the night: who won it, on every phone. */
export function NightOver({ night, me }: { night: Night; me: SeatId | null }) {
  const top = night.scores[0]?.wins ?? 0;
  const champs = top ? night.scores.filter((s) => s.wins === top) : [];
  const title = champs.length === 1 ? `${champs[0]!.name} wins the night` : champs.length ? `${champs.map((c) => c.name).join(' and ')} share the night` : 'That’s the night';
  const moments = nightMoments(night);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const share = async () => {
    const text = [`🏆 ${title}!`, ...night.scores.map((s) => `${placeIn(night, s.wins)}. ${s.name}: ${wins(s.wins)}`), `Played: ${night.games.map((g) => g.name).join(', ')}`].join('\n');
    try {
      if ('share' in navigator) return await navigator.share({ title: 'Our game night', text });
      await (navigator as Navigator).clipboard.writeText(text);
      setCopied(true);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      // Closed the share sheet, or the clipboard is blocked: the results are still on screen.
    }
  };
  return (
    <main className="home gn night-over">
      {champs.length > 0 && <Confetti />}
      <span className="over-icon" aria-hidden="true">
        {champs.length ? '🏆' : '🌙'}
      </span>
      <h1>{title}</h1>
      {night.games.length ? (
        <>
          <p className="gn-lead">
            {night.games.length} {night.games.length === 1 ? 'game' : 'games'} · {night.scores.length} {night.scores.length === 1 ? 'player' : 'players'}
          </p>
          {champs.length > 0 && night.scores.length > 1 && <Podium night={night} me={me} />}
          {moments.length > 0 && (
            <section className="gn-moments" aria-label="Moments">
              <h2>Moments</h2>
              <ul>
                {moments.map((m) => (
                  <li key={m.text}>
                    <span aria-hidden="true">{m.icon}</span> {m.text}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(night.scores.length > 3 || !champs.length) && <NightScores night={night} me={me} title="Final leaderboard" />}
          <NightGames night={night} title="Games played" />
        </>
      ) : (
        <p className="gn-lead">No games were finished tonight.</p>
      )}
      <div className="gn-foot">
        {night.games.length > 0 && (
          <button type="button" className="btn primary-btn" onClick={() => void share()} aria-live="polite">
            {copied ? 'Copied ✓' : 'Share results'}
          </button>
        )}
        <a className={`btn${night.games.length ? '' : ' primary-btn'}`} href="/night">
          Start another game night
        </a>
        <a className="gn-link" href="/">
          Back to home
        </a>
      </div>
    </main>
  );
}
