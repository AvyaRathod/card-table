'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { track } from '../analytics';
import { getCafe } from '../cafe/look';
import { setName as saveName, useProfile } from '../profile';
import { normalizeCode } from './api';
import { getSeat, NO_STORAGE, saveSeat } from './db';

/**
 * Player: room code (prefilled from `/join#CODE`) + name (prefilled from the profile) → remembered in Dexie →
 * `onJoin(code)`; the room page then asks the GM. `compact` (home page): no heading, and the name field only when
 * this device doesn't know the name yet.
 */
export function Join({ onJoin, initialCode = '', compact = false }: { onJoin: (code: string) => void; initialCode?: string; compact?: boolean }) {
  const [raw, setRaw] = useState(initialCode);
  const [name, setName] = useState('');
  const [known, setKnown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setRaw(initialCode), [initialCode]);
  const profile = useProfile();
  // Follows the profile, so a name saved elsewhere on the page (profile sheet) shows up here too.
  useEffect(() => {
    if (!profile) return;
    setName(profile.name);
    setKnown(!!profile.name);
  }, [profile?.name]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const code = normalizeCode(raw);
    if (!code && getCafe() && /^\d{4}$/.test(raw.trim())) return setError('That looks like a table code. Scan the QR on the table first, then type it there.');
    if (!code) return setError('Codes are 6 letters and digits (no 0, O, 1 or I).');
    saveName(name);
    let rejoining: boolean;
    try {
      const prev = await getSeat(code);
      // Already seated here (e.g. reopened the link): keep the token, rejoin the same seat.
      rejoining = !!prev?.token;
      await saveSeat(rejoining ? prev! : { code, name: name.trim() });
    } catch {
      return setError(NO_STORAGE);
    }
    track('room_join_requested', { rejoining, compact_form: compact });
    onJoin(code);
  };

  return (
    <form className={`form${compact ? ' join-compact' : ''}`} onSubmit={submit}>
      {!compact && <h1>Join a game</h1>}
      <label>
        <span className="label-text">Room code</span>
        <input
          placeholder="Room code"
          required
          value={raw}
          onChange={(e) => (setRaw(e.target.value.replace(/[^a-zA-Z0-9 -]/g, '')), setError(null))}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={8}
          className="code-input"
        />
      </label>
      {!(compact && known) && (
        <label>
          <span className="label-text">Your name</span>
          <input required placeholder="Your name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && saveName(name)} autoComplete="nickname" />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {!!raw && !name.trim() && <p className="muted">Add your name to join.</p>}
      <button type="submit" className="primary" disabled={!name.trim()}>
        {compact && known ? (name.trim().split(/\s+/)[0]!.length > 8 ? 'Join' : `Join as ${name.trim().split(/\s+/)[0]}`) : 'Ask to join'}
      </button>
    </form>
  );
}
