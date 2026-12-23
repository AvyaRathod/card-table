'use client';
import type { Night, SeatId } from '@cardtable/schema';
import { type FormEvent, useEffect, useState } from 'react';
import { track } from '../analytics';
import { getProfile, setName as saveName } from '../profile';
import { Confetti } from '../table/Confetti';
import { hueOf, initials } from '../table/model';
import { createNight } from './api';
import { saveSeat } from './db';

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
    <form className="form" onSubmit={submit}>
      <h1>Start a game night</h1>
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
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !name.trim()}>
        {busy ? 'One moment…' : 'Make the room'}
      </button>
    </form>
  );
}

/** Tonight's wins, most first; equal wins share a place. */
export function NightScores({ night, me, title = 'Tonight so far' }: { night: Night; me?: SeatId | null; title?: string }) {
  if (!night.games.length) return null;
  return (
    <section className="night-scores" aria-label={title}>
      <h3>
        {title} · {night.games.length} {night.games.length === 1 ? 'game' : 'games'}
      </h3>
      <ol>
        {night.scores.map((s) => (
          <li key={s.seat} className={s.seat === me ? 'me' : undefined}>
            <span className="night-place">{1 + night.scores.filter((x) => x.wins > s.wins).length}</span>
            <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(s.name) }}>
              {initials(s.name)}
            </span>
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

/** The host ended the night: the final leaderboard, on every phone. */
export function NightOver({ night, me }: { night: Night; me: SeatId | null }) {
  const top = night.scores[0]?.wins ?? 0;
  const champs = top ? night.scores.filter((s) => s.wins === top) : [];
  const nameOf = (seat: SeatId) => night.scores.find((s) => s.seat === seat)?.name ?? 'Someone';
  return (
    <main className="home night-over">
      {champs.length > 0 && <Confetti />}
      <span className="over-icon" aria-hidden="true">
        🏆
      </span>
      <h1>{champs.length === 1 ? `${champs[0]!.name} wins the night` : champs.length ? `${champs.map((c) => c.name).join(' and ')} share the night` : 'That’s the night'}</h1>
      {night.games.length ? (
        <>
          <NightScores night={night} me={me} title="Final leaderboard" />
          <section className="night-games" aria-label="Games played">
            <h2>Games played</h2>
            <ol>
              {night.games.map((g, i) => (
                <li key={i}>
                  <strong>{g.name}</strong>
                  <span>{g.winners.length ? `Won by ${g.winners.map(nameOf).join(', ')}` : 'No winner'}</span>
                </li>
              ))}
            </ol>
          </section>
        </>
      ) : (
        <p className="muted">No games were finished tonight.</p>
      )}
      <div className="over-buttons">
        <a className="btn primary-btn" href="/night">
          Start another game night
        </a>
        <a className="btn" href="/">
          Back to home
        </a>
      </div>
    </main>
  );
}
