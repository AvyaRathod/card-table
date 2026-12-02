import type { GameDef } from './gamedef';
import type { ClientMsg, ServerMsg } from './protocol';
import type { Event, EventBody, GameIntent, GameState, RedactedEvent, Seat, SeatId, Snapshot } from './state';

/** Source of randomness. Production: crypto.getRandomValues; tests: seeded. Never Math.random. */
export interface Rng {
  /** Uniform integer in [0, 2^32). */
  nextUint32(): number;
}

/** Result of Engine.apply: events to commit, or a human-readable refusal. */
export type ApplyResult = { ok: true; events: EventBody[] } | { ok: false; reason: string };

/**
 * The pure game engine (packages/engine). Same code on the server, the local host and single-player.
 * Flow in the room: apply → stamp each body with {seq, at, actor} → persist → reduce → broadcast redactEvent per seat.
 */
export interface Engine {
  /** Initial state (seq 0, deck in its first table zone, unshuffled, phase 'playing') plus the setup events (`started` first) still to be committed. `round` (default 1) picks each deal step's count from its `byRound`. */
  init(def: GameDef, seats: Seat[], rng: Rng, round?: number): { state: GameState; events: EventBody[] };
  /**
   * Validate an intent against perms/turn/phase and produce events. Must not mutate `state`. `rng` is used by shuffles.
   * `actor` null = the system (rules engine, timer): GM rights, and the room stamps the events with actor null.
   */
  apply(state: GameState, actor: SeatId | null, intent: GameIntent, rng: Rng): ApplyResult;
  /** Apply one committed event (sets state.seq = event.seq). Works on full state and, for client-side optimistic apply, on a Snapshot. */
  reduce(state: GameState, event: Event): GameState;
  reduce(state: Snapshot, event: RedactedEvent): Snapshot;
  /** What `viewer` may see of the state. */
  redactState(state: GameState, viewer: SeatId): Snapshot;
  /** What `viewer` may see of an event; uses the state *before* the event to decide visibility. */
  redactEvent(event: Event, viewer: SeatId, before: GameState): RedactedEvent;
}

/** Connection status of a Transport. */
export type TransportStatus = 'connecting' | 'open' | 'closed';

/** Client side of a link to the room: WebSocket, WebRTC, or in-process. Implementations handle reconnect. */
export interface Transport {
  send(msg: ClientMsg): void;
  /** Subscribe to room messages; returns an unsubscribe function. */
  onMessage(cb: (msg: ServerMsg) => void): () => void;
  readonly status: TransportStatus;
  /** Subscribe to status changes; returns an unsubscribe function. */
  onStatus(cb: (status: TransportStatus) => void): () => void;
  close(): void;
}
