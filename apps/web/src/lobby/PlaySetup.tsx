'use client';
import type { GameDef } from '@cardtable/schema';
import { rulesFor } from '@cardtable/templates';
import { type FormEvent, useEffect, useState } from 'react';
import { type GameOpts, getPrefs, getProfile, setName, setPref } from '../profile';
import { RulesSheet } from '../table/Rules';
import { DEFAULT_OPTS, GameOptions, defFor, gameId, withVariant } from './GameOptions';

const clamp = (n: number, def: GameDef) => Math.min(def.players.max, Math.max(def.players.min, n));

/**
 * Pass-and-play setup on one phone: how many players, their names (player 1 = your profile name), the game's options.
 * The whole setup is remembered on this device and comes back next time for the same game.
 */
export function PlaySetup({ game: asked, onStart }: { game: string; onStart: (def: GameDef, names: string[]) => void }) {
  const game = gameId(asked);
  const [opts, setOpts] = useState<GameOpts>(DEFAULT_OPTS);
  const [count, setCount] = useState(0);
  const [names, setNames] = useState<string[]>([]);
  const [rules, setRules] = useState(false);
  useEffect(() => {
    const p = getPrefs();
    const last = p.local?.game === game ? p.local : undefined;
    const o = last?.opts ?? p.create?.[game]?.opts ?? DEFAULT_OPTS;
    setOpts(withVariant(o));
    setCount(clamp(last?.players ?? 0, defFor(game, o)));
    const me = getProfile().name;
    const n = last?.names ?? p.local?.names ?? [];
    setNames(me ? [me, ...n.slice(1)] : n);
  }, [game]);
  const def = defFor(game, opts);
  const n = clamp(count, def);
  const nameOf = (i: number) => names[i]?.trim() || `Player ${i + 1}`;

  const start = (e: FormEvent) => {
    e.preventDefault();
    const all = Array.from({ length: n }, (_, i) => nameOf(i));
    if (names[0]?.trim()) setName(names[0]);
    setPref('lastGame', game);
    setPref('local', { game, players: n, names: names.slice(0, Math.max(n, names.length)), opts });
    onStart(def, all);
  };

  return (
    <form className="form setup" onSubmit={start}>
      <a href="/" className="back-link">
        ← All games
      </a>
      <h1>{def.name} on this phone</h1>
      <p className="muted">
        {def.players.max > 1 ? 'Pass the phone to whoever’s turn it is. ' : ''}
        {rulesFor(def)?.summary}{' '}
        <button type="button" className="linkish inline" onClick={() => setRules(true)}>
          How to play
        </button>
      </p>
      {def.players.max > 1 && (
        <fieldset>
          <legend>Players</legend>
          <div className="rounds-step" role="group" aria-label="Number of players">
            <span className="rounds-label">
              How many?
              <small>
                {def.players.min}–{def.players.max} players
              </small>
            </span>
            <button type="button" className="btn small" aria-label="Fewer players" disabled={n <= def.players.min} onClick={() => setCount(n - 1)}>
              −
            </button>
            <output className="rounds-n" aria-live="polite">
              {n}
            </output>
            <button type="button" className="btn small" aria-label="More players" disabled={n >= def.players.max} onClick={() => setCount(n + 1)}>
              +
            </button>
          </div>
          <div className="name-list">
            {Array.from({ length: n }, (_, i) => (
              <label key={i}>
                {i === 0 ? 'Player 1 (you)' : `Player ${i + 1}`}
                <input
                  maxLength={40}
                  value={names[i] ?? ''}
                  placeholder={`Player ${i + 1}`}
                  autoComplete={i === 0 ? 'nickname' : 'off'}
                  onChange={(e) => setNames(Object.assign([...names], { [i]: e.target.value }))}
                />
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <GameOptions id={game} opts={opts} onChange={setOpts} />
      {rules && <RulesSheet def={def} onClose={() => setRules(false)} />}
      <button type="submit" className="primary">
        Start game
      </button>
    </form>
  );
}
