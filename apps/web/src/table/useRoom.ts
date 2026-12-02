'use client';
import type { Engine, GameIntent, RedactedEvent, SeatId, ServerMsg, Snapshot, Transport } from '@cardtable/schema';
import { useCallback, useEffect, useState } from 'react';

export interface RoomView {
  seat: SeatId | null;
  snapshot: Snapshot | null;
  log: RedactedEvent[];
  error: string | null;
}

const empty: RoomView = { seat: null, snapshot: null, log: [], error: null };

/** Fold one ServerMsg into what the table renders. Events are applied with the engine's client-side reduce. */
export function roomReducer(engine: Pick<Engine, 'reduce'>, r: RoomView, msg: ServerMsg): RoomView {
  switch (msg.type) {
    case 'welcome':
      return { ...empty, seat: msg.seat, snapshot: msg.snapshot }; // drop the log: it was redacted for whoever held the seat view before
    case 'snapshot':
      return { ...r, snapshot: msg.snapshot };
    case 'event':
      return { ...r, snapshot: r.snapshot && engine.reduce(r.snapshot, msg.event), log: [...r.log, msg.event], error: null };
    case 'reject':
      return { ...r, error: msg.reason };
    case 'error':
      return { ...r, error: msg.message };
    case 'lobby':
      return r;
  }
}

let req = 0;

/** Subscribe to a Transport and expose the table view plus `send(intent)`. Transport-agnostic (in-process, WebSocket, WebRTC). */
export function useRoom(transport: Transport | null, engine: Pick<Engine, 'reduce'>) {
  const [room, setRoom] = useState<RoomView>(empty);
  useEffect(() => {
    if (!transport) return;
    setRoom(empty);
    return transport.onMessage((msg) => setRoom((r) => roomReducer(engine, r, msg)));
  }, [transport, engine]);
  const send = useCallback(
    (intent: GameIntent) => transport?.send({ type: 'intent', reqId: `r${++req}`, intent }),
    [transport],
  );
  return { ...room, send };
}
