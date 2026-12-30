'use client';
import type { DrawOp, Engine, ErrorCode, GameIntent, RedactedEvent, Role, RoomIntent, RulesIntent, SeatId, ServerMsg, Snapshot, Transport, TransportStatus } from '@cardtable/schema';
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { predict } from '../net/predict';

export interface RoomView {
  seat: SeatId | null;
  role: Role | null;
  /** Server truth: the last snapshot plus every confirmed event. Own pending moves are layered on top by `shown`. */
  snapshot: Snapshot | null;
  /** Own intents sent but not yet confirmed or rejected, oldest first. */
  pending: { reqId: string; intent: GameIntent }[];
  log: RedactedEvent[];
  /** Server ms when the running clock runs out (turn timer or rules deadline); null = nothing ticking. */
  turnAt: number | null;
  error: string | null;
  /** Non-error notice (e.g. a recorded GM vote). */
  info: string | null;
  /** Set when the room refused the connection for good (bad token, denied, closed...). */
  fatal: ErrorCode | null;
  /** Latest `lobby` message: seats with connection status, join requests, GM successor and handover votes. Keeps coming after start. */
  lobby: Omit<Extract<ServerMsg, { type: 'lobby' }>, 'type'> | null;
  /** Draw & Guess: the drawing steps received for a turn (another turn's replace them). */
  drawing: { turn: number; ops: DrawOp[] } | null;
}

export const emptyRoom: RoomView = { seat: null, role: null, snapshot: null, pending: [], log: [], turnAt: null, error: null, info: null, fatal: null, lobby: null, drawing: null };

/** Connection-ending error codes: reconnecting won't help. */
export const FATAL: ReadonlySet<ErrorCode> = new Set(['room-not-found', 'room-closed', 'bad-token', 'denied', 'rate-limited']);

export type RoomAction = ServerMsg | { type: 'sent'; reqId: string; intent: GameIntent };

/** Fold one ServerMsg (or a local send) into what the table renders. Events are applied with the engine's client-side reduce. */
export function roomReducer(engine: Pick<Engine, 'reduce'>, r: RoomView, msg: RoomAction): RoomView {
  const done = (reqId?: string) => (reqId ? r.pending.filter((p) => p.reqId !== reqId) : r.pending);
  switch (msg.type) {
    case 'sent':
      return { ...r, pending: [...r.pending, { reqId: msg.reqId, intent: msg.intent }] };
    case 'welcome': {
      // Same seat + null snapshot = resume: keep what we hold, missed events follow. A new seat (pass-and-play) drops the log: it was redacted for the old view.
      const keep = msg.seat === r.seat && !msg.snapshot;
      return { ...r, seat: msg.seat, role: msg.role, snapshot: keep ? r.snapshot : msg.snapshot, log: msg.seat === r.seat ? r.log : [], turnAt: msg.turnAt ?? r.turnAt, error: null, fatal: null };
    }
    case 'reset':
      return { ...r, snapshot: null, pending: [], log: [], turnAt: null, error: null, info: null, drawing: null };
    case 'snapshot':
      return { ...r, snapshot: msg.snapshot, turnAt: msg.turnAt ?? r.turnAt };
    case 'event': {
      // A replayed event we already hold (resume/retry): only its reqId ack matters.
      const turnAt = msg.turnAt === undefined ? r.turnAt : msg.turnAt;
      if (!r.snapshot || msg.event.seq <= r.snapshot.seq) return { ...r, pending: done(msg.reqId), turnAt };
      return { ...r, snapshot: engine.reduce(r.snapshot, msg.event), log: [...r.log, msg.event], pending: done(msg.reqId), turnAt, error: null };
    }
    case 'reject':
      // A GM-handover vote short of a majority comes back as a reject, but it counted: info, not an error.
      if (msg.reason.startsWith('vote recorded')) return { ...r, pending: done(msg.reqId), error: null, info: `V${msg.reason.slice(1)}` };
      // Speed: losing a race is part of the game; its screen gives the card back and says who was first.
      if (r.snapshot?.rules?.speed && !r.pending.some((p) => p.reqId === msg.reqId)) return r;
      return { ...r, pending: done(msg.reqId), error: msg.reason, info: null };
    case 'error':
      return { ...r, error: msg.message, fatal: FATAL.has(msg.code) ? msg.code : r.fatal };
    case 'drawing': {
      const same = r.drawing?.turn === msg.turn && !msg.reset;
      return { ...r, drawing: { turn: msg.turn, ops: same ? [...r.drawing!.ops, ...msg.ops] : msg.ops } };
    }
    case 'lobby':
      // The seat list has the last word on who is host: the role can move without a new welcome. In the lobby it is also the
      // only answer to what was sent there (removing someone), and a refusal ("needs 3-8 players") is out of date by now.
      return { ...r, ...(!r.snapshot && { pending: [], error: null }), role: msg.seats.find((s) => s.id === r.seat)?.role ?? r.role, lobby: { seats: msg.seats, pending: msg.pending, successor: msg.successor, votes: msg.votes, game: msg.game, night: msg.night, playing: msg.playing ?? false, over: msg.over ?? false } };
  }
}

/** Server snapshot with own pending intents predicted on top (re-predicted from the intent each time, so others' moves rebase them). */
export function shown(engine: Pick<Engine, 'reduce'>, r: RoomView): Snapshot | null {
  let s = r.snapshot;
  for (const p of r.pending) {
    const evs = s && r.seat ? predict(s, r.seat, p.intent) : null;
    if (evs) for (const e of evs) s = engine.reduce(s!, e);
  }
  return s;
}

let req = 0;
// Unique across page loads: the room remembers recent reqIds per seat, so a reload restarting at r1 would replay an old result.
const nextReqId = () => `${Date.now().toString(36)}.${++req}`;

/** Subscribe to a Transport and expose the table view plus `send(intent)`. Transport-agnostic (in-process, WebSocket, WebRTC). */
export function useRoom(transport: Transport | null, engine: Pick<Engine, 'reduce'>) {
  const [room, dispatch] = useReducer((r: RoomView, a: RoomAction | null) => (a ? roomReducer(engine, r, a) : emptyRoom), emptyRoom);
  const [status, setStatus] = useState<TransportStatus>(transport?.status ?? 'connecting');
  useEffect(() => {
    if (!transport) return;
    dispatch(null);
    setStatus(transport.status);
    const offMsg = transport.onMessage(dispatch);
    const offStatus = transport.onStatus(setStatus);
    return () => (offMsg(), offStatus());
  }, [transport]);
  const send = useCallback(
    (intent: GameIntent) => {
      const reqId = nextReqId();
      dispatch({ type: 'sent', reqId, intent }); // before send: in-process replies synchronously
      transport?.send({ type: 'intent', reqId, intent });
    },
    [transport],
  );
  const sendRoom = useCallback((intent: RoomIntent) => transport?.send({ type: 'intent', reqId: nextReqId(), intent }), [transport]);
  // Rules answers (claim, challenge, pass…) are not predicted: the room's reply (rules + moved events) is the feedback.
  const sendRules = useCallback((intent: RulesIntent) => transport?.send({ type: 'intent', reqId: nextReqId(), intent }), [transport]);
  // Draw & Guess: the drawer's strokes go straight to the room, beside the game log.
  const sendDraw = useCallback((turn: number, op: DrawOp) => transport?.send({ type: 'draw', turn, op }), [transport]);
  const snapshot = useMemo(() => shown(engine, room), [engine, room]);
  return { ...room, snapshot, status, send, sendRoom, sendRules, sendDraw };
}
