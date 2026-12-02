import type { ClientMsg, Engine, Event, EventBody, GameDef, GameIntent, GameState, Rng, Seat, SeatId, ServerMsg, Transport } from '@cardtable/schema';
import { GameIntent as GameIntentSchema } from '@cardtable/schema';

export const cryptoRng: Rng = { nextUint32: () => crypto.getRandomValues(new Uint32Array(1))[0]! };

/**
 * In-process room (R9: single-player / pass-and-play, no network). Runs the engine in the browser,
 * stamps seq/at/actor itself, keeps the full state, and hands the UI only what `viewer` may see.
 * Messages are delivered synchronously.
 */
export class InProcessTransport implements Transport {
  readonly status = 'open' as const;
  private state: GameState;
  private listeners = new Set<(m: ServerMsg) => void>();
  private viewer: SeatId;

  constructor(
    private engine: Engine,
    def: GameDef,
    private seats: Seat[],
    private rng: Rng = cryptoRng,
    private now: () => number = Date.now,
  ) {
    this.viewer = seats[0]!.id;
    const { state, events } = engine.init(def, seats, rng);
    this.state = state;
    this.commit(events, null);
  }

  send(msg: ClientMsg): void {
    if (msg.type === 'hello') return this.welcome();
    if (msg.type === 'resync') return this.emit({ type: 'snapshot', snapshot: this.engine.redactState(this.state, this.viewer) });
    const parsed = GameIntentSchema.safeParse(msg.intent);
    if (!parsed.success) return this.emit({ type: 'reject', reqId: msg.reqId, reason: 'Not available in local play' });
    const res = this.engine.apply(this.state, this.viewer, parsed.data satisfies GameIntent, this.rng);
    if (!res.ok) return this.emit({ type: 'reject', reqId: msg.reqId, reason: res.reason });
    this.commit(res.events, this.viewer, msg.reqId);
  }

  /** Pass-and-play: act and view as another seat; sends that seat a fresh welcome. */
  actAs(seat: SeatId): void {
    this.viewer = seat;
    this.welcome();
  }

  onMessage(cb: (m: ServerMsg) => void) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  onStatus() {
    return () => {}; // status never changes: there is no connection to lose
  }

  close(): void {
    this.listeners.clear();
  }

  private welcome() {
    const role = this.seats.find((s) => s.id === this.viewer)!.role;
    this.emit({ type: 'welcome', seat: this.viewer, role, seatToken: `local:${this.viewer}`, snapshot: this.engine.redactState(this.state, this.viewer) });
  }

  private commit(bodies: EventBody[], actor: SeatId | null, reqId?: string) {
    for (const body of bodies) {
      const event = { ...body, seq: this.state.seq + 1, at: this.now(), actor } as Event;
      const before = this.state;
      this.state = this.engine.reduce(before, event);
      this.emit({ type: 'event', event: this.engine.redactEvent(event, this.viewer, before), ...(reqId && { reqId }) });
    }
  }

  private emit(msg: ServerMsg) {
    for (const cb of this.listeners) cb(msg);
  }
}
