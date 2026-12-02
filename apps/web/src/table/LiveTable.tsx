'use client';
import { useEffect, useState } from 'react';
import { seatName } from './model';
import { Table } from './Table';
import type { useRoom } from './useRoom';

type Room = ReturnType<typeof useRoom>;

/** Table plus live-game chrome (C5): turn line, reconnecting banner, rejected-move toast, paused/ended overlay, GM controls. */
export function LiveTable({ room, online = false }: { room: Room; online?: boolean }) {
  const { snapshot: snap, seat, send, status, error, info, pending, log, lobby } = room;
  const [toast, setToast] = useState<string | null>(null);
  const message = error ?? info;
  useEffect(() => {
    setToast(message);
    if (!message) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [message]);
  if (!snap || !seat) return null;
  const gm = snap.seats.find((s) => s.id === seat)?.role === 'gm';
  const gmSeat = snap.seats.find((s) => s.role === 'gm');
  const gmOffline = online && !gm && !!gmSeat && lobby?.seats.find((s) => s.id === gmSeat.id)?.connected === false;
  const turn = snap.turn ? (snap.turn === seat ? 'Your turn' : `${seatName(snap, seat, snap.turn)}'s turn`) : null;

  return (
    <>
      {online && status !== 'open' && (
        <div className="banner" role="status">
          Reconnecting…
        </div>
      )}
      <div className="statusline">
        {turn && <span className="turnline">{turn}</span>}
        {online && pending.length > 0 && <span className="sending">Sending…</span>}
        {online && gm && snap.phase !== 'ended' && (
          <span className="gmbar">
            {snap.phase === 'playing' ? (
              <button type="button" className="chip" onClick={() => send({ type: 'pause' })}>
                Pause
              </button>
            ) : (
              <button type="button" className="chip" onClick={() => send({ type: 'resume' })}>
                Resume
              </button>
            )}
            <button type="button" className="chip" onClick={() => confirm('End the game for everyone?') && send({ type: 'end' })}>
              End
            </button>
            <details className="players">
              <summary className="chip">Players</summary>
              <ul>
                {snap.seats
                  .filter((s) => s.id !== seat)
                  .map((s) => (
                    <li key={s.id}>
                      {s.name}{' '}
                      <button type="button" className="chip" onClick={() => confirm(`Remove ${s.name}?`) && send({ type: 'remove', seat: s.id })}>
                        Remove
                      </button>
                    </li>
                  ))}
              </ul>
              <Successor room={room} />
            </details>
          </span>
        )}
      </div>
      {gmOffline && snap.phase !== 'ended' && <Vote room={room} gmName={gmSeat!.name} />}
      {toast && (
        <div className="toast" role={toast === error ? 'alert' : 'status'}>
          {toast}
        </div>
      )}
      <Table def={snap.def} snapshot={snap} viewer={seat} send={send} log={log} />
      {snap.phase !== 'playing' && (
        <div className="overlay" role="dialog" aria-label={snap.phase === 'paused' ? 'Paused' : 'Game over'}>
          <div className="overlay-box">
            <h2>{snap.phase === 'paused' ? 'Paused' : 'Game over'}</h2>
            {snap.phase === 'paused' && (gm ? (
              <button type="button" className="chip" onClick={() => send({ type: 'resume' })}>
                Resume
              </button>
            ) : (
              <p>Waiting for the GM to resume.</p>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** GM: who takes over automatically if the GM stays disconnected. */
export function Successor({ room }: { room: Room }) {
  const seats = (room.lobby?.seats ?? room.snapshot?.seats ?? []).filter((s) => s.id !== room.seat && s.role !== 'spectator');
  return (
    <label className="successor">
      If I drop, GM goes to{' '}
      <select value={room.lobby?.successor ?? ''} onChange={(e) => room.sendRoom({ type: 'setSuccessor', seat: e.target.value || null })}>
        <option value="">a vote</option>
        {seats.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Non-GM while the GM seat is disconnected: vote a new GM (`handover` from a non-GM is a vote). */
function Vote({ room, gmName }: { room: Room; gmName: string }) {
  const seats = (room.snapshot?.seats ?? []).filter((s) => s.role !== 'gm');
  const [pick, setPick] = useState(room.seat ?? '');
  const votes = room.lobby?.votes ?? {};
  return (
    <div className="banner vote" role="region" aria-label="Vote for new GM">
      {gmName} (GM) is offline — vote for a new GM:{' '}
      <select aria-label="Candidate" value={pick} onChange={(e) => setPick(e.target.value)}>
        {seats.map((s) => (
          <option key={s.id} value={s.id}>
            {s.id === room.seat ? 'Me' : s.name}
            {votes[s.id] ? ` (${votes[s.id]})` : ''}
          </option>
        ))}
      </select>{' '}
      <button type="button" className="chip" disabled={!pick} onClick={() => room.send({ type: 'handover', seat: pick })}>
        Vote
      </button>
    </div>
  );
}
