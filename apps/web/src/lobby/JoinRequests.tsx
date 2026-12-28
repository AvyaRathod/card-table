'use client';
import { useEffect, useRef, useState } from 'react';
import { track } from '../analytics';
import { setPref, usePrefs } from '../profile';
import { hueOf, initials } from '../table/model';
import { turnChime } from '../table/sound';
import type { useRoom } from '../table/useRoom';

type Room = ReturnType<typeof useRoom>;

/** The host's switch, remembered on this phone. On unless switched off. */
export function AutoAccept() {
  const prefs = usePrefs();
  return (
    <label className="pref-row option auto-accept">
      <input type="checkbox" checked={prefs?.autoAccept !== false} onChange={(e) => setPref('autoAccept', e.target.checked)} />
      <span>
        <strong>Auto accept people</strong>
        <small>Anyone with the code or link joins straight away.</small>
      </span>
    </label>
  );
}

/** The room does the accepting (so it works while the host is in another app); the host's phone tells it whether to. */
export function useAutoAccept(room: Room) {
  const prefs = usePrefs();
  const on = prefs ? prefs.autoAccept !== false : null;
  const host = room.role === 'gm' && !!room.seat && room.status === 'open';
  useEffect(() => {
    if (host && on !== null) room.sendRoom({ type: 'setAutoJoin', on });
  }, [host, on, room.sendRoom]);
}

/** After an answer the toasts move up: a quick second tap must not answer for the next person. */
const SETTLE_MS = 350;

/** Host: one toast per person asking to join, over whatever is on screen. They stay until answered. */
export function JoinToasts({ room, gameId }: { room: Room; gameId: string | null }) {
  const pending = room.lobby?.pending ?? [];
  /** Answered here; the room's next list confirms it. */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  // A refused answer brings the toast back.
  useEffect(() => setAnswered(new Set()), [room.error]);
  const waiting = pending.filter((p) => !answered.has(p.joinId));
  const known = useRef<ReadonlySet<string>>(new Set());
  const ids = pending.map((p) => p.joinId).join();
  useEffect(() => {
    if (pending.some((p) => !known.current.has(p.joinId))) {
      turnChime();
      navigator.vibrate?.(60);
    }
    known.current = new Set(pending.map((p) => p.joinId));
  }, [ids]);
  const last = useRef(0);
  const decide = (who: typeof waiting, ok: boolean) => {
    if (Date.now() - last.current < SETTLE_MS) return;
    last.current = Date.now();
    for (const { joinId } of who) {
      room.sendRoom({ type: ok ? 'approveJoin' : 'denyJoin', joinId });
      track('join_request_decided', { decision: ok ? 'approved' : 'denied', game_id: gameId });
    }
    setAnswered(new Set([...answered, ...who.map((p) => p.joinId)]));
  };
  if (!waiting.length) return null;
  const midGame = !!room.snapshot && room.snapshot.phase !== 'ended';
  return (
    <section className="join-toasts" aria-label="Waiting to join" aria-live="polite">
      <ul>
        {waiting.map((p) => (
          <li key={p.joinId} className="join-toast">
            <span className="avatar small" aria-hidden="true" style={{ ['--hue' as string]: hueOf(p.name) }}>
              {initials(p.name)}
            </span>
            <span className="join-toast-name">
              <strong>{p.name}</strong>
              <small>{midGame ? 'wants to join after this game' : 'wants to join'}</small>
            </span>
            <button type="button" className="join-no" aria-label={`Deny ${p.name}`} onClick={() => decide([p], false)}>
              Deny
            </button>
            <button type="button" className="join-yes" aria-label={`Let ${p.name} in`} onClick={() => decide([p], true)}>
              Let in
            </button>
          </li>
        ))}
      </ul>
      {waiting.length > 1 && (
        <button type="button" className="join-all" onClick={() => decide(waiting, true)}>
          Let all {waiting.length} in
        </button>
      )}
    </section>
  );
}
