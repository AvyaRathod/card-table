import { DurableObject } from 'cloudflare:workers';
import {
  ClientMsg,
  ROOM_INTENT_TYPES,
  RULES_INTENT_TYPES,
  type ErrorCode,
  type Event,
  type DrawOp,
  type EventBody,
  type GameDef,
  type GameIntent,
  type GameState,
  type Intent,
  type Night,
  type RedactedEvent,
  type RoomIntent,
  type RulesAction,
  type RulesIntent,
  type Seat,
  type SeatId,
  type ServerMsg,
} from '@cardtable/schema';
import {
  type RuleIntent,
  type RulesOut,
  type RulesState,
  type Verdict,
  actionOf,
  afterEvent,
  applyRulesIntent,
  checkIntent,
  deadline,
  playsToLast,
  skipTurn,
  startRules,
  viewOf,
} from '@cardtable/rules';
import { gameOfDef } from '@cardtable/templates';
import postgres from 'postgres';
import { type Play, savePlay } from './admin';
import { cryptoRng, engine } from './engine';
import { reportError } from './errors';
import type { Env } from './index';

const SNAP_EVERY = 50; // full GameState saved at every multiple of this seq
const MAX_GAP = 200; // resume further behind than this gets a snapshot instead of events
/** Most drawing steps kept a turn (a drawing past it stops growing; clear or undo still work). */
const MAX_DRAW_OPS = 1500;
/** Draw & Guess: the current turn's drawing. */
type Drawing = { turn: number; ops: DrawOp[] };
const REQ_KEEP = 50; // reqIds remembered per seat
const JOIN_LIMIT = 40; // join attempts per IP per room per minute; a whole party shares one Wi-Fi address
/** A room nobody has been connected to for this long is deleted, so its code and storage are freed. */
export const ROOM_TTL_MS = 30 * 86_400_000;

/**
 * `turnSeconds` null = no turn timer; `gmTimeoutSeconds` = how long the GM must be gone before the successor takes over
 * or players may vote; `successor` = seat the GM pre-chose to take over; `game` = number of the room's current game
 * (absent = the first), so a phone that slept through a new game can't apply the old one's events to it; `def` = absent
 * until a game night's host picks the first game; `phones` = which seats are phones at the cafe's table (`phone` '' = it
 * left), with their seat token; `asks` = staff took a phone out, so everyone who comes by the room's link needs the host's yes.
 */
type Meta = { code: string; def?: GameDef; night?: NightLog; seats: Seat[]; nextSeat: number; closed: boolean; turnSeconds: number | null; gmTimeoutSeconds: number; successor?: SeatId | null; game?: number; late?: Seat[]; gone?: SeatId[]; autoJoin?: boolean; barred?: string[]; table?: TableRef; phones?: Record<SeatId, { phone: string; token: string }>; asks?: true };
/** The partner cafe's table this room belongs to; absent for every other room. */
export type TableRef = { cafeId: string; tableId: string; sessionId: string };
/** What the cafe's Floor hears about its table's room, whole every time; `at` tells which of two is newer. Phones are the Floor's own ids. */
export type RoomReport = {
  at: number;
  code: string;
  /** The host's name. */
  host: string;
  /** Phones of the table connected to the room. */
  phones: string[];
  /** Phones the host took out. */
  out: string[];
  /** Other people connected and seated: friends who came by the room's link. */
  remote: number;
  game: {
    id: string;
    gameId: string;
    name: string;
    players: number;
    atTable: string[];
    startedAt: number;
    state: 'playing' | 'paused' | 'ended';
    /** Once it has ended. `id` = the phone, or for a friend elsewhere their seat in this room. */
    result?: Played[];
  } | null;
};
/** Past this many seats the host is asked again, whatever `autoJoin` says: no game seats more. */
const AUTO_SEATS = 40;
const nameKey = (name: string) => name.trim().toLowerCase();
/** The host removed or refused `name`: they are not seated again without the host's say. */
const barName = (m: Meta, name: string): Meta => ({ ...m, barred: [...new Set([...(m.barred ?? []), nameKey(name)])].slice(-50) });
/** A game night so far: finished games, and every name that played (someone removed later keeps their wins). `startedAt` = the current game's start. */
export type NightLog = { games: { name: string; winners: SeatId[]; players: SeatId[] }[]; names: Record<SeatId, string>; startedAt?: number; ended?: true };
/** A game that ends sooner than this without a winner was a false start (wrong game picked): it isn't counted. */
const FALSE_START_MS = 2 * 60_000;
/** Per-socket identity, survives hibernation. `seat` once seated, `joinId`+`name` while waiting in the lobby, `ok` = let in, seated when the game ends. */
type Att = { ip: string; seat?: SeatId; joinId?: string; name?: string };
/** Remembered outcome of one reqId: the events as the sender saw them, or the refusal. */
type ReqResult = { reqId: string; events: RedactedEvent[]; reason?: string };
/**
 * What the rules add to a commit: `start` = run startRules after the setup events; `flag` = a Warn verdict on the
 * first event; `out` = a rules step already taken (applyRulesIntent, skipTurn); `action` = the RulesIntent behind it.
 */
type Step = { start?: true; flag?: Verdict; out?: RulesOut; action?: RulesAction };
type Result = { ok: true; events: EventBody[]; rules?: Step } | { ok: false; reason: string };

const pad = (n: number) => String(n).padStart(10, '0');
const evKey = (seq: number) => `ev:${pad(seq)}`;
const snapKey = (seq: number) => `snap:${pad(Math.floor(seq / SNAP_EVERY) * SNAP_EVERY)}`;
export const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
const isRoomIntent = (i: Intent): i is RoomIntent => ROOM_INTENT_TYPES.has(i.type);
const isRulesIntent = (i: Intent): i is RulesIntent => RULES_INTENT_TYPES.has(i.type);
/** Games with a turn pattern or rule blocks run packages/rules; others keep the plain table protocol. */
const hasRules = (def: GameDef) => def.turn !== undefined || !!def.rules?.length;
/** Rounds begun so far. Games that go by turns (a guesser, a drawer, a question) count those; one without rounds is one. */
const roundsOf = (rs: RulesState | null) => Math.max(1, rs?.guess?.turn ?? rs?.draw?.turn ?? rs?.twotruths?.turn ?? rs?.round ?? 1);
/** The night with the game that just ended in `s` added to it. */
function logGame(night: NightLog, s: GameState): NightLog {
  const { startedAt = 0, ...rest } = night;
  return addGame(rest, { name: s.def.name, startedAt, players: playedIn(s) });
}
export type Played = { id: string; name: string; won: boolean };
function playedIn(s: GameState): Played[] {
  // Bluff lists everyone who got out, in order; only the first one won.
  const named = playsToLast(s.def) ? (s.rules?.winners ?? []).slice(0, 1) : (s.rules?.winners ?? []);
  return s.seats.filter((x) => x.plays).map((x) => ({ id: x.id, name: x.name, won: named.includes(x.id) }));
}
export function addGame(rest: NightLog, { name, startedAt, players }: { name: string; startedAt: number; players: Played[] }): NightLog {
  const winners = players.filter((p) => p.won).map((p) => p.id);
  if (!winners.length && Date.now() - startedAt < FALSE_START_MS) return rest;
  return {
    ...rest,
    games: [...rest.games, { name, winners, players: players.map((p) => p.id) }],
    names: { ...rest.names, ...Object.fromEntries(players.map((p) => [p.id, p.name])) },
  };
}
/** What phones are told: each player's wins, most first. */
export const nightView = (n: NightLog): Night => ({
  games: n.games.map(({ name, winners }) => ({ name, winners })),
  scores: Object.entries(n.names)
    .map(([seat, name]) => ({ seat, name, wins: n.games.filter((g) => g.winners.includes(seat)).length, played: n.games.filter((g) => g.players.includes(seat)).length }))
    .sort((a, b) => b.wins - a.wins || a.played - b.played),
  ended: !!n.ended,
});
const send = (ws: WebSocket, msg: ServerMsg) => {
  try {
    ws.send(JSON.stringify(msg));
  } catch {} // socket already closing; it will resync on reconnect
};

/**
 * One game room. Storage (DO KV):
 *   meta           Meta (def, lobby seats, closed flag)
 *   tok:<token>    SeatId — seat tokens stored plain: storage already holds every hidden card, so a reader wins anyway
 *                  `gone`: left after the game ended, whose own seat list is closed by then; cleared with the next game
 *                  `late`: let in during or after a game, seated from the next one; `autoJoin`: seat people without asking the GM,
 *                  except the names in `barred`
 *   head           seq of the last committed event (present once started)
 *   ev:<seq>       committed Event (full log, never trimmed)
 *   snap:<seq>     GameState at seq 0 (init) and every SNAP_EVERY
 *   req:<seat>     last REQ_KEEP ReqResults for that seat
 *   gmGoneAt       ms when the GM's last socket closed (absent while connected)
 *   play           Play: what this game counts as for the admin (game_plays table)
 *   emptyAt        ms when the last phone left (absent while any is connected); ROOM_TTL_MS later the room is deleted
 *   votes          {voter: candidate} GM votes cast while the GM is away
 *   turnAt         ms when the running turn timer expires (absent when no timer is running), or the rules' own deadline
 *                  whatever turnSeconds says (packages/rules `deadline`: a bluff-call window, the auction winner's
 *                  trump/partner pick, the pause between rounds)
 *   rules          RulesState at `head` (games with `turn`/`rules` only), written in the same transaction as the events.
 *                  Stored, not rebuilt by replaying afterEvent: RulesIntents (claim, pass…) change it without events
 *                  that carry their private details, so the log alone can't reproduce it.
 * The single DO alarm is set to the earliest of turnAt, the successor's takeover time (gmGoneAt + gmTimeoutSeconds) and
 * the empty room's deletion (emptyAt + ROOM_TTL_MS), and to nothing otherwise.
 */
export class Room extends DurableObject<Env> {
  meta?: Meta;
  state: GameState | null = null;
  /** Rules engine state; null in games without rules (and before start). */
  rs: RulesState | null = null;
  /** Draw & Guess: the drawing for the turn up now (kept beside the log, not in it). */
  drawing: Drawing | null = null;
  /** Cap on rule-triggered intents per user intent; past it the rules stop and log a note (the GM takes over). */
  maxRuleIntents = 300;
  // In-memory copies of the small keys above (lobby() is sync and reads them).
  gmGoneAt?: number;
  emptyAt?: number;
  play?: Play;
  /** The last report the Floor got, so only news is sent. */
  told?: string;
  votes: Record<SeatId, SeatId> = {};
  turnAt?: number;
  // shortcut: rate-limit counters live in memory and reset when the room hibernates; persist them if abuse shows up.
  joins = new Map<string, { n: number; t: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => this.load());
  }

  /** Cold start: latest snapshot + tail of the log. */
  async load() {
    const m = await this.ctx.storage.get(['meta', 'gmGoneAt', 'emptyAt', 'votes', 'turnAt', 'rules', 'drawing', 'play']);
    this.meta = m.get('meta') as Meta | undefined;
    this.rs = (m.get('rules') as RulesState | undefined) ?? null;
    this.gmGoneAt = m.get('gmGoneAt') as number | undefined;
    this.emptyAt = m.get('emptyAt') as number | undefined;
    this.votes = (m.get('votes') as Record<SeatId, SeatId> | undefined) ?? {};
    this.turnAt = m.get('turnAt') as number | undefined;
    this.play = m.get('play') as Play | undefined;
    this.drawing = (m.get('drawing') as Drawing | undefined) ?? null;
    const head = await this.ctx.storage.get<number>('head');
    this.state = head === undefined ? null : await this.stateAt(head);
  }

  async stateAt(seq: number, onEvent?: (e: Event, before: GameState) => void): Promise<GameState> {
    let s = (await this.ctx.storage.get<GameState>(snapKey(seq)))!;
    const tail = await this.ctx.storage.list<Event>({ prefix: 'ev:', start: evKey(s.seq + 1) });
    for (const e of tail.values()) {
      if (e.seq > seq && !onEvent) break;
      onEvent?.(e, s);
      s = engine.reduce(s, e);
    }
    return s;
  }

  /** RPC from the Worker. Returns the GM's seat token, or null if the code is taken. Without `def` it is a game night: the game is picked in the room. */
  async create(code: string, def: GameDef | null, name: string, plays: boolean, turnSeconds: number | null = null, gmTimeoutSeconds = 60): Promise<string | null> {
    if (this.meta) return null;
    const token = newToken();
    this.meta = { code, ...(def ? { def } : { night: { games: [], names: {} } }), seats: [{ id: 's1', name, role: 'gm', plays }], nextSeat: 2, closed: false, turnSeconds, gmTimeoutSeconds };
    this.emptyAt = Date.now();
    await this.ctx.storage.put({ meta: this.meta, [`tok:${token}`]: 's1', emptyAt: this.emptyAt });
    await this.schedule();
    return token;
  }

  /** RPC: the cafe's table this room belongs to, if any. */
  tableOf(): TableRef | null {
    return this.meta?.table ?? null;
  }

  // ---- A partner cafe's table: RPC from its Floor. `sessionId` guards each one: a room that has left the table is left alone.

  /** A game night for a table, hosted by its first phone. Null = the code is taken. */
  async createForTable(code: string, table: TableRef, phone: string, name: string): Promise<string | null> {
    const token = await this.create(code, null, name, true);
    if (!token) return null;
    this.meta = { ...this.meta!, table, phones: { s1: { phone, token } } };
    await this.ctx.storage.put('meta', this.meta);
    return token;
  }

  /**
   * A seat for a phone that is at the table, whatever `autoJoin` says; its own seat again if it has one. `gone` = this room is
   * over or no longer the table's; `removed` = the host took this phone out; `playing` = a game is on, so nobody new comes in.
   */
  async seatFromTable(sessionId: string, phone: string, name: string): Promise<{ token: string; host: boolean } | 'gone' | 'removed' | 'playing'> {
    if (!this.atTable(sessionId) || this.meta!.closed) return 'gone';
    const had = this.phoneSeat(phone);
    if (had) return this.seats().some((s) => s.id === had) ? { token: this.meta!.phones![had]!.token, host: had === this.gm() } : 'removed';
    if (this.running()) return 'playing';
    const puts: Record<string, unknown> = {};
    const { seat, token } = this.addSeat(name, true, puts);
    puts.meta = this.meta = { ...this.meta!, phones: { ...this.meta!.phones, [seat.id]: { phone, token } } };
    await this.ctx.storage.put(puts);
    this.lobby();
    return { token, host: false };
  }

  /** Is this phone playing in a game that is still on? */
  inGame(sessionId: string, phone: string): boolean {
    const seat = this.atTable(sessionId) ? this.phoneSeat(phone) : undefined;
    return !!seat && this.running() && this.state!.seats.some((s) => s.id === seat);
  }

  /**
   * Staff took this phone away, or (`moved`) it left the room but not the table: its seat and token go. A host's place
   * goes to someone else; with nobody left the room is gone.
   */
  async kickPhone(sessionId: string, phone: string, moved = false): Promise<void> {
    const seat = this.atTable(sessionId) ? this.phoneSeat(phone) : undefined;
    if (!seat) return;
    // The host had taken it out: that stays known, or going to another room and back would undo it.
    if (moved && !this.seats().some((s) => s.id === seat)) return;
    await this.ctx.storage.delete(`tok:${this.meta!.phones![seat]!.token}`);
    await this.forgetPhone(sessionId, phone, moved ? undefined : true);
    if (this.seats().some((s) => s.id === seat)) await this.giveUp(seat, moved); // else the host had removed it already
  }

  /** `seat` goes, in a game too. A host's place goes to someone else; with nobody left the room is gone. `itself`: nobody took it out. */
  private async giveUp(seat: SeatId, itself: boolean) {
    const others = this.seats().filter((s) => s.id !== seat);
    if (!others.length) return this.close();
    const playing = (id: SeatId) => !this.running() || this.state!.seats.some((s) => s.id === id);
    if (seat === this.gm()) {
      const on = this.connected();
      const here = others.filter((s) => on.has(s.id));
      const next = [...here.filter((s) => s.id === this.meta!.successor), ...here, ...others].find((s) => playing(s.id));
      if (next) await this.transfer(seat, next.id);
      else {
        // Only people waiting for the next game are left: this one can't go on without its host.
        this.closeSeat(seat);
        await this.toLobby({ seats: others.map((s, i) => (i ? s : { ...s, role: 'gm' as const })), successor: null });
        await this.clearAway(others[0]!.id);
        return;
      }
    }
    if (this.running() && playing(seat)) {
      const res = engine.apply(this.state!, null, { type: 'remove', seat }, cryptoRng);
      if (!res.ok) throw new Error(`could not remove a seat: ${res.reason}`);
      await this.commit(res.events, null, {}, undefined, undefined, itself);
      return;
    }
    this.closeSeat(seat);
    const without = (list?: Seat[]) => list?.filter((s) => s.id !== seat);
    if (itself && this.state && !this.running()) {
      // The others may still be looking at the results.
      this.meta = { ...this.meta!, late: without(this.meta!.late), gone: [...(this.meta!.gone ?? []), seat], successor: this.meta!.successor === seat ? null : this.meta!.successor };
      await this.ctx.storage.put('meta', this.meta);
      this.lobby();
    } else if (this.state && !this.running()) await this.toLobby({ seats: without(this.seats())! }); // a finished game takes no more events
    else {
      this.meta = { ...this.meta!, seats: without(this.meta!.seats)!, late: without(this.meta!.late), successor: this.meta!.successor === seat ? null : this.meta!.successor };
      await this.ctx.storage.put('meta', this.meta);
      this.lobby();
    }
  }

  /** The phone is no longer at the table, but keeps its seat in the room. `asks`: see Meta. */
  async forgetPhone(sessionId: string, phone: string, asks?: true) {
    const seat = this.atTable(sessionId) ? this.phoneSeat(phone) : undefined;
    if (!seat) return;
    const { phones, ...meta } = this.meta!;
    // Left in the list without its id, so it isn't counted as a friend from elsewhere.
    this.meta = { ...meta, phones: { ...phones, [seat]: { ...phones![seat]!, phone: '' } }, ...(asks && { asks }) };
    await this.ctx.storage.put('meta', this.meta);
    this.tellFloor();
  }

  /** The group is done with the table: the room and any game go on, belonging to no table. */
  async leaveTable(sessionId: string) {
    if (!this.atTable(sessionId)) return;
    this.meta = { ...this.meta!, table: undefined, phones: undefined };
    await this.ctx.storage.put('meta', this.meta);
  }

  /** Staff restarted the table: the room is deleted, so no seat token, code or join request works again. */
  async closeForTable(sessionId: string) {
    if (this.atTable(sessionId)) await this.close();
  }

  private async close() {
    for (const { ws } of this.sockets()) this.fail(ws, 'room-closed');
    await this.wipe();
  }

  /**
   * RPC from the Worker, for a phone that wants to make another room: what it is in this one, by its seat token. `table` = it sits at
   * the cafe's table this room belongs to. Null = it isn't in the room: no such room, the seat is gone, or the night or its stay is over.
   */
  async roleOf(token: string): Promise<'host' | 'player' | 'table' | null> {
    const seat = this.meta && (await this.ctx.storage.get<SeatId>(`tok:${token}`));
    if (!seat || this.meta!.night?.ended || !this.seats().some((s) => s.id === seat)) return null;
    const phone = this.meta!.table && this.meta!.phones?.[seat];
    if (phone) return phone.phone ? 'table' : null;
    return seat === this.gm() ? 'host' : 'player';
  }

  /** RPC from the Worker: the host closes the room for everyone; anyone else gives up their seat. False = still in it. */
  async quit(token: string): Promise<boolean> {
    const role = await this.roleOf(token);
    if (role === 'host') await this.close();
    if (role === 'player') await this.intent((await this.ctx.storage.get<SeatId>(`tok:${token}`))!, crypto.randomUUID(), { type: 'leave' });
    return role !== 'table' && (await this.roleOf(token)) === null;
  }

  /** RPC: how the room is now; null = it is no longer this table's. */
  reportTo(sessionId: string): RoomReport | null {
    return this.atTable(sessionId) ? this.report() : null;
  }

  private atTable(sessionId: string): boolean {
    return this.meta?.table?.sessionId === sessionId;
  }

  private phoneSeat(phone: string): SeatId | undefined {
    return Object.entries(this.meta?.phones ?? {}).find(([, p]) => p.phone === phone)?.[0];
  }

  private closeSeat(seat: SeatId) {
    for (const { ws, att } of this.sockets()) if (att.seat === seat) this.fail(ws, 'denied', 'removed by the GM');
  }

  private report(except?: WebSocket): RoomReport {
    const phones = this.meta!.phones ?? {};
    const on = [...this.connected(except)].filter((id): id is SeatId => !!id);
    const { play, state } = this;
    const idOf = (seat: SeatId) => phones[seat]?.phone || `${this.meta!.code}:${seat}`;
    return {
      at: Date.now(),
      code: this.meta!.code,
      host: this.seats().find((s) => s.role === 'gm')?.name ?? '',
      phones: on.flatMap((id) => phones[id]?.phone || []),
      out: Object.entries(phones).flatMap(([id, p]) => (p.phone && !this.seats().some((s) => s.id === id) ? [p.phone] : [])),
      remote: on.filter((id) => !phones[id]).length,
      game: play && state ? {
        id: play.id, gameId: play.gameId, name: state.def.name, players: play.players, startedAt: play.startedAt, state: state.phase,
        atTable: state.seats.flatMap((s) => (s.plays && phones[s.id]?.phone) || []),
        ...(state.phase === 'ended' && { result: playedIn(state).map((p) => ({ ...p, id: idOf(p.id) })) }),
      } : null,
    };
  }

  /** News for the cafe's Floor. Never holds the room up; a few tries, as a lost "last phone left" would keep its play clock running. */
  tellFloor(except?: WebSocket) {
    const table = this.meta?.table;
    if (!table) return;
    const report = this.report(except);
    const said = JSON.stringify({ ...report, at: 0 });
    if (said === this.told) return;
    this.told = said;
    const tell = async () => {
      for (let i = 0; ; i++) {
        try {
          return await this.env.FLOOR.get(this.env.FLOOR.idFromName(table.cafeId)).fromRoom(table.tableId, table.sessionId, report);
        } catch (err) {
          if (i === 3) {
            this.told = undefined;
            return reportError(this.env, err, { where: 'room.tellFloor' });
          }
          await scheduler.wait(1000 * 2 ** i);
        }
      }
    };
    this.ctx.waitUntil(tell());
  }

  /** Nothing of the room is left; its code is free again. */
  private async wipe() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.meta = this.turnAt = this.gmGoneAt = this.emptyAt = this.play = this.told = undefined;
    this.state = this.rs = this.drawing = null;
    this.votes = {};
  }

  /**
   * RPC from the Worker: the GM (by seat token) takes the table back to the lobby, everyone still seated, to play the same
   * game again or, with `next`, another one. Only between games: before the start or after the end.
   */
  async nextGame(token: string, next?: { def: GameDef; turnSeconds: number | null }): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
    if (!this.meta) return { ok: false, status: 404, error: 'there is no room with that code' };
    const seat = await this.ctx.storage.get<SeatId>(`tok:${token}`);
    if (!seat || seat !== this.gm()) return { ok: false, status: 403, error: 'only the host can start the next game' };
    if (this.state && this.state.phase !== 'ended') return { ok: false, status: 409, error: 'finish the current game first' };
    if (this.meta.night?.ended) return { ok: false, status: 409, error: 'this game night is over' };
    if (!next && !this.meta.def) return { ok: false, status: 400, error: 'pick a game' };
    await this.toLobby(next);
    return { ok: true };
  }

  /** Drop the finished game (if any) and take everyone back to the lobby, with `change` made to the room. */
  async toLobby(change: Partial<Meta> = {}) {
    const old = ['head', 'rules', 'drawing', 'turnAt', 'votes'];
    for (const prefix of ['ev:', 'snap:', 'req:']) old.push(...(await this.ctx.storage.list({ prefix })).keys());
    // Seats as the finished game left them: removals and a new GM happened there, not in the lobby's list.
    const meta: Meta = { ...this.meta!, seats: this.seats(), closed: false, ...change, late: undefined, gone: undefined, game: (this.meta!.game ?? 1) + 1 };
    await this.ctx.storage.transaction(async (txn) => {
      for (let i = 0; i < old.length; i += 128) await txn.delete(old.slice(i, i + 128)); // 128 keys a call at most
      await txn.put('meta', meta);
    });
    this.meta = meta;
    this.state = this.rs = this.drawing = null;
    this.votes = {};
    this.turnAt = undefined;
    await this.schedule();
    for (const { ws, att } of this.sockets()) if (att.seat) send(ws, { type: 'reset', game: meta.game! });
    this.lobby();
  }

  async fetch(req: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    if (!this.meta) {
      // Said over the socket: a browser can't read an HTTP status on an upgrade, so a mistyped code would retry forever.
      server.accept();
      this.fail(server, 'room-not-found');
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ ip: req.headers.get('CF-Connecting-IP') ?? 'local' } satisfies Att);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    try {
      return await this.message(ws, raw);
    } catch (err) {
      this.ctx.waitUntil(reportError(this.env, err, { where: 'room.message' }));
      throw err;
    }
  }

  private async message(ws: WebSocket, raw: string | ArrayBuffer) {
    if (!this.meta) return; // the room was closed under this socket
    let parsed;
    try {
      parsed = ClientMsg.safeParse(JSON.parse(raw as string));
    } catch {}
    if (!parsed?.success) return send(ws, { type: 'error', code: 'bad-message', message: 'unreadable message' });
    const msg = parsed.data;
    const att = ws.deserializeAttachment() as Att;
    if (msg.type === 'hello') return this.hello(ws, att, msg);
    if (!att.seat) return send(ws, { type: 'error', code: 'bad-message', message: 'not seated' });
    if (msg.type === 'resync') return this.sync(ws, att.seat, msg.fromSeq);
    if (msg.type === 'draw') return this.draw(ws, att.seat, msg.turn, msg.op);
    return this.intent(att.seat, msg.reqId, msg.intent);
  }

  async webSocketClose(ws: WebSocket) {
    if (!this.meta) return;
    const { seat } = ws.deserializeAttachment() as Att;
    if (!this.sockets(ws).length) {
      await this.ctx.storage.put('emptyAt', (this.emptyAt = Date.now()));
      await this.schedule();
    }
    if (seat && seat === this.gm() && !this.connected(ws).has(seat) && this.gmGoneAt === undefined) {
      await this.ctx.storage.put('gmGoneAt', (this.gmGoneAt = Date.now()));
      await this.schedule();
    }
    this.lobby(ws);
  }

  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws);
  }

  /**
   * One alarm, three deadlines. Turn timer expired: the system skips the current player. GM gone past the timeout with a
   * successor set: the successor becomes GM. Both are applied with the GM's rights and logged with actor null.
   * Nobody here for ROOM_TTL_MS: the room is deleted.
   */
  async alarm() {
    try {
      return await this.timers();
    } catch (err) {
      this.ctx.waitUntil(reportError(this.env, err, { where: 'room.alarm' }));
      throw err;
    }
  }

  private async timers() {
    const now = Date.now();
    if (this.emptyAt !== undefined && this.emptyAt + ROOM_TTL_MS <= now && !this.sockets().length) {
      return this.wipe();
    }
    const s = this.state;
    if (s && this.turnAt !== undefined && this.turnAt <= now) {
      const live = s.phase === 'playing' && s.turn;
      if (live && this.rs) {
        // The pattern moves the turn on (skips, direction, open prompts), not the engine's plain skip.
        await this.commit([], null, {}, undefined, { out: skipTurn(s.def, s, this.rs) });
        await this.armTimer();
      } else {
        const res = live ? engine.apply(s, null, { type: 'skip' }, cryptoRng) : null;
        if (res?.ok) await this.commit(res.events, null, {});
        else await this.armTimer();
      }
    }
    const at = this.handoverAt();
    const gm = this.gm();
    if (at !== null && at <= now && gm && !this.connected().has(gm)) await this.transfer(gm, this.meta!.successor!);
    await this.schedule();
  }

  /** Make `to` the GM in place of `from`: a gmChanged event during a game, else a role swap in the lobby (a finished game takes no more events, so its room goes back there). */
  async transfer(from: SeatId, to: SeatId) {
    if (this.state && this.state.phase !== 'ended') {
      const res = engine.apply(this.state, from, { type: 'handover', seat: to }, cryptoRng);
      if (res.ok) await this.commit(res.events, null, {});
      return;
    }
    const meta = this.meta!;
    const seats = this.seats().map((x) => ({ ...x, role: x.id === to ? ('gm' as const) : x.id === from ? ('player' as const) : x.role }));
    if (this.state) {
      await this.clearAway(to);
      return this.toLobby({ seats, successor: null });
    }
    this.meta = { ...meta, seats, successor: null };
    await this.ctx.storage.put('meta', this.meta);
    await this.clearAway(to);
    this.lobby();
  }

  /** New GM: drop votes, and the leave time unless the new GM is also away. */
  async clearAway(newGm: SeatId) {
    this.votes = {};
    this.gmGoneAt = this.connected().has(newGm) ? undefined : Date.now();
    await this.ctx.storage.delete('votes');
    if (this.gmGoneAt === undefined) await this.ctx.storage.delete('gmGoneAt');
    else await this.ctx.storage.put('gmGoneAt', this.gmGoneAt);
  }

  /** When the successor takes over, or null if no successor, the GM is here, or the night is over. */
  handoverAt(): number | null {
    const m = this.meta;
    if (m?.night?.ended) return null;
    return m?.successor && this.gmGoneAt !== undefined ? this.gmGoneAt + (m.gmTimeoutSeconds ?? 60) * 1000 : null;
  }

  /** Point the single DO alarm at the earliest pending deadline, or clear it. */
  async schedule() {
    const due = [this.turnAt, this.handoverAt(), this.emptyAt === undefined ? null : this.emptyAt + ROOM_TTL_MS].filter((t): t is number => typeof t === 'number');
    if (due.length) await this.ctx.storage.setAlarm(Math.min(...due));
    else await this.ctx.storage.deleteAlarm();
  }

  seats(): Seat[] {
    if (!this.state) return this.meta!.seats;
    const { gone, late } = this.meta!;
    return [...(gone ? this.state.seats.filter((s) => !gone.includes(s.id)) : this.state.seats), ...(late ?? [])];
  }

  gm(): SeatId | undefined {
    return this.seats().find((s) => s.role === 'gm')?.id;
  }

  /** Sockets, minus `except` (a socket that is closing right now). */
  sockets(except?: WebSocket) {
    return this.ctx.getWebSockets().flatMap((ws) => (ws === except ? [] : [{ ws, att: ws.deserializeAttachment() as Att }]));
  }

  connected(except?: WebSocket): Set<SeatId | undefined> {
    return new Set(this.sockets(except).map((s) => s.att.seat));
  }

  fail(ws: WebSocket, code: ErrorCode, message: string = code) {
    send(ws, { type: 'error', code, message });
    ws.close(4000, code);
  }

  limited(ip: string): boolean {
    const now = Date.now();
    const j = this.joins.get(ip);
    if (!j || now - j.t > 60_000) this.joins.set(ip, { n: 1, t: now });
    else if (++j.n > JOIN_LIMIT) return true;
    return false;
  }

  async hello(ws: WebSocket, att: Att, msg: Extract<ClientMsg, { type: 'hello' }>) {
    if (att.seat || att.joinId) return send(ws, { type: 'error', code: 'bad-message', message: 'already said hello' });
    if (msg.roomCode !== this.meta!.code) return this.fail(ws, 'room-not-found');
    if (this.emptyAt !== undefined) {
      this.emptyAt = undefined;
      await this.ctx.storage.delete('emptyAt');
      await this.schedule();
    }
    if (msg.seatToken) {
      const seat = await this.ctx.storage.get<SeatId>(`tok:${msg.seatToken}`);
      if (!seat || !this.seats().some((s) => s.id === seat)) return this.fail(ws, this.limited(att.ip) ? 'rate-limited' : 'bad-token');
      ws.serializeAttachment({ ip: att.ip, seat } satisfies Att);
      if (seat === this.gm() && (this.gmGoneAt !== undefined || Object.keys(this.votes).length)) {
        this.gmGoneAt = undefined;
        this.votes = {};
        await this.ctx.storage.delete(['gmGoneAt', 'votes']);
        await this.schedule(); // cancels a pending successor takeover
      }
      const game = this.meta!.game ?? 1;
      const slept = msg.lastSeq > 0 && (msg.game ?? 1) !== game; // it still holds an earlier game
      if (slept) send(ws, { type: 'reset', game });
      await this.sync(ws, seat, slept ? 0 : msg.lastSeq, msg.seatToken);
      return this.lobby();
    }
    if (this.limited(att.ip)) return this.fail(ws, 'rate-limited');
    if (this.meta!.closed) return this.fail(ws, 'room-closed');
    if (!msg.name) return this.fail(ws, 'bad-message', 'name required to join');
    ws.serializeAttachment({ ip: att.ip, joinId: newToken().slice(0, 8), name: msg.name } satisfies Att);
    await this.admit();
    this.lobby();
  }

  running(): boolean {
    return !!this.state && this.state.phase !== 'ended';
  }

  /** Seated without asking: the host wants that, and didn't just remove or refuse someone by this name. */
  welcomeIn(att: Att): boolean {
    const m = this.meta!;
    return !!m.autoJoin && !m.asks && !m.barred?.includes(nameKey(att.name!)) && this.seats().length < AUTO_SEATS;
  }

  /** A new seat and its token. Storage writes go into `puts`. */
  addSeat(name: string, plays: boolean, puts: Record<string, unknown>): { seat: Seat; token: string } {
    const meta = this.meta!;
    const token = newToken();
    const joined: Seat = { id: `s${meta.nextSeat}`, name, role: 'player', plays };
    // A running or finished game takes no new seats: they are kept beside it until the room is back in its lobby.
    const seats = this.state ? { late: [...(meta.late ?? []), joined] } : { seats: [...meta.seats, joined] };
    this.meta = { ...meta, ...seats, nextSeat: meta.nextSeat + 1, barred: meta.barred?.filter((n) => n !== nameKey(joined.name)) };
    puts.meta = this.meta;
    puts[`tok:${token}`] = joined.id;
    return { seat: joined, token };
  }

  /** Give a waiting phone its seat. Storage writes go into `puts`, the welcome into `after`. */
  seatJoiner(ws: WebSocket, att: Att, plays: boolean, puts: Record<string, unknown>, after: (() => void)[]) {
    const { seat: joined, token } = this.addSeat(att.name!, plays, puts);
    ws.serializeAttachment({ ip: att.ip, seat: joined.id } satisfies Att);
    after.push(() => send(ws, { type: 'welcome', seat: joined.id, role: 'player', seatToken: token, snapshot: null, ...this.gameNo() }));
  }

  /** Seat everyone waiting who needs no answer from the host. Nobody comes in during a game: they wait until it ends. */
  seatWaiting(puts: Record<string, unknown>, after: (() => void)[]) {
    if (this.meta!.night?.ended || this.running()) return;
    for (const { ws, att } of this.sockets()) if (att.joinId && this.welcomeIn(att)) this.seatJoiner(ws, att, true, puts, after);
  }

  /** seatWaiting, saved and answered here: for a new arrival or the end of a game. True if anyone got a seat. */
  async admit(): Promise<boolean> {
    const puts: Record<string, unknown> = {};
    const after: (() => void)[] = [];
    this.seatWaiting(puts, after);
    if (!after.length) return false;
    await this.ctx.storage.put(puts);
    for (const f of after) f();
    return true;
  }

  /**
   * Draw & Guess: the drawer's drawing step, relayed to every other phone and kept (this turn only) for phones that
   * connect later. Anyone else's, another turn's, or one past the cap is dropped silently.
   */
  async draw(from: WebSocket, seat: SeatId, turn: number, op: DrawOp) {
    const d = this.rs?.draw;
    if (d?.step !== 'draw' || d.drawer !== seat || d.turn !== turn) return;
    const cur = this.drawing?.turn === turn ? this.drawing : { turn, ops: [] };
    if (op.kind === 'line' && cur.ops.length >= MAX_DRAW_OPS) return;
    this.drawing = { turn, ops: [...cur.ops, op] };
    await this.ctx.storage.put('drawing', this.drawing);
    for (const { ws, att } of this.sockets(from)) if (att.seat) send(ws, { type: 'drawing', turn, ops: [op] });
  }

  /** The game number for a welcome; left out for a room's first game, so phones on an older app version still understand it. */
  gameNo() {
    return this.meta!.game ? { game: this.meta!.game } : {};
  }

  /** Bring a seat up to date: events after `lastSeq` if the gap is small, else a full snapshot. With `token`, wraps it in `welcome`. */
  async sync(ws: WebSocket, seat: SeatId, lastSeq: number, token?: string) {
    // Someone let in after the game ended has no part in it: they wait in the lobby for the next one.
    const st = this.state?.seats.some((s) => s.id === seat) ? this.state : null;
    const full = st !== null && (lastSeq === 0 || lastSeq > st.seq || st.seq - lastSeq > MAX_GAP);
    const snapshot = full ? engine.redactState(st, seat) : null;
    const turnAt = this.turnAt ?? null;
    if (token) send(ws, { type: 'welcome', seat, role: this.seats().find((s) => s.id === seat)!.role, seatToken: token, snapshot, turnAt, ...this.gameNo() });
    else if (snapshot) send(ws, { type: 'snapshot', snapshot, turnAt });
    const d = this.rs?.draw;
    if (d?.step === 'draw' && this.drawing?.turn === d.turn) send(ws, { type: 'drawing', turn: d.turn, ops: this.drawing.ops, reset: true });
    if (!st || full || lastSeq === st.seq) return;
    const missed: RedactedEvent[] = [];
    await this.stateAt(lastSeq, (e, before) => e.seq > lastSeq && missed.push(engine.redactEvent(e, seat, before)));
    for (const event of missed) send(ws, { type: 'event', event, turnAt });
  }

  lobby(except?: WebSocket) {
    const socks = this.sockets(except);
    const on = new Set(socks.map((s) => s.att.seat));
    const msg: ServerMsg = {
      type: 'lobby',
      seats: this.seats().map((s) => ({ ...s, connected: on.has(s.id) })),
      pending: socks.flatMap(({ att }) => (att.joinId && !this.running() && !this.welcomeIn(att) ? [{ joinId: att.joinId, name: att.name! }] : [])),
      successor: this.meta!.successor ?? null,
      votes: Object.values(this.votes).reduce<Record<string, number>>((n, c) => ((n[c] = (n[c] ?? 0) + 1), n), {}),
      ...(this.meta!.def && { game: { id: this.meta!.def.id, name: this.meta!.def.name } }),
      ...(this.meta!.night && { night: nightView(this.meta!.night) }),
      ...(this.state && (this.running() ? { playing: true } : { over: true })),
    };
    for (const { ws, att } of socks) if (att.seat) send(ws, msg);
    this.tellFloor(except);
  }

  async intent(seat: SeatId, reqId: string, intent: Intent) {
    const reqKey = `req:${seat}`;
    const done = (await this.ctx.storage.get<ReqResult[]>(reqKey)) ?? [];
    const prev = done.find((r) => r.reqId === reqId);
    if (prev) return this.reply(seat, reqId, prev);
    // A game goes on without its host; between games they end the night or hand over.
    if (intent.type === 'leave' && this.meta!.night && this.running() && seat === this.gm()) return this.giveUp(seat, true);

    const puts: Record<string, unknown> = {};
    const after: (() => void)[] = [];
    let actor: SeatId | null = intent.type === 'start' || intent.type === 'leave' ? null : seat;
    let res: Result;
    try {
      if (isRoomIntent(intent)) res = await this.roomIntent(seat, intent, puts, after);
      else if (intent.type === 'handover' && seat !== this.gm()) {
        res = await this.vote(seat, intent.seat);
        actor = null; // the table decided, not the voter
      } else if (!this.state) res = intent.type === 'remove' ? this.lobbyRemove(seat, intent.seat, puts, after) : { ok: false, reason: 'game not started' };
      else if (isRulesIntent(intent)) res = this.rulesIntent(seat, intent);
      else res = this.gameIntent(seat, intent);
    } catch (err) {
      this.ctx.waitUntil(reportError(this.env, err, { where: 'room.intent', game: this.state?.def.id, intent: intent.type }));
      res = { ok: false, reason: `engine error: ${(err as Error).message}` };
    }
    if (!res.ok) {
      const r = { reqId, events: [], reason: res.reason };
      await this.ctx.storage.put(reqKey, [...done, r].slice(-REQ_KEEP));
      return this.reply(seat, reqId, r);
    }
    await this.commit(res.events, actor, puts, { seat, reqId, done }, res.rules);
    for (const f of after) f();
    if (isRoomIntent(intent) || !this.state) this.lobby();
  }

  /** A player's game intent: rules check first (Block refuses, Warn applies and flags), then the engine. */
  gameIntent(seat: SeatId, intent: GameIntent): Result {
    const s = this.state!;
    if (!this.rs) return engine.apply(s, seat, intent, cryptoRng);
    const v = checkIntent(s.def, s, this.rs, seat, intent);
    if (v.verdict === 'block') return { ok: false, reason: v.messages.join('; ') };
    const res = engine.apply(s, seat, intent, cryptoRng);
    return res.ok && v.verdict === 'warn' ? { ...res, rules: { flag: v } } : res;
  }

  /** chooseSuit / chooseTrump / claim / challenge / pass: the rules decide; their intents are applied in commit. */
  rulesIntent(seat: SeatId, ri: RulesIntent): Result {
    const s = this.state!;
    if (!this.rs) return { ok: false, reason: 'this game has no rules' };
    const r = applyRulesIntent(s.def, s, this.rs, seat, ri, Date.now());
    return r.ok ? { ok: true, events: [], rules: { out: r, action: actionOf(ri) } } : r;
  }

  /**
   * Stamp and reduce in memory (pure), persist everything in one transaction (`undefined` deletes a key), only then broadcast.
   * With `req`, the sender's redacted copy is remembered under its reqId and sent with it.
   * In rules games every event goes through afterEvent and the intents the rules return are applied here too (system
   * actor, capped by maxRuleIntents), followed by ruleFlag notes and a `rules` event when the public view changed;
   * all of it commits atomically with the RulesState and reaches the sender under the same reqId.
   */
  async commit(bodies: EventBody[], actor: SeatId | null, puts: Record<string, unknown>, req?: { seat: SeatId; reqId: string; done: ReqResult[] }, step?: Step, leaving = false) {
    let s = this.state;
    let rs = this.rs;
    const committed: [Event, GameState][] = [];
    const queue: RuleIntent[] = [];
    const push = (body: EventBody, who: SeatId | null) => {
      const e = { ...body, seq: s!.seq + 1, at: Date.now(), actor: who } as Event;
      committed.push([e, s!]);
      s = engine.reduce(s!, e);
      puts[evKey(e.seq)] = e;
      if (e.seq % SNAP_EVERY === 0) puts[snapKey(e.seq)] = s;
      // A game night goes on: people arriving now wait for the next game instead of being turned away.
      if (e.kind === 'ended' && !this.meta!.night) puts.meta = { ...((puts.meta as Meta) ?? this.meta!), closed: true };
      if ((e.kind === 'gmChanged' || e.kind === 'seatRemoved') && e.seat === this.meta!.successor) puts.meta = { ...((puts.meta as Meta) ?? this.meta!), successor: null };
      // Someone who left by themselves may come back without the host's yes.
      if (e.kind === 'seatRemoved' && !leaving && e.seat !== req?.seat) puts.meta = barName((puts.meta as Meta) ?? this.meta!, committed.at(-1)![1].seats.find((x) => x.id === e.seat)?.name ?? '');
      if (rs && e.kind !== 'ruleFlag' && e.kind !== 'rules') take(afterEvent(s.def, s, rs, e), e.seq);
    };
    const note = (messages: string[], target?: number) => push({ kind: 'ruleFlag', verdict: 'note', ruleIds: [], messages, ...(target ? { target } : {}) }, null);
    const take = (o: RulesOut, target?: number) => {
      rs = o.rs;
      queue.push(...o.intents);
      if (o.log.length) note(o.log, target);
    };

    for (const body of bodies) push(body, actor);
    const first = committed[0]?.[0].seq;
    if (step?.flag && first) push({ kind: 'ruleFlag', verdict: 'warn', ruleIds: step.flag.ruleIds, messages: step.flag.messages, target: first }, null);
    if (step?.start) take(startRules(s!.def, s!));
    if (step?.out) take(step.out);
    // Rule-triggered intents run as the system (actor null) unless the rules name a seat (a claim's own move).
    for (let n = 0; rs && queue.length; n++) {
      if (n >= this.maxRuleIntents) {
        console.error(`room ${this.meta!.code}: rules stopped after ${n} automatic moves`, queue[0]);
        note([`rules stopped after ${n} automatic moves; the GM takes over`]);
        break;
      }
      const { actor: who, intent } = queue.shift()!;
      const r = engine.apply(s!, who, intent, cryptoRng);
      if (r.ok) for (const body of r.events) push(body, who);
      else note([`a rule's ${intent.type} was refused: ${r.reason}`]); // a wrong rule must never freeze the game
    }
    if (rs) {
      const view = viewOf(rs);
      if (step?.action || JSON.stringify(view) !== JSON.stringify(s!.rules))
        push({ kind: 'rules', view, ...(step?.action ? { action: step.action } : {}) }, step?.action ? actor : null);
      puts.rules = rs;
    }
    const over = committed.some(([e]) => e.kind === 'ended');
    if (over && this.meta!.night) {
      const m = (puts.meta as Meta) ?? this.meta!;
      puts.meta = { ...m, night: logGame(m.night!, s!) };
    }
    if (s) puts.head = s.seq;
    const rounds = roundsOf(rs);
    const count = this.play && (over || rounds > this.play.rounds) ? { ...this.play, rounds: Math.max(rounds, this.play.rounds) } : null;
    if (count) puts.play = count;
    const mine = req ? committed.map(([e, before]) => engine.redactEvent(e, req.seat, before)) : [];
    if (req) puts[`req:${req.seat}`] = [...req.done, { reqId: req.reqId, events: mine }].slice(-REQ_KEEP);
    await this.ctx.storage.transaction(async (txn) => {
      for (const [k, v] of Object.entries(puts)) await (v === undefined ? txn.delete(k) : txn.put(k, v));
    });
    const secs = this.meta!.turnSeconds;
    const timerMoved = deadline(rs, secs).key !== deadline(this.rs, secs).key; // e.g. a challenge window opened or closed
    this.state = s;
    this.rs = rs;
    if (puts.meta) this.meta = puts.meta as Meta;
    if (count) this.ctx.waitUntil(this.savePlay((this.play = count), over));
    const kinds = new Set(committed.map(([e]) => e.kind));
    for (const [e] of committed) if (e.kind === 'gmChanged') await this.clearAway(e.seat);
    if (kinds.has('turn') || kinds.has('phase') || kinds.has('ended') || timerMoved) await this.armTimer();
    else if (kinds.has('gmChanged') || kinds.has('seatRemoved')) await this.schedule();

    for (const { ws, att } of this.sockets()) {
      if (!att.seat || this.meta!.late?.some((x) => x.id === att.seat)) continue; // someone seated for the next game has no part in this one
      const turnAt = this.turnAt ?? null; // armed above, for the state after these events
      if (att.seat === req?.seat) for (const event of mine) send(ws, { type: 'event', event, reqId: req.reqId, turnAt });
      else for (const [e, before] of committed) send(ws, { type: 'event', event: engine.redactEvent(e, att.seat, before), turnAt });
    }
    // A removed seat hears its seatRemoved first, then loses its sockets (its token no longer matches a seat).
    for (const [e] of committed) if (e.kind === 'seatRemoved') for (const { ws, att } of this.sockets()) if (att.seat === e.seat) this.fail(ws, 'denied', 'removed by the GM');
    const seated = over && (await this.admit());
    if (kinds.has('seatRemoved') || kinds.has('gmChanged') || seated || over) this.lobby(); // over: also whoever waited at the door
    else if (kinds.has('phase')) this.tellFloor();
  }

  /** Count the game for the admin. Never holds the game up: a database that is down only costs the count. */
  async savePlay(play: Play, ended: boolean) {
    const sql = postgres(this.env.HYPERDRIVE.connectionString, { max: 1 });
    try {
      await savePlay(sql, play, ended);
    } catch (err) {
      await reportError(this.env, err, { where: 'room.savePlay', game: play.gameId });
    } finally {
      await sql.end({ timeout: 0 }); // at once: a socket still closing keeps the room from being unloaded
    }
  }

  /**
   * Restart the turn timer for the current turn, or clear it when nothing is ticking (no alarm keeps an idle room awake).
   * A rules deadline (challenge window, trump/partner pick, round pause) always ticks; on expiry the alarm's skipTurn acts.
   */
  async armTimer() {
    const t = deadline(this.rs, this.meta!.turnSeconds).seconds;
    this.turnAt = t && this.state?.phase === 'playing' && this.state.turn ? Date.now() + t * 1000 : undefined;
    if (this.turnAt === undefined) await this.ctx.storage.delete('turnAt');
    else await this.ctx.storage.put('turnAt', this.turnAt);
    await this.schedule();
  }

  /**
   * A non-GM `handover` is a vote, allowed once the GM has been gone gmTimeoutSeconds. A strict majority of the
   * connected seated players for the same seat transfers the GM role. A vote short of that is answered with a
   * reject ("vote recorded") because nothing changed yet.
   */
  async vote(voter: SeatId, candidate: SeatId): Promise<Result> {
    const gm = this.gm()!;
    if (this.meta!.night?.ended) return { ok: false, reason: 'this game night is over' };
    const on = this.connected();
    if (on.has(gm)) return { ok: false, reason: 'GM only' };
    if (candidate === gm || !this.seats().some((s) => s.id === candidate)) return { ok: false, reason: 'cannot hand over to that seat' };
    // Leave time is persisted on close/error; a socket that vanished with neither (rare) starts the clock now.
    if (this.gmGoneAt === undefined) await this.ctx.storage.put('gmGoneAt', (this.gmGoneAt = Date.now()));
    const wait = (this.meta!.gmTimeoutSeconds ?? 60) * 1000 - (Date.now() - this.gmGoneAt);
    if (wait > 0) return { ok: false, reason: `GM may still come back; vote in ${Math.ceil(wait / 1000)}s` };
    const votes = { ...this.votes, [voter]: candidate };
    const voters = this.seats().filter((s) => s.id !== gm && on.has(s.id));
    const yes = voters.filter((s) => votes[s.id] === candidate).length;
    if (yes * 2 > voters.length) {
      if (this.state && this.state.phase !== 'ended') return engine.apply(this.state, gm, { type: 'handover', seat: candidate }, cryptoRng);
      await this.transfer(gm, candidate); // between games: no game to log it in
      return { ok: true, events: [] };
    }
    await this.ctx.storage.put('votes', (this.votes = votes));
    this.lobby();
    return { ok: false, reason: `vote recorded (${yes}/${voters.length})` };
  }

  /** GM removes a seat before the game starts; that seat's sockets close. */
  lobbyRemove(seat: SeatId, target: SeatId, puts: Record<string, unknown>, after: (() => void)[]): Result {
    const meta = this.meta!;
    if (seat !== this.gm()) return { ok: false, reason: 'GM only' };
    if (target === seat || !meta.seats.some((s) => s.id === target)) return { ok: false, reason: 'cannot remove that seat' };
    this.meta = { ...barName(meta, meta.seats.find((s) => s.id === target)!.name), seats: meta.seats.filter((s) => s.id !== target), successor: meta.successor === target ? null : meta.successor };
    puts.meta = this.meta;
    after.push(() => {
      for (const { ws, att } of this.sockets()) if (att.seat === target) this.fail(ws, 'denied', 'removed by the GM');
    });
    return { ok: true, events: [] };
  }

  /** A player leaves for good: their seat is free, their wins of the night stay. */
  leave(seat: SeatId, puts: Record<string, unknown>, after: (() => void)[]): Result {
    const meta = this.meta!;
    if (seat === this.gm()) return { ok: false, reason: 'the host can end the night or hand over first' };
    if (this.running() && this.state!.seats.some((s) => s.id === seat)) return engine.apply(this.state!, null, { type: 'remove', seat }, cryptoRng);
    const without = (list?: Seat[]) => list?.filter((s) => s.id !== seat);
    this.meta = {
      ...meta,
      seats: without(meta.seats)!,
      late: without(meta.late),
      successor: meta.successor === seat ? null : meta.successor,
      ...(this.state?.seats.some((s) => s.id === seat) && { gone: [...(meta.gone ?? []), seat] }),
    };
    puts.meta = this.meta;
    after.push(() => {
      for (const { ws, att } of this.sockets()) if (att.seat === seat) this.fail(ws, 'denied', 'left the room');
    });
    return { ok: true, events: [] };
  }

  reply(seat: SeatId, reqId: string, r: ReqResult) {
    for (const { ws, att } of this.sockets()) {
      if (att.seat !== seat) continue;
      if (r.reason !== undefined) send(ws, { type: 'reject', reqId, reason: r.reason });
      else for (const event of r.events) send(ws, { type: 'event', event, reqId });
    }
  }

  /** Lobby/GM intents the room handles itself. Storage writes go into `puts` (committed with the reqId record), sends into `after`. */
  async roomIntent(seat: SeatId, intent: RoomIntent, puts: Record<string, unknown>, after: (() => void)[]): Promise<Result> {
    if (intent.type === 'leave') return this.leave(seat, puts, after);
    const meta = this.meta!;
    if (this.seats().find((s) => s.id === seat)?.role !== 'gm') return { ok: false, reason: 'GM only' };
    if (intent.type === 'setSuccessor') {
      if (intent.seat !== null && (intent.seat === seat || !this.seats().some((s) => s.id === intent.seat))) return { ok: false, reason: 'cannot pick that seat' };
      this.meta = { ...meta, successor: intent.seat };
      puts.meta = this.meta;
      return { ok: true, events: [] };
    }
    if (intent.type === 'endNight') {
      if (!meta.night) return { ok: false, reason: 'this is not a game night' };
      if (this.state && this.state.phase !== 'ended') return { ok: false, reason: 'finish the current game first' };
      this.meta = { ...meta, night: { ...meta.night, ended: true }, closed: true };
      puts.meta = this.meta;
      after.push(() => {
        for (const { ws, att } of this.sockets()) if (att.joinId) this.fail(ws, 'room-closed'); // still waiting to be let in
      });
      return { ok: true, events: [] };
    }
    if (intent.type === 'setAutoJoin') {
      if (!!meta.autoJoin === intent.on) return { ok: true, events: [] };
      this.meta = { ...meta, autoJoin: intent.on };
      puts.meta = this.meta;
      this.seatWaiting(puts, after);
      return { ok: true, events: [] };
    }
    if (this.running() && intent.type === 'start') return { ok: false, reason: 'game already started' };
    if (this.state && intent.type === 'start') return { ok: false, reason: 'game already started' };
    if (meta.night?.ended) return { ok: false, reason: 'this game night is over' };
    if (intent.type === 'start') {
      if (!meta.def) return { ok: false, reason: 'pick a game first' };
      const players = meta.seats.filter((s) => s.plays).length;
      if (players < meta.def.players.min || players > meta.def.players.max) return { ok: false, reason: `needs ${meta.def.players.min}-${meta.def.players.max} players` };
      const { state, events } = engine.init(meta.def, meta.seats, cryptoRng);
      puts[snapKey(0)] = state;
      puts.head = 0;
      if (meta.night) puts.meta = this.meta = { ...meta, night: { ...meta.night, startedAt: Date.now() } };
      const game = gameOfDef(meta.def.id);
      this.play = game ? { id: crypto.randomUUID(), gameId: game.id, players, rounds: 0, startedAt: Date.now(), ...(meta.table && { cafeId: meta.table.cafeId }) } : undefined;
      puts.play = this.play;
      this.state = state; // committed by the caller together with the setup events
      return { ok: true, events, ...(hasRules(meta.def) ? { rules: { start: true } } : {}) };
    }
    const pending = this.sockets().find(({ att }) => att.joinId === intent.joinId);
    if (!pending) return { ok: false, reason: 'no such join request' };
    if (intent.type === 'denyJoin') {
      this.meta = barName(meta, pending.att.name!);
      puts.meta = this.meta;
      this.fail(pending.ws, 'denied');
      return { ok: true, events: [] };
    }
    if (this.running()) return { ok: false, reason: 'wait until the game has ended' };
    this.seatJoiner(pending.ws, pending.att, intent.plays ?? true, puts, after);
    return { ok: true, events: [] };
  }
}
