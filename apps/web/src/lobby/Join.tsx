'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { getProfile, setName as saveName } from '../profile';
import { normalizeCode } from './api';
import { getSeat, saveSeat } from './db';

/** Player: room code (prefilled from `/join#CODE`) + name → remembered in Dexie → `onJoin(code)`; the room page then asks the GM. */
export function Join({ onJoin, initialCode = '' }: { onJoin: (code: string) => void; initialCode?: string }) {
  const [raw, setRaw] = useState(initialCode);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setRaw(initialCode), [initialCode]);
  useEffect(() => setName((n) => n || getProfile().name), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const code = normalizeCode(raw);
    if (!code) return setError('Codes are 6 letters and digits (no 0, O, 1 or I).');
    saveName(name);
    const prev = await getSeat(code);
    // Already seated here (e.g. reopened the link): keep the token, rejoin the same seat.
    await saveSeat(prev?.token ? prev : { code, name: name.trim() });
    onJoin(code);
  };

  return (
    <form className="form" onSubmit={submit}>
      <h1>Join a game</h1>
      <label>
        Room code
        <input
          required
          value={raw}
          onChange={(e) => (setRaw(e.target.value), setError(null))}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={8}
          className="code-input"
        />
      </label>
      <label>
        Your name
        <input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={!name.trim()}>
        Ask to join
      </button>
    </form>
  );
}
