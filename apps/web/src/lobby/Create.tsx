'use client';
import { rulesFor, templates } from '@cardtable/templates';
import { type FormEvent, useState } from 'react';
import { RulesSheet } from '../table/Rules';
import { createRoom } from './api';
import { saveSeat } from './db';

/** GM: pick a template, your name, play or deal only → POST /rooms → store the GM token → `onCreated(code)`. */
export function Create({ onCreated }: { onCreated: (code: string) => void }) {
  const [id, setId] = useState(templates[0]!.id);
  const [name, setName] = useState('');
  const [plays, setPlays] = useState(true);
  const [timer, setTimer] = useState(''); // seconds per turn; empty = no timer
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { code, gmToken } = await createRoom(templates.find((t) => t.id === id)!, name.trim(), plays, timer ? { turnSeconds: Number(timer) } : {});
      await saveSeat({ code, name: name.trim(), token: gmToken, game: id });
      onCreated(code);
    } catch (err) {
      setError(`Could not create the room: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit}>
      <h1>New game</h1>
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
      <button type="submit" className="primary" disabled={busy || !name.trim()}>
        {busy ? 'Creating…' : 'Create room'}
      </button>
    </form>
  );
}
