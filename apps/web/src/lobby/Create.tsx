'use client';
import { rulesFor, templates } from '@cardtable/templates';
import { type FormEvent, useEffect, useState } from 'react';
import { getPrefs, getProfile, setName as saveName, setPref } from '../profile';
import { RulesSheet } from '../table/Rules';
import { DEFAULT_OPTS, GameOptions, defFor, gameId, tooFewCards, withVariant } from './GameOptions';
import { cardsApi, createRoom } from './api';
import { saveSeat } from './db';

/**
 * GM: pick a template (or arrive with `game` picked on the home page), its options, your name, play or deal only →
 * POST /rooms → store the GM token → `onCreated(code)`. Name and per-game options are prefilled from this device.
 */
export function Create({ onCreated, game }: { onCreated: (code: string) => void; game?: string }) {
  const [id, setId] = useState(templates.find((t) => t.id === gameId(game ?? ''))?.id ?? templates[0]!.id);
  const [name, setName] = useState('');
  const [plays, setPlays] = useState(true);
  const [timer, setTimer] = useState(''); // seconds per turn; empty = no timer
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState<string | null>(null);
  const [opts, setOpts] = useState(DEFAULT_OPTS);
  const template = templates.find((t) => t.id === id)!;
  const [shared, setShared] = useState<number | null>(null); // how many shared Fill the Blank cards; null = loading/offline
  const answers = id === 'fill-blank' && opts.fb?.answers !== 'pack' ? opts.fb?.answers : undefined;
  useEffect(() => {
    if (id === 'fill-blank') cardsApi().then((c) => setShared(c.length), () => setShared(null));
  }, [id]);
  useEffect(() => setName(getProfile().name), []);
  // Each game remembers the options it was last created with.
  useEffect(() => {
    const last = getPrefs().create?.[id];
    setOpts(withVariant(last?.opts ?? DEFAULT_OPTS));
    setTimer(last?.timer ?? '');
    setPlays(last?.plays ?? true);
  }, [id]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      saveName(name);
      setPref('lastGame', id);
      setPref('create', { ...getPrefs().create, [id]: { opts, timer, plays } });
      const { code, gmToken } = await createRoom(defFor(id, opts), name.trim(), plays, { ...(timer ? { turnSeconds: Number(timer) } : {}), ...(answers ? { answers } : {}) });
      await saveSeat({ code, name: name.trim(), token: gmToken, game: id });
      onCreated(code);
    } catch (err) {
      setError(`Could not create the room: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit}>
      <h1>{game ? `New ${template.name} room` : 'New game'}</h1>
      {game ? (
        <p className="muted">
          {rulesFor(template)?.summary}{' '}
          <button type="button" className="linkish inline" onClick={() => setRules(id)}>
            How to play
          </button>
        </p>
      ) : (
      <fieldset>
        <legend>Game</legend>
        {templates.map((t) => (
          <div key={t.id} className={`game-option${id === t.id ? ' picked' : ''}`}>
            <label className="option">
              <input type="radio" name="template" value={t.id} checked={id === t.id} onChange={() => setId(t.id)} />
              <span>
                <strong>{t.name}</strong> <small>{t.players.min === t.players.max ? `${t.players.min} player` : `${t.players.min}–${t.players.max} players`}</small>
                <span className="summary">{rulesFor(t)?.summary}</span>
              </span>
            </label>
            <button type="button" className="btn small" onClick={() => setRules(t.id)}>
              How to play
            </button>
          </div>
        ))}
      </fieldset>
      )}
      <GameOptions id={id} opts={opts} onChange={setOpts} shared={id === 'fill-blank' ? shared : undefined} />
      <label>
        Your name
        <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
      </label>
      <label className="option">
        <input type="checkbox" checked={!plays} onChange={(e) => setPlays(!e.target.checked)} />
        I'm only dealing (not playing)
      </label>
      <label>
        Turn timer, seconds (optional)
        <input type="number" inputMode="numeric" min={5} max={3600} placeholder="off" value={timer} onChange={(e) => setTimer(e.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      {rules && <RulesSheet def={templates.find((t) => t.id === rules)!} onClose={() => setRules(null)} />}
      <button type="submit" className="primary" disabled={busy || !name.trim() || tooFewCards(id, opts, shared)}>
        {busy ? 'Creating…' : 'Create room'}
      </button>
    </form>
  );
}
