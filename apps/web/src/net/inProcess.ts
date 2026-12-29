import type { ClientMsg, Engine, Event, EventBody, GameDef, GameIntent, GameState, Rng, RulesAction, RulesIntent, Seat, SeatId, ServerMsg, Transport } from '@cardtable/schema';
import { GameIntent as GameIntentSchema, RulesIntent as RulesIntentSchema } from '@cardtable/schema';
import { cryptoRng } from '@cardtable/engine';
import { type RuleIntent, type RulesOut, type RulesState, actionOf, afterEvent, applyRulesIntent, checkIntent, deadline, skipTurn, startRules, viewOf } from '@cardtable/rules';

/** The game at one moment: engine state (without its def) and rules state. */
type Frame = { state: Omit<GameState, 'def'>; rs: RulesState | null };
/** A local game as saved on the device (see InProcessTransport.save / restore). */
export type SavedGame = { def: GameDef; seats: Seat[]; now: Frame; undo: Frame[]; initial: Frame };
/** Undo steps kept (and saved). */
const UNDO_MAX = 200;
/** Test mode only: what a CPU seat plays next, or null for nothing (see apps/web/src/testBots). */
export type BotPicker = (def: GameDef, state: GameState, rs: RulesState | null, seat: SeatId, rng: Rng, memory: Set<string>) => GameIntent | RulesIntent | null;
/** Pause before each CPU move, so the table can be followed. */
const BOT_DELAY_MIN_MS = 2500;
const BOT_DELAY_MAX_MS = 4000;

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
  /** The game before each of the player's moves, newest last (Undo), and right after the deal (Restart). */
  private undoStack: Frame[] = [];
  private initial!: Frame;
  /** Called after every change the player makes (moves, undo, restart): the page saves the game here. */
  onChange?: () => void;
  /** The seat the phone shows (its redaction); it changes only by actAs, and never while CPU seats are on. */
  private screen: SeatId;
  private picker?: BotPicker;
  private botDelay?: (rs: RulesState | null) => number;
  private botTimer?: ReturnType<typeof setTimeout>;
  /** The state (by seq) at which the CPU seats last found nothing legal, so they don't loop on it. */
  private botStalledAt?: number;
  /** Moves each CPU has already made this round (see testBots/cpu.ts). */
  private botMemory = new Set<string>();

  constructor(
    private engine: Engine,
    def: GameDef,
    private seats: Seat[],
    private rng: Rng = cryptoRng(),
    private now: () => number = Date.now,
  ) {
    this.viewer = seats[0]!.id;
    this.screen = this.viewer;
    const { state, events } = engine.init(def, seats, rng);
    this.state = state;
    const rules = def.turn !== undefined || !!def.rules?.length;
    if (rules) this.rs = {} as RulesState; // placeholder until startRules runs after the setup events
    this.commit(events, null, undefined, rules ? { start: true } : undefined);
    this.initial = this.frame();
  }

  /** A saved game, as it was (its undo steps too). */
  static restore(engine: Engine, saved: SavedGame): InProcessTransport {
    const t = new InProcessTransport(engine, saved.def, saved.seats);
    t.load(saved.now);
    t.undoStack = saved.undo;
    t.initial = saved.initial;
    return t;
  }

  save(): SavedGame {
    return { def: this.state.def, seats: this.seats, now: this.frame(), undo: this.undoStack, initial: this.initial };
  }

  /** Moves the player can take back. */
  get undoCount() {
    return this.undoStack.length;
  }

  /** Take back the last `n` moves (each one the player sent, with everything the rules did after it). */
  undo(n = 1) {
    const back = this.undoStack.splice(Math.max(0, this.undoStack.length - n));
    if (!back.length) return;
    this.load(back[0]!);
    this.onChange?.();
  }

  /** Back to the deal. */
  restart() {
    this.undoStack = [];
    this.load(this.initial);
    this.onChange?.();
  }

  private frame(): Frame {
    const { def: _def, ...state } = this.state;
    return JSON.parse(JSON.stringify({ state, rs: this.rs })) as Frame;
  }

  private load(f: Frame) {
    const copy = JSON.parse(JSON.stringify(f)) as Frame;
    this.state = { ...copy.state, def: this.state.def };
    this.rs = copy.rs;
    this.history = [];
    this.botStalledAt = undefined;
    if (this.rs) this.armTimer();
    this.welcome();
    this.kickBots();
  }

  /**
   * Computer players (the bots of the two-player games, and test mode): every seat except the phone's own is played by
   * `picker`, one legal move at a time, each after a short pause (`delay`). The moves go through the same send() path as a player's, so the rules and the screens see nothing new.
   */
  enableBots(picker: BotPicker, delay?: (rs: RulesState | null) => number): void {
    this.picker = picker;
    this.botDelay = delay;
    this.kickBots();
  }

  private kickBots() {
    if (!this.picker || this.botTimer || this.botStalledAt === this.state.seq) return;
    this.botTimer = setTimeout(() => {
      this.botTimer = undefined;
      this.botTurn();
    }, this.botDelay?.(this.rs) ?? BOT_DELAY_MIN_MS + Math.random() * (BOT_DELAY_MAX_MS - BOT_DELAY_MIN_MS));
  }

  /** One CPU move: the first CPU seat with a legal move makes it, acting as that seat and then back as the phone's owner. */
  private botTurn() {
    const pick = this.picker;
    if (!pick || this.state.phase !== 'playing') return;
    const before = this.state.seq;
    // A question the phone's owner must answer (asking, or the answer being performed) is theirs: CPU seats wait for it.
    const spin = this.rs?.spin;
    if (spin && (spin.step === 'pick' || spin.step === 'perform') && spin.asker === this.screen) return;
    for (const s of this.state.seats) {
      if (!s.plays || s.id === this.screen) continue;
      const intent = pick(this.state.def, this.state, this.rs, s.id, this.rng, this.botMemory);
      if (!intent) continue;
      const owner = this.viewer;
      this.viewer = s.id;
      try {
        this.send({ type: 'intent', reqId: `cpu-${before}-${s.id}`, intent });
      } finally {
        this.viewer = owner;
      }
      if (this.state.seq === before) this.botStalledAt = before; // refused: wait for the table to change
      this.kickBots();
      return;
    }
    if (this.rs?.same || this.rs?.speed || this.rs?.ten) this.kickBots(); // a race: nobody has seen it yet, so they look again
  }

  /** Remember the game before a player's change, so Undo can go back to it. */
  private checkpoint() {
    if (this.viewer !== this.screen) return; // a computer player's move: Undo goes back to before the person's own
    this.undoStack = [...this.undoStack.slice(1 - UNDO_MAX), this.frame()];
  }

  send(msg: ClientMsg): void {
    if (msg.type === 'hello') return this.welcome();
    if (msg.type === 'resync') return this.emit({ type: 'snapshot', snapshot: this.engine.redactState(this.state, this.screen) });
    if (msg.type === 'draw') return; // Draw & Guess is online only
    const reject = (reason: string) => this.emit({ type: 'reject', reqId: msg.reqId, reason });
    const ri = RulesIntentSchema.safeParse(msg.intent);
    if (ri.success) {
      if (!this.rs) return reject('this game has no rules');
      const r = applyRulesIntent(this.state.def, this.state, this.rs, this.viewer, ri.data, this.now());
      if (!r.ok) return reject(r.reason);
      this.checkpoint();
      this.commit([], this.viewer, msg.reqId, { out: r, action: actionOf(ri.data) });
      return this.onChange?.();
    }
    const parsed = GameIntentSchema.safeParse(msg.intent);
    if (!parsed.success) return reject('Not available in local play');
    const intent: GameIntent = parsed.data;
    const v = this.rs ? checkIntent(this.state.def, this.state, this.rs, this.viewer, intent) : null;
    if (v?.verdict === 'block') return reject(v.messages.join('; '));
    const res = this.engine.apply(this.state, this.viewer, intent, this.rng);
    if (!res.ok) return reject(res.reason);
    this.checkpoint();
    this.commit(res.events, this.viewer, msg.reqId, v?.verdict === 'warn' ? { flag: v } : undefined);
    this.onChange?.();
  }

  /**
   * Pass-and-play: act and view as another seat. The welcome carries the state from a few events back and those
   * events follow, redacted for the new seat, so their log shows what just happened (e.g. the bluff call they missed).
   */
  actAs(seat: SeatId): void {
    if (this.picker) return; // test mode: the CPU seats play the handed-over turns, and the phone stays with its owner
    this.viewer = seat;
    this.screen = seat;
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
    const role = this.seats.find((s) => s.id === this.screen)!.role;
    this.emit({ type: 'welcome', seat: this.screen, role, seatToken: `local:${this.screen}`, snapshot: this.engine.redactState(at, this.screen) });
  }

  /** Mirrors apps/server Room.commit: every event goes through afterEvent, rule intents run as the system, then a `rules` event if the view changed. */
  private commit(bodies: EventBody[], actor: SeatId | null, reqId?: string, step?: Step) {
    const queue: RuleIntent[] = [];
    const push = (body: EventBody, who: SeatId | null) => {
      const event = { ...body, seq: this.state.seq + 1, at: this.now(), actor: who } as Event;
      const before = this.state;
      this.state = this.engine.reduce(before, event);
      this.history = [...this.history.slice(1 - REPLAY), [event, before]];
      this.emit({ type: 'event', event: this.engine.redactEvent(event, this.screen, before), ...(reqId && { reqId }) });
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
    this.kickBots();
  }

  private emit(msg: ServerMsg) {
    for (const cb of this.listeners) cb(msg);
  }
}
