import type { ClientMsg, Engine, Event, EventBody, GameDef, GameIntent, GameState, Rng, RulesAction, Seat, SeatId, ServerMsg, Transport } from '@cardtable/schema';
import { GameIntent as GameIntentSchema, RulesIntent as RulesIntentSchema } from '@cardtable/schema';
import { cryptoRng } from '@cardtable/engine';
import { type RuleIntent, type RulesOut, type RulesState, actionOf, afterEvent, applyRulesIntent, checkIntent, deadline, skipTurn, startRules, viewOf } from '@cardtable/rules';

/** Rules output to fold into a commit, as in apps/server's Room.commit: `flag` = a Warn on the first event, `out` = a rules step already taken. */
type Step = { start?: true; flag?: { ruleIds: string[]; messages: string[] }; out?: RulesOut; action?: RulesAction };
const MAX_RULE_INTENTS = 300;
/** Events replayed to a seat that takes the phone in pass-and-play. */
const REPLAY = 40;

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
  /** Rules engine state; null in games without `turn`/`rules` (same switch as the room). */
  private rs: RulesState | null = null;
  /** Last REPLAY committed events with the state before each, for actAs. */
  private history: [Event, GameState][] = [];
  /** The rules' own deadline (challenge window, trump/partner pick, round pause), as the room's alarm: on expiry skipTurn. No turn timer here. */
  private timer?: { key: string; t: ReturnType<typeof setTimeout> };

  constructor(
    private engine: Engine,
    def: GameDef,
    private seats: Seat[],
    private rng: Rng = cryptoRng(),
    private now: () => number = Date.now,
  ) {
    this.viewer = seats[0]!.id;
    const { state, events } = engine.init(def, seats, rng);
    this.state = state;
    const rules = def.turn !== undefined || !!def.rules?.length;
    if (rules) this.rs = {} as RulesState; // placeholder until startRules runs after the setup events
    this.commit(events, null, undefined, rules ? { start: true } : undefined);
  }

  send(msg: ClientMsg): void {
    if (msg.type === 'hello') return this.welcome();
    if (msg.type === 'resync') return this.emit({ type: 'snapshot', snapshot: this.engine.redactState(this.state, this.viewer) });
    if (msg.type === 'draw') return; // Draw & Guess is online only
    const reject = (reason: string) => this.emit({ type: 'reject', reqId: msg.reqId, reason });
    const ri = RulesIntentSchema.safeParse(msg.intent);
    if (ri.success) {
      if (!this.rs) return reject('this game has no rules');
      const r = applyRulesIntent(this.state.def, this.state, this.rs, this.viewer, ri.data);
      if (!r.ok) return reject(r.reason);
      return this.commit([], this.viewer, msg.reqId, { out: r, action: actionOf(ri.data) });
    }
    const parsed = GameIntentSchema.safeParse(msg.intent);
    if (!parsed.success) return reject('Not available in local play');
    const intent: GameIntent = parsed.data;
    const v = this.rs ? checkIntent(this.state.def, this.state, this.rs, this.viewer, intent) : null;
    if (v?.verdict === 'block') return reject(v.messages.join('; '));
    const res = this.engine.apply(this.state, this.viewer, intent, this.rng);
    if (!res.ok) return reject(res.reason);
    this.commit(res.events, this.viewer, msg.reqId, v?.verdict === 'warn' ? { flag: v } : undefined);
  }

  /**
   * Pass-and-play: act and view as another seat. The welcome carries the state from a few events back and those
   * events follow, redacted for the new seat, so their log shows what just happened (e.g. the bluff call they missed).
   */
  actAs(seat: SeatId): void {
    this.viewer = seat;
    const recent = this.history.slice(-REPLAY);
    if (!recent.length) return this.welcome();
    this.welcome(recent[0]![1]);
    for (const [event, before] of recent) this.emit({ type: 'event', event: this.engine.redactEvent(event, seat, before) });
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
    clearTimeout(this.timer?.t);
  }

  /** Arm the rules deadline when one starts, drop it when the state moves on (as Room.armTimer). */
  private armTimer() {
    const { key, seconds } = deadline(this.rs, null);
    if (this.timer?.key === key) return;
    clearTimeout(this.timer?.t);
    this.timer = undefined;
    if (!seconds || this.state.phase === 'ended') return;
    const t = setTimeout(() => {
      this.timer = undefined;
      if (this.rs && deadline(this.rs, null).key === key) this.commit([], null, undefined, { out: skipTurn(this.state.def, this.state, this.rs) });
    }, seconds * 1000);
    this.timer = { key, t };
  }

  private welcome(at: GameState = this.state) {
    const role = this.seats.find((s) => s.id === this.viewer)!.role;
    this.emit({ type: 'welcome', seat: this.viewer, role, seatToken: `local:${this.viewer}`, snapshot: this.engine.redactState(at, this.viewer) });
  }

  /** Mirrors apps/server Room.commit: every event goes through afterEvent, rule intents run as the system, then a `rules` event if the view changed. */
  private commit(bodies: EventBody[], actor: SeatId | null, reqId?: string, step?: Step) {
    const queue: RuleIntent[] = [];
    const push = (body: EventBody, who: SeatId | null) => {
      const event = { ...body, seq: this.state.seq + 1, at: this.now(), actor: who } as Event;
      const before = this.state;
      this.state = this.engine.reduce(before, event);
      this.history = [...this.history.slice(1 - REPLAY), [event, before]];
      this.emit({ type: 'event', event: this.engine.redactEvent(event, this.viewer, before), ...(reqId && { reqId }) });
      if (this.rs && !step?.start && event.kind !== 'ruleFlag' && event.kind !== 'rules') take(afterEvent(this.state.def, this.state, this.rs, event), event.seq);
    };
    const note = (messages: string[], target?: number) => push({ kind: 'ruleFlag', verdict: 'note', ruleIds: [], messages, ...(target ? { target } : {}) }, null);
    const take = (o: RulesOut, target?: number) => {
      this.rs = o.rs;
      queue.push(...o.intents);
      if (o.log.length) note(o.log, target);
    };
    const first = this.state.seq + 1;
    for (const body of bodies) push(body, actor);
    if (step?.flag && bodies.length) push({ kind: 'ruleFlag', verdict: 'warn', ruleIds: step.flag.ruleIds, messages: step.flag.messages, target: first }, null);
    if (step?.start) {
      step = { ...step, start: undefined };
      take(startRules(this.state.def, this.state));
    }
    if (step?.out) take(step.out);
    for (let n = 0; this.rs && queue.length; n++) {
      if (n >= MAX_RULE_INTENTS) {
        note([`rules stopped after ${n} automatic moves; the GM takes over`]);
        break;
      }
      const { actor: who, intent } = queue.shift()!;
      const r = this.engine.apply(this.state, who, intent, this.rng);
      if (r.ok) for (const body of r.events) push(body, who);
      else note([`a rule's ${intent.type} was refused: ${r.reason}`]);
    }
    if (this.rs) {
      const view = viewOf(this.rs);
      if (step?.action || JSON.stringify(view) !== JSON.stringify(this.state.rules))
        push({ kind: 'rules', view, ...(step?.action ? { action: step.action } : {}) }, step?.action ? actor : null);
      this.armTimer();
    }
  }

  private emit(msg: ServerMsg) {
    for (const cb of this.listeners) cb(msg);
  }
}
