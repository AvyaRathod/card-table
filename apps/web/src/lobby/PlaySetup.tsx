'use client';
import type { GameDef } from '@cardtable/schema';
import { type GameId, gameById, packsFor, resolveGame, rulesFor } from '@cardtable/templates';
import { type FormEvent, useEffect, useState } from 'react';
import { BOT_LEVELS, type BotLevel } from '../bots';
import { getPrefs, getProfile, setName, setPref } from '../profile';
import { RulesSheet } from '../table/Rules';
import { GAME_UI } from '../games/registry';
import { startingInput } from './config';
import { PackStep } from './GameOptions';
import { getContent, refreshContent, useContent } from './content';
import { TEST_MODE, playModeFor } from '../testMode';
import { CPU_NAMES } from '../testBots/words';

const shuffled = <T,>(xs: readonly T[]): T[] => [...xs].sort(() => Math.random() - 0.5);

const clamp = (n: number, def: GameDef) => Math.min(def.players.max, Math.max(def.players.min, n));

/**
 * Pass-and-play setup on one phone: how many players, their names (player 1 = your profile name), the game's options.
 * The whole setup is remembered on this device and comes back next time for the same game.
 */
export function PlaySetup({ game, computer = false, onStart, onResume }: { game: GameId; computer?: boolean; onStart: (def: GameDef, names: string[], level?: BotLevel) => void; onResume?: () => void }) {
  const [level, setLevel] = useState<BotLevel>('medium');
  // The computer games' rules are the online ones: several of them have no pass-and-play form.
  const mode = computer ? 'online' : playModeFor(game);
  const [input, setInput] = useState<Record<string, unknown>>({});
  const [linkError, setLinkError] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [names, setNames] = useState<string[]>([]);
  const [rules, setRules] = useState(false);
  const [picking, setPicking] = useState(false); // on the pack step
  const content = useContent();
  useEffect(() => void refreshContent(), []);
  useEffect(() => {
    const p = getPrefs();
    const last = p.local?.game === game ? p.local : undefined;
    const start = startingInput(game, 'local', new URLSearchParams(location.search), p);
    setInput(start.input);
    setLinkError(start.error);
    const r = resolveGame(game, start.input, mode, getContent());
    const me = getProfile().name;
    if (computer) {
      setLevel((localStorage.getItem('cardtable.botLevel') as BotLevel) || 'medium');
      setCount(2);
      setNames([me || 'You']);
      return;
    }
    if (TEST_MODE && r.ok) {
      // Test mode: the full table is seated with filled-in names; only your own name is asked for.
      // A realistic group to start with: near the game's minimum, not its maximum.
      const people = Math.min(r.def.players.max, Math.max(r.def.players.min, 4));
      setCount(people);
      // Every name, not only the seats shown: adding players later must not repeat one.
      setNames([me || 'You', ...shuffled(CPU_NAMES.filter((x) => x !== me))]);
      return;
    }
    setCount(r.ok ? clamp(last?.players ?? 0, r.def) : 0);
    const n = last?.names ?? p.local?.names ?? [];
    setNames(me ? [me, ...n.slice(1)] : n);
  }, [game]);
  // Kept as it is typed, so a reload does not lose the names.
  useEffect(() => {
    if (count && !TEST_MODE && !computer) setPref('local', { game, players: count, names, options: input });
  }, [count, names]);
  const setup = resolveGame(game, input, mode, content);
  // Options that can't be played (e.g. a pack switched off) keep the form, so another can be picked.
  if (!setup.ok && !gameById(game).parseOptions(input).ok) return <p role="alert">{setup.error} <a className="btn small" href="/">Pick a game</a></p>;
  const def = setup.ok ? setup.def : gameById(game).def;
  const n = clamp(count, def);
  const nameOf = (i: number) => names[i]?.trim() || (TEST_MODE && i > 0 ? CPU_NAMES[(i - 1) % CPU_NAMES.length]! : `Player ${i + 1}`);
  const { Options, packsNext } = GAME_UI[game];
  const packStep = !!packsNext && packsFor(game, content).length > 1;
  const goPick = (on: boolean) => {
    setPicking(on);
    const page = document.querySelector('main');
    if (page) page.scrollTop = 0;
  };

  const start = (e: FormEvent) => {
    e.preventDefault();
    if (!setup.ok) return;
    if (packStep && !picking) return goPick(true);
    const all = Array.from({ length: n }, (_, i) => nameOf(i));
    if (names[0]?.trim()) setName(names[0]);
    setPref('lastGame', game);
    if (computer) {
      localStorage.setItem('cardtable.botLevel', level);
      return onStart(def, [all[0]!, 'Computer'], level);
    }
    setPref('local', { game, players: n, names: names.slice(0, Math.max(n, names.length)), options: input });
    onStart(def, all);
  };

  if (packStep && picking)
    return (
      <form className="form setup" onSubmit={start}>
        <PackStep game={gameById(game)} value={input} onChange={setInput} onBack={() => goPick(false)} />
        {!setup.ok && <p role="alert">{setup.error}</p>}
        <div className="start-bar">
          <button type="submit" className="primary" disabled={!setup.ok}>
            Start game
          </button>
        </div>
      </form>
    );

  return (
    <form className="form setup" onSubmit={start}>
      <a href="/" className="back-link">
        ← All games
      </a>
      <h1>{computer ? `${def.name} vs the computer` : `${def.name} on this phone`}</h1>
      {TEST_MODE && !computer && <p className="muted">Test mode: the other seats are filled in for you.</p>}
      <p className="muted">
        {def.players.max > 1 && !computer ? 'Pass the phone to whoever’s turn it is. ' : ''}
        {rulesFor(def)?.summary}{' '}
        <button type="button" className="linkish inline" onClick={() => setRules(true)}>
          How to play
        </button>
      </p>
      {computer && (
        <fieldset>
          <legend>How good is the computer?</legend>
          {BOT_LEVELS.map((l) => (
            <label key={l.id} className="bot-level">
              <input type="radio" name="level" checked={level === l.id} onChange={() => setLevel(l.id)} />
              <span>
                <strong>{l.name}</strong> <small>{l.about}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {packsNext && <Options value={input} onChange={setInput} />}
      {def.players.max > 1 && !computer && (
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
            {Array.from({ length: TEST_MODE ? 1 : n }, (_, i) => (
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
      {!packsNext && <Options value={input} onChange={setInput} />}
      {!setup.ok && <p role="alert">{setup.error}</p>}
      {linkError && <p role="alert">{linkError}</p>}
      {rules && <RulesSheet def={def} onClose={() => setRules(false)} />}
      <div className="start-bar">
        {onResume && (
          <button type="button" className="primary" onClick={onResume}>
            Continue saved game
          </button>
        )}
        <button type="submit" className={onResume ? 'secondary' : 'primary'} disabled={!setup.ok}>
          {onResume ? 'Start a new game' : packStep ? 'Next: pick your words' : 'Start game'}
        </button>
      </div>
    </form>
  );
}
