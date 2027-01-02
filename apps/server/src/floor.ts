import { DurableObject } from 'cloudflare:workers';
import { type BillEdit, type EndReason, GuestClientMsg, type GuestMsg, type LoyaltyGain, type LoyaltyShare, type Night, type OpenedBy, type RedeemView, StaffHello, type StaffMsg, type StaffTable, type TableLook, type TableSeat, type Wifi } from '@cardtable/schema';
import { findGame } from '@cardtable/templates';
import postgres, { type Sql } from 'postgres';
import { type Bill, type BillWrite, askedBill, billView, staffBill, writeBill } from './bills';
import { newToken } from './cafe-help';
import { type Fail, isFail } from './content';
import { reportError } from './errors';
import { type Env, newCode } from './index';
import { type Member, type PointsWrite, award, forget, loyaltyOpen, membersOf, signIn, writePoints } from './loyalty';
import { liveOffers } from './offers';
import { type NightLog, type RoomReport, addGame, nightView } from './room';
import { CLAIM_MS, type LiveOffer, type OfferWrite, type TableOffer, dueOffer, give, liveClaim, nextOffer, offerViews, redeemClaim, redeemView, usedUp, writeOffer } from './table-offers';

const MIN = 60_000;
/** A table with no connected phone for this long ends by itself; one with an open bill, or that staff opened and nobody joined, gets longer. */
export const IDLE_MS = 45 * MIN;
export const UNJOINED_MS = 4 * 60 * MIN;
/** After a restart only a code from staff opens the table. */
export const LOCK_MS = 15 * MIN;
const OPENING_MS = 15 * MIN;
const TICKET_MS = 30_000;
/** Wrong table codes: one phone waits after 5, one network after 10; after 30 at a table its code changes by itself. */
const PHONE_TRIES = { max: 5, ms: 5 * MIN };
const NETWORK_TRIES = { max: 10, ms: 10 * MIN };
const TABLE_TRIES = 30;
const OPENING_TRIES = 5;
/** Wrong offer codes, for each member of staff. */
const CLAIM_TRIES = { max: 10, ms: MIN };
const MAX_PHONES = 40;
/** The cafe's settings are read again when older than this, should a `tablesChanged` ever get lost. */
const FRESH_MS = MIN;
/** How long a phone that was away is still told why its table ended. */
const GONE_MS = 24 * 60 * MIN;

/** A phone at a table. `id` is new for every session; `hash` is of the token the phone keeps. */
type Phone = { id: string; hash: string; name: string; joinedAt: number; /** Code of the room it is in. */ room?: string; /** Signed in to the cafe's loyalty programme. */ member?: Member };
/** A row of session_games. For a game in the room `id` is its play id, so a report that comes twice counts once. */
type Game = { id: string; playId: string | null; gameId: string; players: number; atTable: string[]; startedAt: number };
/** One of a table's rooms, as it last reported itself, and its game being played. */
type Room = { code: string; report?: RoomReport; game?: Game };
type Session = {
  id: string;
  since: number;
  openedBy: OpenedBy;
  code: string;
  /** The newest room, for the record. */
  roomCode: string | null;
  /** Oldest first. Each has a phone of the table in it; a phone is in one at a time. */
  rooms: Room[];
  /** Games finished in any of the rooms; its seats are phones. */
  night: NightLog;
  phones: Phone[];
  /** Phones that ever joined, the most at once, and the most friends from elsewhere at once. */
  joined: number;
  peak: number;
  remote: number;
  party: number | null;
  /** Asked for or ready; a paid one ends the session. */
  bill?: Bill;
  /** How the members here share the points; absent = evenly. */
  share?: LoyaltyShare;
  /** Games on one phone, by phone id. */
  solo: Record<string, Game>;
  /** Play clock: time so far, and since when it runs (absent = stopped). */
  playMs: number;
  playingSince?: number;
  /** Games played to their end in the room, and the offers this table was given. */
  finished: number;
  offers: TableOffer[];
  /** Since when no phone is connected (absent while one is); `checkAt` = when to make sure that one still is. */
  quietSince?: number;
  checkAt: number;
  /** Wrong codes since the table code last changed. */
  wrong: number;
};
/** Everything live about one table: storage key `t:<tableId>`. `tries` = times of wrong table codes, by phone and by network. */
type Table = { lockedUntil?: number; opening?: { code: string; until: number; wrong: number }; session?: Session; tries?: Record<string, number[]> };
/** What the cafe set. Its place and networks are not here: tables.ts reads those from the database for each phone it checks. */
type Config = { active: boolean; wifi: Wifi | null; currency: string; showBill: boolean; timezone: string; /** Null = no loyalty programme. */ loyalty: { spend: number } | null; offers: LiveOffer[]; tables: { id: string; label: string; seats: number | null }[] };

/** Rows for Postgres. Each write carries the whole row, so sending one twice does no harm. */
type Write =
  | { row: 'session'; id: string; tableId: string; roomCode: string | null; since: number; endedAt: number | null; reason: EndReason | null; openedBy: OpenedBy; phones: number; peak: number; remote: number; party: number | null; playSeconds: number }
  | { row: 'phone'; sessionId: string; id: string; joinedAt: number; leftAt: number | null; removed: boolean }
  | ({ row: 'game'; sessionId: string; endedAt: number | null; finished: boolean } & Game)
  | BillWrite
  | PointsWrite
  | OfferWrite;

/** `since`: when it connected; only until its hello. */
type GuestAtt = { kind: 'guest'; since?: number; phone?: string; tableId?: string; sessionId?: string };
/** Who a socket is; survives hibernation. Before its hello only `kind`. */
type Att = { kind: 'staff'; since?: number; user?: string } | GuestAtt;
/** How long a socket has to say hello. */
const HELLO_MS = 20_000;
type Gone = { why: EndReason | 'removed' | 'left'; at: number; loyalty?: LoyaltyGain; night?: Night };
export type StaffAction = { do: 'seat' | 'opening-code' | 'new-code' | 'restart' | 'clear' } | { do: 'remove'; phone: string } | { do: 'party'; size: number | null } | { do: 'bill'; edit: BillEdit; by: string };
export type Refusal = Fail & { need?: 'presence'; waitSeconds?: number };

const refuse = (status: number, error: string, more: Pick<Refusal, 'need' | 'waitSeconds'> = {}): Refusal => ({ ok: false, status, error, ...more });
const noTable = () => refuse(404, 'This table isn’t active right now.');
const noLoyalty = () => refuse(409, 'This cafe has no loyalty programme right now.');
const notHere = () => refuse(404, 'This phone is not at a table any more.');

const digits = (n: number) => String(crypto.getRandomValues(new Uint32Array(1))[0]! % 10 ** n).padStart(n, '0');
/** A new table code, never the old one again. */
const tableCode = (old?: string): string => {
  const code = digits(4);
  return code === old ? tableCode(old) : code;
};
const hash = async (token: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const iso = (ms: number) => new Date(ms).toISOString();
const send = (ws: WebSocket, msg: GuestMsg | StaffMsg) => {
  try {
    ws.send(JSON.stringify(msg));
  } catch {} // closing; it says hello again when it is back
};
/** The database is there and refuses the row itself (its cafe was deleted, say): sending it again won't help. */
const isRejected = (err: unknown) => /^2[23]/.test(String((err as { code?: unknown }).code));

const isLocked = (t: Table) => !t.session && (t.lockedUntil ?? 0) > Date.now();
const newOpening = () => ({ code: digits(6), until: Date.now() + OPENING_MS, wrong: 0 });
const newSession = (openedBy: OpenedBy): Session => ({
  id: crypto.randomUUID(), since: Date.now(), openedBy, code: tableCode(), roomCode: null, rooms: [], night: { games: [], names: {} }, phones: [], joined: 0, peak: 0, remote: 0, party: null, solo: {}, playMs: 0, finished: 0, offers: [], checkAt: 0, wrong: 0,
});
/** shortcut: stays begun before a table could have several rooms (January 2027); delete once none is open any more. */
const withRooms = (t: Table): Table => {
  const s = t.session as (Session & { room?: RoomReport; game?: Game }) | undefined;
  if (!s || s.rooms) return t;
  const { room: report, game, ...rest } = s;
  const code = s.roomCode;
  return { ...t, session: { ...rest, night: { games: [], names: {} }, rooms: code ? [{ code, report, game }] : [], phones: s.phones.map((p) => ({ ...p, room: code ?? undefined })) } };
};
const playedMs = (s: Session, now: number) => s.playMs + (s.playingSince === undefined ? 0 : Math.max(0, now - s.playingSince));
/** Friends from elsewhere in the table's rooms now. */
const remoteAt = (s: Session) => s.rooms.reduce((n, r) => n + (r.report?.remote ?? 0), 0);
/** The last sign of life at a quiet table: its last phone went, or somebody did something about the bill. */
const lastSeen = (s: Session, quiet: number) => Math.max(quiet, s.bill?.at ?? 0);
const idleAt = (s: Session) => (s.quietSince === undefined ? s.checkAt : lastSeen(s, s.quietSince) + (s.joined && !s.bill ? IDLE_MS : UNJOINED_MS));
const gameRow = (s: Session, g: Game, endedAt: number | null = null, finished = false): Write => ({ row: 'game', sessionId: s.id, ...g, endedAt, finished });
const phoneRow = (s: Session, p: Phone, leftAt: number | null = null, removed = false): Write => ({ row: 'phone', sessionId: s.id, id: p.id, joinedAt: p.joinedAt, leftAt, removed });
/** How long until this phone or network may try a code again; 0 = now. */
const waitFor = (tries: number[] | undefined, limit: { max: number; ms: number }) => {
  const recent = (tries ?? []).filter((at) => Date.now() - at < limit.ms);
  return recent.length < limit.max ? 0 : recent.at(-1)! + limit.ms - Date.now();
};

/**
 * One per partner cafe, named by its id: the only writer of who is at which table.
 *
 * Storage: `t:<tableId>` Table · `config` Config · `q:<n>` a Write still to be sent, in order · `ticket:<hash>` a staff
 * socket's way in · `gone:<hash>` why a phone's table ended · `redeem:<user>` times of wrong offer codes.
 *
 * Everything that changes a table goes through `at(tableId, …)`, one thing at a time: a Durable Object can otherwise start
 * the next request at every await on a room or the database, and two phones could both open a free table. Inside, take a
 * `draft`, talk to the room, change the draft, `save` it: if anything throws before the save, nothing has changed.
 */
export class Floor extends DurableObject<Env> {
  private tables = new Map<string, Table>();
  private config: Config = { active: false, wifi: null, currency: '', showBill: false, timezone: 'UTC', loyalty: null, offers: [], tables: [] };
  private readAt = 0;
  private lines = new Map<string, Promise<unknown>>();
  private nextWrite = 0;
  /** Rows wait in storage; after a failure, they are not sent before `retryAt`. */
  private waiting = false;
  private fails = 0;
  private retryAt = 0;
  private flushing = false;
  /** Hellos being looked up: a phone sends what it plays right behind its hello. */
  private greeting = new WeakMap<WebSocket, Promise<void>>();
  /** Replaced in tests to take the database away. */
  openDb = (): Sql => postgres(this.env.HYPERDRIVE.connectionString, { max: 1, connect_timeout: 5 });

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered without waking this object: a page that hears nothing knows its line is dead.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    void ctx.blockConcurrencyWhile(async () => {
      for (const [key, t] of await ctx.storage.list<Table>({ prefix: 't:' })) this.tables.set(key.slice(2), withRooms(t));
      this.config = (await ctx.storage.get<Config>('config')) ?? this.config;
      const last = [...(await ctx.storage.list({ prefix: 'q:', reverse: true, limit: 1 })).keys()][0];
      this.waiting = !!last;
      this.nextWrite = last ? Number(last.slice(2)) + 1 : 0;
    });
  }

  private get cafeId() {
    return this.ctx.id.name!;
  }

  // ---- Told by the cafe's settings (partner.ts, places.ts)

  /** The cafe's tables, settings or status changed: read them again and tell everyone. */
  async tablesChanged(): Promise<void> {
    await this.read();
    for (const id of [...this.tables.keys()]) await this.touch(id); // an offer switched on may be due
    this.tellStaff();
  }

  /** Someone no longer works here: their live pages close. */
  async dropMember(userId: string): Promise<void> {
    for (const [key, t] of await this.ctx.storage.list<{ user: string }>({ prefix: 'ticket:' })) if (t.user === userId) await this.ctx.storage.delete(key);
    for (const { ws, att } of this.sockets()) if (att.kind === 'staff' && att.user === userId) ws.close(4000, 'no longer staff');
  }

  /** Ids of the tables with a group now. */
  async openTables(): Promise<string[]> {
    return [...this.tables].filter(([, t]) => t.session).map(([id]) => id);
  }

  // ---- Guests (tables.ts has found the cafe and checked where the phone is)

  /** Null = no such table, or the cafe is paused. */
  async look(tableId: string, phone?: string): Promise<{ label: string; state: TableLook['state'] } | null> {
    if (!(await this.takesGuests(tableId))) return null;
    const mine = phone && (await hash(phone));
    const t = this.tables.get(tableId) ?? {};
    const state = t.session ? (t.session.phones.some((p) => p.hash === mine) ? 'yours' : 'open') : isLocked(t) ? 'locked' : 'free';
    return { label: this.label(tableId), state };
  }

  /** `by`: how the phone showed it is here; a code from staff is checked now. */
  async open(tableId: string, name: string, by: 'wifi' | 'location' | { code: string }): Promise<TableSeat | Refusal> {
    return this.at(tableId, async () => {
      if (!(await this.takesGuests(tableId))) return noTable();
      const t = this.draft(tableId);
      if (t.session) return refuse(409, 'This table is already open. Ask your table for the 4-digit code.');
      if (typeof by === 'object') {
        const wrong = await this.checkOpening(tableId, t, by.code);
        if (wrong) return wrong;
      } else if (isLocked(t)) return refuse(403, 'This table opens with a code from the staff. Ask them for one.');
      t.session = newSession(typeof by === 'object' ? 'staff_code' : by);
      t.opening = t.lockedUntil = undefined;
      return this.sitDown(tableId, t, t.session, name);
    });
  }

  /** `device` and `network` only count wrong codes. */
  async join(tableId: string, name: string, code: string, device: string | undefined, network: string): Promise<TableSeat | Refusal> {
    return this.at(tableId, async () => {
      if (!(await this.takesGuests(tableId))) return noTable();
      const t = this.draft(tableId);
      const s = t.session;
      if (!s) return refuse(409, 'Nobody is at this table now. Scan its code again to open it.');
      const counted = [{ who: `n:${network}`, limit: NETWORK_TRIES }, ...(device ? [{ who: `d:${device}`, limit: PHONE_TRIES }] : [])];
      const wait = Math.max(...counted.map(({ who, limit }) => waitFor(t.tries?.[who], limit)));
      if (wait > 0) return refuse(429, 'Too many wrong codes. Wait a few minutes, or ask the staff for help.', { waitSeconds: Math.ceil(wait / 1000) });
      if (code !== s.code) {
        const now = Date.now();
        t.tries = Object.fromEntries(Object.entries(t.tries ?? {}).filter(([, at]) => now - at.at(-1)! < NETWORK_TRIES.ms));
        for (const { who, limit } of counted) t.tries[who] = [...(t.tries[who] ?? []), now].slice(-limit.max);
        if (++s.wrong >= TABLE_TRIES) this.changeCode(s);
        await this.save(tableId, t);
        return refuse(403, 'That code isn’t right. Ask your table for the code they see now.');
      }
      if (s.phones.length >= MAX_PHONES) return refuse(409, 'This table is full.');
      return this.sitDown(tableId, t, s, name);
    });
  }

  async leave(token: string): Promise<{ ok: true } | Refusal> {
    return this.withPhone(token, async (tableId, t, s, phone) => {
      if (phone.room) await this.room(phone.room).forgetPhone(s.id, phone.id);
      await this.takeOut(tableId, t, s, phone, 'left');
      return { ok: true };
    });
  }

  /** A seat in the phone's room again: it lost it, or the room was replaced. With `to`, in another of the table's rooms, or a new one; 'none' = it leaves its room and any game there. */
  async seatAgain(token: string, to?: string): Promise<{ room: TableSeat['room'] } | Refusal> {
    return this.withPhone(token, async (tableId, t, s, phone) => {
      const had = s.roomCode;
      const rows: Write[] = [];
      const room = await this.seat(tableId, s, phone, rows, to);
      if (s.roomCode !== had) rows.push(this.sessionRow(tableId, s));
      await this.save(tableId, t, rows); // also when refused: a room may have turned out to be over
      return room && isFail(room) ? room : { room };
    });
  }

  /** An offer was seen, closed or claimed on a phone. One claim a table: whoever else asks gets the same code. */
  async offer(token: string, id: string, what: 'shown' | 'closed' | 'claimed'): Promise<{ ok: true } | Refusal> {
    return this.withPhone(token, async (tableId, t, s, phone) => {
      const now = Date.now();
      const o = s.offers.find((x) => x.id === id);
      if (!o) return refuse(409, 'This offer is over.');
      const rows: Write[] = [];
      const tell = (kind: typeof what) => {
        if (o.told.includes(kind)) return;
        o.told.push(kind);
        rows.push({ row: 'offer', promotionId: id, sessionId: s.id, kind, at: now });
      };
      if (what === 'claimed') {
        if (o.redeemed) return refuse(409, 'Your table has used this offer.');
        if (liveClaim(o, now)) return { ok: true };
        if (!this.config.active || !this.config.offers.some((x) => x.id === id && !usedUp(x))) return refuse(409, 'This offer is over.');
        o.claim = { id: crypto.randomUUID(), code: this.claimCode(), at: now, until: now + CLAIM_MS };
        tell('shown');
        rows.push(await this.claimRow(s.id, o));
      } else if (what === 'closed') {
        if (o.closedBy.includes(phone.id)) return { ok: true };
        o.closedBy.push(phone.id);
        if (o.claim) return this.save(tableId, t).then(() => ({ ok: true })); // put away, not turned down
      }
      tell(what);
      if (rows.length || what === 'closed') await this.save(tableId, t, rows);
      return { ok: true };
    });
  }

  /** Asks for the bill, or takes that back. However many phones ask, there is one bill. */
  async bill(token: string, ask: boolean): Promise<{ ok: true } | Refusal> {
    return this.withPhone(token, async (tableId, t, s) => {
      if (ask === !!s.bill) return { ok: true };
      if (s.bill && s.bill.status !== 'requested') return refuse(409, 'Your bill is ready already.');
      s.bill = ask ? askedBill(this.config.currency) : undefined;
      await this.save(tableId, t, [{ row: 'bill', sessionId: s.id, bill: s.bill ?? null }]);
      return { ok: true };
    });
  }

  // Loyalty: what each step does is in packages/schema/src/loyalty.ts

  /** `number`: the one this guest is signed in to Banter with. */
  async loyaltyJoin(token: string, number: string, name?: string): Promise<{ ok: true } | { needName: true } | Refusal> {
    return this.withPhone(token, async (tableId, t, _s, phone) => {
      if (!this.config.loyalty) return noLoyalty();
      const member = await this.inDb((sql) => signIn(sql, this.cafeId, number, name));
      if (!member) return { needName: true };
      phone.member = member;
      await this.save(tableId, t);
      return { ok: true };
    });
  }

  async loyaltyShare(token: string, how: LoyaltyShare): Promise<{ ok: true } | Refusal> {
    return this.withPhone(token, async (tableId, t, s, phone) => {
      if (!this.config.loyalty) return noLoyalty();
      if (!phone.member) return refuse(403, 'Only members can choose how the points are shared.');
      s.share = how;
      await this.save(tableId, t);
      return { ok: true };
    });
  }

  async loyaltyForget(token: string): Promise<{ ok: true } | Refusal> {
    return this.withPhone(token, async (tableId, t, s, phone) => {
      const id = phone.member?.id;
      if (!id) return { ok: true };
      await this.inDb((sql) => forget(sql, this.cafeId, id));
      for (const p of s.phones) if (p.member?.id === id) p.member = undefined;
      await this.save(tableId, t);
      return { ok: true };
    });
  }

  private async inDb<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
    const sql = this.openDb();
    return work(sql).finally(() => sql.end({ timeout: 0 }));
  }

  /** 6 symbols that no table here holds now. */
  private claimCode(): string {
    const code = newCode();
    return this.claimOf(code) ? this.claimCode() : code;
  }

  private claimOf(code: string) {
    for (const [tableId, { session: s }] of this.tables) {
      const o = s?.offers.find((x) => x.claim?.code === code);
      if (o) return { tableId, s: s!, o };
    }
  }

  private async claimRow(sessionId: string, o: TableOffer) {
    const { id, code, at, until } = o.claim!;
    return { row: 'claim' as const, id, promotionId: o.id, sessionId, codeHash: await hash(`${this.cafeId}:${id}:${code}`), at, until };
  }

  // ---- Staff (tables.ts and offers.ts have checked that they work here)

  /** What a guest's code is for; with `use`, uses it. The database decides, so it works once and never past the offer's limit. */
  async redeem(code: string, user: { id: string; phone: string }, use: boolean): Promise<RedeemView | Refusal> {
    const key = `redeem:${user.id}`;
    const now = Date.now();
    const tries = ((await this.ctx.storage.get<number[]>(key)) ?? []).filter((at) => now - at < CLAIM_TRIES.ms);
    if (waitFor(tries, CLAIM_TRIES)) return refuse(429, 'Too many wrong codes. Wait a minute, then try again.');
    const found = this.claimOf(code);
    if (!found || (!found.o.redeemed && !liveClaim(found.o, now))) {
      await this.ctx.storage.put(key, [...tries, now]);
      return refuse(404, 'That code isn’t right, or has run out. Ask the guests to open the offer again and read you the code they see now.');
    }
    const { tableId, s, o } = found;
    const usedAlready = () => refuse(409, 'This code has been used already.');
    const allGone = () => refuse(409, 'This offer has been used as often as the cafe allows. Nothing was changed.');
    if (o.redeemed) return usedAlready();
    await this.fresh();
    if (this.config.offers.some((x) => x.id === o.id && usedUp(x))) return allGone();
    const view = redeemView(o, this.label(tableId), s.phones.length, s.party);
    if (!use) return view;

    const sql = this.openDb();
    const count = await redeemClaim(sql, this.cafeId, await this.claimRow(s.id, o), user.phone).finally(() => sql.end({ timeout: 0 }));
    if (count !== 'used up')
      await this.at(tableId, async () => {
        const t = this.draft(tableId);
        const mine = t.session?.offers.find((x) => x.claim?.id === o.claim!.id);
        if (!mine || mine.redeemed) return;
        mine.redeemed = true;
        mine.used++;
        await this.save(tableId, t);
      });
    if (typeof count === 'number') for (const x of this.config.offers) if (x.id === o.id) x.redeemed = Math.max(x.redeemed, count);
    // The last one went: every table's phones stop offering it.
    if (count === 'used up' || this.config.offers.some((x) => x.id === o.id && usedUp(x))) this.ctx.waitUntil(this.tablesChanged());
    return count === 'used' ? usedAlready() : count === 'used up' ? allGone() : { ...view, redeemed: true };
  }

  /** One use, soon: what a staff page opens its socket with. */
  async ticket(user: string): Promise<string> {
    const now = Date.now();
    for (const [key, t] of await this.ctx.storage.list<{ until: number }>({ prefix: 'ticket:' })) if (t.until < now) await this.ctx.storage.delete(key);
    const token = newToken();
    await this.ctx.storage.put(`ticket:${await hash(token)}`, { user, until: now + TICKET_MS });
    return token;
  }

  async staff(tableId: string, action: StaffAction): Promise<StaffTable | Refusal> {
    return this.at(tableId, async () => {
      if (!(await this.find(tableId))) return refuse(404, 'There is no such table.');
      return (await this.act(tableId, this.draft(tableId), action)) ?? this.staffTable(tableId, this.onPages());
    });
  }

  /** Does and saves one staff action, or says why not. */
  private async act(tableId: string, t: Table, action: StaffAction): Promise<Refusal | void> {
    const s = t.session;
    if (!s) {
      if (!this.config.active) return refuse(409, 'This cafe is paused, so no table can be opened.');
      if (action.do === 'seat') {
        t.opening = t.lockedUntil = undefined;
        t.session = newSession('staff');
        return this.save(tableId, t, [this.sessionRow(tableId, t.session)]);
      }
      if (action.do === 'opening-code') {
        t.opening = newOpening();
        return this.save(tableId, t);
      }
      return refuse(409, 'This table isn’t open any more.');
    }
    switch (action.do) {
      case 'seat':
        return; // tapped twice, or a guest was faster: it is open, as asked
      case 'opening-code':
        return refuse(409, 'This table is open already. Guests join with its table code.');
      case 'new-code':
        this.changeCode(s);
        t.tries = undefined; // staff are helping: whoever was waiting may try again
        return this.save(tableId, t);
      case 'party':
        s.party = action.size;
        return this.save(tableId, t, [this.sessionRow(tableId, s)]);
      case 'bill': {
        const bill = staffBill(s.bill, action.edit, this.config.currency, action.by);
        const row: BillWrite = { row: 'bill', sessionId: s.id, bill };
        if (bill.status === 'paid') {
          const points = this.config.loyalty && award(s.phones, s.share, this.config.loyalty.spend, bill.amount, s.id);
          return this.end(tableId, 'paid', points ? [row, points.row] : [row], points?.told);
        }
        s.bill = bill;
        return this.save(tableId, t, [row]);
      }
      case 'remove': {
        const phone = s.phones.find((p) => p.id === action.phone);
        if (!phone) return refuse(409, 'That phone has left already.');
        if (phone.room) await this.room(phone.room).kickPhone(s.id, phone.id);
        this.changeCode(s);
        return this.takeOut(tableId, t, s, phone, 'removed');
      }
      case 'restart':
        return this.end(tableId, 'restarted');
      case 'clear':
        return this.end(tableId, 'cleared');
    }
  }

  // ---- Told by the table's room

  async fromRoom(tableId: string, sessionId: string, report: RoomReport): Promise<void> {
    await this.at(tableId, async () => {
      const t = this.draft(tableId);
      if (t.session?.id === sessionId) await this.save(tableId, t, this.take(t.session, report));
    });
  }

  /** What a room's report changes in the session, as rows to write. */
  private take(s: Session, r: RoomReport): Write[] {
    const room = s.rooms.find((x) => x.code === r.code);
    if (!room || (room.report && r.at < room.report.at)) return []; // no longer the table's, or a retry that came late
    const rows: Write[] = [];
    room.report = r;
    for (const p of s.phones) if (p.room === r.code && r.out.includes(p.id)) p.room = undefined;
    s.remote = Math.max(s.remote, remoteAt(s));
    const over = r.game?.state === 'ended';
    if (room.game && (over || room.game.id !== r.game?.id)) {
      const finished = over && room.game.id === r.game?.id;
      rows.push(gameRow(s, room.game, Date.now(), finished));
      if (finished) {
        s.finished++;
        s.night = addGame(s.night, { name: r.game!.name, startedAt: r.game!.startedAt, players: r.game!.result ?? [] });
      }
      room.game = undefined;
    }
    if (r.game && !over && !room.game) {
      const { id, gameId, players, atTable, startedAt } = r.game;
      room.game = { id, playId: id, gameId, players, atTable, startedAt };
      rows.push(gameRow(s, room.game));
    }
    return rows;
  }

  // ---- One table: the steps the actions above share

  /** One thing at a time for this table (or for `config`). */
  private at<T>(tableId: string, work: () => Promise<T>): Promise<T> {
    const run = (this.lines.get(tableId) ?? Promise.resolve()).then(work);
    this.lines.set(tableId, run.catch(() => {}));
    return run;
  }

  private draft(tableId: string): Table {
    return structuredClone(this.tables.get(tableId) ?? {});
  }

  /** `work` for the phone with this token, if it is (still) at a table. */
  private async withPhone<T>(token: string, work: (tableId: string, t: Table, s: Session, phone: Phone) => Promise<T | Refusal>): Promise<T | Refusal> {
    const h = await hash(token);
    const tableId = this.tableOfPhone(h);
    if (!tableId) return notHere();
    return this.at(tableId, async () => {
      const t = this.draft(tableId);
      const phone = t.session?.phones.find((p) => p.hash === h);
      return phone ? work(tableId, t, t.session!, phone) : notHere();
    });
  }

  private tableOfPhone(h: string): string | undefined {
    return [...this.tables].find(([, t]) => t.session?.phones.some((p) => p.hash === h))?.[0];
  }

  /** Keep a draft together with its rows, then tell everyone. */
  private async save(tableId: string, t: Table, rows: Write[] = [], more: Record<string, unknown> = {}) {
    if (t.session) this.settle(t.session);
    if (t.session) this.giveOffer(t.session);
    this.tables.set(tableId, t);
    const writes = rows.map((w) => [`q:${String(this.nextWrite++).padStart(12, '0')}`, w]);
    if (writes.length) this.waiting = true;
    await this.ctx.storage.put({ [`t:${tableId}`]: t, ...Object.fromEntries(writes), ...more });
    await this.schedule();
    this.tellGuests(tableId);
    this.tellStaff();
    if (writes.length) this.ctx.waitUntil(this.flush());
  }

  /** Who is connected now decides the play clock and since when the table is quiet. */
  private settle(s: Session) {
    const now = Date.now();
    const pages = this.onPages();
    if (!this.connected(s, pages).size) s.quietSince ??= now;
    else {
      s.quietSince = undefined;
      if (s.checkAt <= now) s.checkAt = now + IDLE_MS;
    }
    // A game runs in a room with a phone of this table in it, or on one phone passed round. Two at once count once.
    const playing = s.rooms.some((r) => r.game && r.report?.game?.state === 'playing' && r.report.phones.length > 0) || Object.keys(s.solo).some((id) => pages.has(id));
    if (playing) s.playingSince ??= now;
    else {
      s.playMs = playedMs(s, now);
      s.playingSince = undefined;
    }
  }

  /** The offer whose moment has come, if any. */
  private giveOffer(s: Session) {
    const now = Date.now();
    const due = this.config.active && dueOffer(this.config.offers, this.offerFacts(s, now), now, this.config.timezone);
    if (due) s.offers = give(s.offers, due, now);
  }

  private offerFacts(s: Session, now: number) {
    return { phones: s.phones.length, playMs: playedMs(s, now), playing: s.playingSince !== undefined, finished: s.finished, offers: s.offers };
  }

  /** A phone sits down: a seat in the room, a token to come back with, a place in the session (`t.session`). */
  private async sitDown(tableId: string, t: Table, s: Session, name: string): Promise<TableSeat | Refusal> {
    const token = newToken();
    const phone: Phone = { id: crypto.randomUUID(), hash: await hash(token), name, joinedAt: Date.now() };
    const rows: Write[] = [];
    const room = await this.seat(tableId, s, phone, rows);
    if (room && isFail(room)) return room;
    s.phones.push(phone);
    s.joined++;
    s.peak = Math.max(s.peak, s.phones.length);
    s.quietSince = undefined; // someone is here; the quiet starts over if this phone never connects
    await this.save(tableId, t, [this.sessionRow(tableId, s), phoneRow(s, phone), ...rows]);
    return { cafeId: this.cafeId, tableId, label: this.label(tableId), phone: token, code: s.code, room };
  }

  /**
   * A seat in the room asked for (`to`), else in the phone's own, else in the first without a game on. Null = they all have
   * one on. With no rooms at all (nobody came yet, they are over), or `to` 'new', this phone hosts a new one. What that ends
   * goes into `rows`.
   */
  private async seat(tableId: string, s: Session, phone: Phone, rows: Write[], to?: string): Promise<TableSeat['room'] | Refusal> {
    const closed = () => refuse(409, 'That room has closed.');
    const own = phone.room;
    if (to === 'none') {
      phone.room = undefined;
      if (own) await this.vacate(s, phone, own, rows);
      return null;
    }
    if (to && to !== 'new' && !s.rooms.some((r) => r.code === to)) return closed();
    if (to && own && to !== own && (await this.room(own).inGame(s.id, phone.id))) return refuse(409, 'You’re in a game. Leave it first, or wait until it ends.');
    const codes = s.rooms.map((r) => r.code);
    const tries = to === 'new' ? [] : to ? [to] : own ? [own, ...codes.filter((c) => c !== own)] : codes;
    let out = false;
    let playing = false;
    for (const at of tries) {
      const r = await this.room(at).seatFromTable(s.id, phone.id, phone.name);
      if (r === 'removed') out = true;
      else if (r === 'playing') playing = true;
      else if (r === 'gone') {
        this.dropRoom(s, at, rows);
        if (to) return closed();
      } else {
        await this.move(s, phone, at, rows);
        return { code: at, seatToken: r.token, host: r.host };
      }
    }
    if (out) return refuse(410, 'The host took you out of the game. Ask them, or the staff.');
    if (playing) return to ? refuse(409, 'A game is on in that room. You can join once it has ended.') : null;
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      const seatToken = await this.room(code).createForTable(code, { cafeId: this.cafeId, tableId, sessionId: s.id }, phone.id, phone.name);
      if (!seatToken) continue; // taken
      s.roomCode = code;
      s.rooms.push({ code });
      await this.move(s, phone, code, rows);
      return { code, seatToken, host: true };
    }
    return refuse(503, 'Something went wrong. Try again.');
  }

  /** The phone is in room `code` now: its seat in the one it was in goes, and that room too if it was the last. */
  private async move(s: Session, phone: Phone, code: string, rows: Write[]) {
    const old = phone.room;
    phone.room = code;
    if (old && old !== code) await this.vacate(s, phone, old, rows);
  }

  /** Gives up the phone's seat in room `old`; `phone.room` no longer says that one. */
  private async vacate(s: Session, phone: Phone, old: string, rows: Write[]) {
    await this.room(old).kickPhone(s.id, phone.id, true);
    await this.release(s, phone, rows);
  }

  /** `phone` has left its room: rooms with no phone of the table any more are not the table's. Friends from elsewhere in one play on. */
  private async release(s: Session, phone: Phone, rows: Write[]) {
    for (const r of s.rooms) if (r.report && r.code !== phone.room) r.report = { ...r.report, phones: r.report.phones.filter((id) => id !== phone.id) };
    for (const { code } of s.rooms.filter((r) => !s.phones.some((p) => p.room === r.code))) {
      await Promise.resolve(this.room(code).leaveTable(s.id)).catch((err: unknown) => this.report(err, 'floor.release'));
      this.dropRoom(s, code, rows);
    }
  }

  private dropRoom(s: Session, code: string, rows: Write[]) {
    const game = s.rooms.find((r) => r.code === code)?.game;
    if (game) rows.push(gameRow(s, game, Date.now()));
    s.rooms = s.rooms.filter((r) => r.code !== code);
    for (const p of s.phones) if (p.room === code) p.room = undefined;
  }

  /** One phone goes; the others stay. Its room seat has been dealt with. */
  private async takeOut(tableId: string, t: Table, s: Session, phone: Phone, why: 'left' | 'removed') {
    const now = Date.now();
    const solo = s.solo[phone.id];
    delete s.solo[phone.id];
    s.phones = s.phones.filter((p) => p !== phone);
    phone.room = undefined;
    const ended: Write[] = [];
    await this.release(s, phone, ended);
    this.sayOver((att) => att.phone === phone.id, why);
    const rows = [...ended, ...(solo ? [gameRow(s, solo, now)] : []), phoneRow(s, phone, now, why === 'removed'), this.sessionRow(tableId, s)];
    await this.save(tableId, t, rows, { [`gone:${phone.hash}`]: { why, at: now } satisfies Gone });
  }

  /**
   * The group's stay is over, for whatever reason. After a restart its rooms are closed and the table locked; otherwise the
   * rooms, and any game in them, go on without the table. Ended by itself: it ended when its last phone went (estimated).
   */
  private async end(tableId: string, reason: EndReason, more: Write[] = [], loyalty: Record<string, LoyaltyGain> = {}) {
    const s = this.draft(tableId).session!;
    const now = Date.now();
    const endedAt = reason === 'idle' ? lastSeen(s, s.quietSince ?? now) : now;
    for (const { code } of s.rooms) {
      const room = this.room(code);
      if (reason === 'restarted') await room.closeForTable(s.id); // must have worked before staff are told so
      else await Promise.resolve(room.leaveTable(s.id)).catch((err: unknown) => this.report(err, 'floor.end'));
    }
    const rows = [
      ...[...s.rooms.flatMap((r) => r.game ?? []), ...Object.values(s.solo)].map((g) => gameRow(s, g, endedAt)),
      ...s.phones.map((p) => phoneRow(s, p, endedAt)),
      this.sessionRow(tableId, s, { endedAt, reason }),
      ...more,
    ];
    const night = s.night.games.length ? nightView({ ...s.night, ended: true }) : undefined;
    const gone = Object.fromEntries(s.phones.map((p) => [`gone:${p.hash}`, { why: reason, at: now, loyalty: loyalty[p.id], night } satisfies Gone]));
    this.sayOver((att) => att.sessionId === s.id, reason, loyalty, night);
    await this.save(tableId, reason === 'restarted' ? { lockedUntil: now + LOCK_MS, opening: newOpening() } : {}, rows, gone);
    await this.forgetGone(now);
  }

  private changeCode(s: Session) {
    s.code = tableCode(s.code);
    s.wrong = 0;
  }

  /** Null = the code from staff is right. Five wrong ones cancel it. */
  private async checkOpening(tableId: string, t: Table, code: string): Promise<Refusal | null> {
    const o = t.opening;
    if (o && o.until > Date.now()) {
      if (o.code === code) return null;
      if (++o.wrong >= OPENING_TRIES) t.opening = undefined;
      await this.save(tableId, t);
    }
    return refuse(403, 'That code isn’t right, or has run out. Ask the staff for a new one.', { need: 'presence' });
  }

  private room(code: string) {
    return this.env.ROOM.get(this.env.ROOM.idFromName(code));
  }

  // ---- Sockets: they only tell

  async fetch(req: Request): Promise<Response> {
    // Anyone can connect. One that never says who it is goes when the next comes, so they can't pile up.
    for (const { ws, att } of this.sockets()) if (att.since && att.since < Date.now() - HELLO_MS && !this.greeting.has(ws)) ws.close(4001, 'say hello first');
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ kind: new URL(req.url).pathname.endsWith('/staff-ws') ? 'staff' : 'guest', since: Date.now() } satisfies Att);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let msg: unknown;
    try {
      msg = JSON.parse(raw as string);
    } catch {
      return ws.close(4001, 'unreadable message');
    }
    try {
      const att = ws.deserializeAttachment() as Att;
      await (att.kind === 'staff' ? this.staffHello(ws, msg) : this.guestSays(ws, msg));
    } catch (err) {
      this.ctx.waitUntil(this.report(err, 'floor.message'));
      throw err;
    }
  }

  private async staffHello(ws: WebSocket, msg: unknown) {
    const hello = StaffHello.safeParse(msg);
    if (!hello.success) return ws.close(4001, 'ask for a new ticket');
    const key = `ticket:${await hash(hello.data.ticket)}`;
    const ticket = await this.ctx.storage.get<{ user: string; until: number }>(key);
    await this.ctx.storage.delete(key);
    if (!ticket || ticket.until < Date.now()) return ws.close(4001, 'ask for a new ticket');
    ws.serializeAttachment({ kind: 'staff', user: ticket.user } satisfies Att);
    await this.fresh();
    send(ws, this.staffMsg());
  }

  private async guestSays(ws: WebSocket, raw: unknown) {
    const msg = GuestClientMsg.safeParse(raw);
    if (!msg.success) return ws.close(4001, 'unreadable message');
    if (msg.data.type === 'hello') {
      if (this.greeting.has(ws) || (ws.deserializeAttachment() as GuestAtt).phone) return;
      const hello = this.guestHello(ws, msg.data.phone);
      this.greeting.set(ws, hello);
      return hello;
    }
    await this.greeting.get(ws);
    const { phone, tableId } = ws.deserializeAttachment() as GuestAtt;
    if (phone && tableId) await this.solo(tableId, phone, msg.data.game);
  }

  private async guestHello(ws: WebSocket, token: string) {
    await this.fresh();
    const h = await hash(token);
    const gone = await this.ctx.storage.get<Gone>(`gone:${h}`);
    const tableId = this.tableOfPhone(h);
    const s = tableId && this.tables.get(tableId)!.session;
    if (!s) {
      send(ws, { type: 'over', why: gone?.why ?? 'idle', loyalty: gone?.loyalty, night: gone?.night });
      return ws.close(4000, 'over');
    }
    ws.serializeAttachment({ kind: 'guest', phone: s.phones.find((p) => p.hash === h)!.id, tableId, sessionId: s.id } satisfies Att);
    await this.touch(tableId);
  }

  /** A game on one phone starts, or (null) stops. The server can't see how it ended, so it is never counted as finished. */
  private async solo(tableId: string, phone: string, game: string | null) {
    const gameId = game === null ? null : findGame(game)?.game.id;
    if (gameId === undefined) return;
    await this.at(tableId, async () => {
      const t = this.draft(tableId);
      const s = t.session;
      const now = Date.now();
      if (!s?.phones.some((p) => p.id === phone)) return;
      const old = s.solo[phone];
      if ((old?.gameId ?? null) === gameId) return; // the same again: the phone is back from a reload
      delete s.solo[phone];
      if (gameId) s.solo[phone] = { id: crypto.randomUUID(), playId: null, gameId, players: 1, atTable: [phone], startedAt: now };
      await this.save(tableId, t, [...(old ? [gameRow(s, old, now)] : []), ...(gameId ? [gameRow(s, s.solo[phone]!)] : [])]);
    });
  }

  async webSocketClose(ws: WebSocket) {
    const att = ws.deserializeAttachment() as Att;
    if (att.kind === 'guest' && att.tableId) await this.touch(att.tableId);
  }

  webSocketError(ws: WebSocket) {
    return this.webSocketClose(ws);
  }

  /** A phone came or went: clocks, storage and everyone's screens follow. */
  private touch(tableId: string) {
    return this.at(tableId, async () => {
      const t = this.draft(tableId);
      if (t.session) await this.save(tableId, t);
    });
  }

  private sockets() {
    return this.ctx.getWebSockets().flatMap((ws) => (ws.readyState === WebSocket.OPEN ? [{ ws, att: ws.deserializeAttachment() as Att }] : []));
  }

  /** Every phone (by id, of any table) with the app open. */
  private onPages(): Set<string> {
    return new Set(this.sockets().flatMap(({ att }) => (att.kind === 'guest' && att.phone ? [att.phone] : [])));
  }

  /** The table's phones with the app open or connected to the room. */
  private connected(s: Session, pages: Set<string>): Set<string> {
    return new Set(s.phones.map((p) => p.id).filter((id) => pages.has(id) || s.rooms.some((r) => r.report?.phones.includes(id))));
  }

  private tellGuests(tableId: string) {
    const s = this.tables.get(tableId)?.session;
    if (!s) return;
    const rooms = s.rooms.map(({ code, report }) => {
      const people = s.phones.filter((p) => p.room === code).map((p) => p.name);
      const game = report?.game;
      return { code, host: report?.host || people[0] || '', people, game: game && game.state !== 'ended' ? game.name : null };
    });
    const msg = { type: 'table' as const, label: this.label(tableId), since: iso(s.since), code: s.code, phones: s.phones.length, rooms, night: nightView(s.night), wifi: this.config.wifi, bill: billView(s.bill, this.config.showBill), };
    const { loyalty, currency } = this.config;
    for (const { ws, att } of this.sockets()) if (att.kind === 'guest' && att.sessionId === s.id) {
      const phone = s.phones.find((p) => p.id === att.phone);
      const me = phone?.member;
      send(ws, {
        ...msg,
        me: att.phone!,
        roomCode: phone?.room ?? null,
        offers: offerViews(s.offers, this.config.offers, att.phone!, Date.now()),
        loyalty: loyalty ? { me: me ? { name: me.name, points: me.points } : null, members: membersOf(s.phones).length, share: s.share ?? 'split', spend: loyalty.spend, currency } : null,
      });
    }
  }

  private tellStaff() {
    const staff = this.sockets().filter(({ att }) => att.kind === 'staff' && att.user);
    if (!staff.length) return;
    const msg = this.staffMsg();
    for (const { ws } of staff) send(ws, msg);
  }

  /** The last word to phones that are no longer at the table. */
  private sayOver(who: (att: GuestAtt) => boolean, why: Gone['why'], loyalty: Record<string, LoyaltyGain> = {}, night?: Night) {
    for (const { ws, att } of this.sockets()) {
      if (att.kind !== 'guest' || !att.phone || !who(att)) continue;
      send(ws, { type: 'over', why, loyalty: loyalty[att.phone], night });
      ws.close(4000, 'over');
    }
  }

  private staffMsg(): StaffMsg {
    const pages = this.onPages();
    return { type: 'floor', tables: this.config.tables.map((t) => this.staffTable(t.id, pages)) };
  }

  private staffTable(tableId: string, pages: Set<string>): StaffTable {
    const t = this.tables.get(tableId) ?? {};
    const s = t.session;
    const now = Date.now();
    const on = s && this.connected(s, pages);
    return {
      id: tableId,
      label: this.label(tableId),
      seats: this.config.tables.find((x) => x.id === tableId)?.seats ?? null,
      state: s ? 'open' : isLocked(t) ? 'locked' : 'free',
      lockedUntil: isLocked(t) ? iso(t.lockedUntil!) : null,
      openingCode: t.opening && t.opening.until > now ? { code: t.opening.code, until: iso(t.opening.until) } : null,
      session: s
        ? {
            id: s.id,
            since: iso(s.since),
            openedBy: s.openedBy,
            code: s.code,
            phones: s.phones.map((p) => ({ id: p.id, name: p.name, connected: on!.has(p.id) })),
            remote: remoteAt(s),
            game: s.rooms.find((r) => r.game)?.game?.gameId ?? Object.values(s.solo)[0]?.gameId ?? null,
            playSeconds: Math.round(playedMs(s, now) / 1000),
            partySize: s.party,
            bill: billView(s.bill, true),
            loyalty: this.config.loyalty ? { members: membersOf(s.phones).length, share: s.share ?? 'split' } : null,
          }
        : null,
    };
  }

  // ---- What the cafe set

  private label(tableId: string): string {
    return this.config.tables.find((t) => t.id === tableId)?.label ?? '';
  }

  /** Is this one of the cafe's tables? */
  private async find(tableId: string): Promise<boolean> {
    const has = () => this.config.tables.some((t) => t.id === tableId);
    await this.fresh();
    if (!has()) await this.read(); // made a moment ago
    return has();
  }

  private async takesGuests(tableId: string): Promise<boolean> {
    return (await this.find(tableId)) && this.config.active;
  }

  private async fresh() {
    if (Date.now() - this.readAt > FRESH_MS) await this.read();
  }

  /** The cafe's settings and tables from the database; when it can't be reached, what we had stays. */
  private read(): Promise<void> {
    return this.at('config', () => this.readNow()); // in turn, so an older answer can't replace a newer one
  }

  private async readNow() {
    this.readAt = Date.now();
    const sql = this.openDb();
    try {
      const [cafe] = await sql<{ status: string; wifi: string | null; password: string; currency: string; showBill: boolean; timezone: string; loyaltyOn: boolean; spend: number }[]>`
        SELECT status, timezone, wifi_name AS wifi, wifi_password AS password, currency, show_bill_amount AS "showBill", loyalty_on AND ${loyaltyOpen(sql)} AS "loyaltyOn", loyalty_spend_minor::float8 AS spend FROM cafes WHERE id = ${this.cafeId}::uuid`;
      if (!cafe && !this.tables.size) return; // nobody's cafe: keep nothing
      const rows = await sql<Config['tables']>`SELECT id, label, seats FROM cafe_tables WHERE cafe_id = ${this.cafeId}::uuid AND archived_at IS NULL ORDER BY position, created_at, label`;
      const active = cafe?.status === 'active';
      this.config = { active, wifi: active && cafe.wifi ? { name: cafe.wifi, password: cafe.password } : null, currency: cafe?.currency ?? '', showBill: cafe?.showBill ?? false, timezone: cafe?.timezone ?? 'UTC', loyalty: active && cafe.loyaltyOn ? { spend: cafe.spend } : null, offers: await liveOffers(sql, this.cafeId), tables: rows.map((r) => ({ ...r })) };
      await this.ctx.storage.put('config', this.config);
      this.ctx.waitUntil(this.endArchived());
    } catch (err) {
      await this.report(err, 'floor.read');
    } finally {
      await sql.end({ timeout: 0 });
    }
  }

  /** A phone can open a table in the instant it is taken off the cafe's list: that stay ends here. `read` doesn't wait for it, as that may itself run inside `at`. */
  private async endArchived() {
    for (const tableId of [...this.tables.keys()])
      if (!this.config.tables.some((x) => x.id === tableId))
        await this.at(tableId, async () => {
          if (this.tables.get(tableId)?.session) await this.end(tableId, 'cleared');
          this.tables.delete(tableId);
          await this.ctx.storage.delete(`t:${tableId}`);
        });
  }

  // ---- Time

  /** The one alarm: the earliest thing that happens by itself. */
  private async schedule() {
    const now = Date.now();
    const due = [...this.tables.values()].flatMap((t) => [t.session && idleAt(t.session), t.lockedUntil, t.opening?.until]);
    if (this.config.active) for (const { session: s } of this.tables.values()) due.push((s && nextOffer(this.config.offers, this.offerFacts(s, now), now, this.config.timezone)) ?? undefined);
    if (this.waiting) due.push(Math.max(this.retryAt, Date.now() + 30_000));
    const next = Math.min(...due.filter((d) => d !== undefined));
    if (next < Infinity) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    try {
      for (const tableId of [...this.tables.keys()]) await this.at(tableId, () => this.passTime(tableId));
      if (this.waiting) await this.flush();
      await this.schedule();
    } catch (err) {
      this.ctx.waitUntil(this.report(err, 'floor.alarm'));
      throw err;
    }
  }

  private async passTime(tableId: string) {
    const t = this.draft(tableId);
    const s = t.session;
    const now = Date.now();
    if (!s) {
      const ran = (until?: number) => until !== undefined && until <= now;
      if (!ran(t.lockedUntil) && !ran(t.opening?.until)) return;
      if (ran(t.lockedUntil)) t.lockedUntil = undefined;
      if (ran(t.opening?.until)) t.opening = undefined;
      return this.save(tableId, t);
    }
    if (idleAt(s) > now) {
      if (this.config.active && dueOffer(this.config.offers, this.offerFacts(s, now), now, this.config.timezone)) await this.save(tableId, t);
      return;
    }
    // Only a room says someone is here: ask it, in case its last word got lost.
    const rows: Write[] = [];
    for (const { code, report } of s.rooms) if (report?.phones.length) rows.push(...this.take(s, (await this.room(code).reportTo(s.id)) ?? { at: now, code, host: report.host, phones: [], out: [], remote: 0, game: null }));
    await this.save(tableId, t, rows);
    if (idleAt(this.tables.get(tableId)!.session!) <= now) await this.end(tableId, 'idle');
  }

  private async forgetGone(now: number) {
    const old = [...(await this.ctx.storage.list<Gone>({ prefix: 'gone:' }))].filter(([, g]) => now - g.at > GONE_MS).map(([key]) => key);
    old.push(...[...(await this.ctx.storage.list<number[]>({ prefix: 'redeem:' }))].filter(([, tries]) => now - tries.at(-1)! > CLAIM_TRIES.ms).map(([key]) => key));
    for (let i = 0; i < old.length; i += 128) await this.ctx.storage.delete(old.slice(i, i + 128)); // 128 keys a call at most
  }

  // ---- The database: a record of what happened, never waited for

  private sessionRow(tableId: string, s: Session, end?: { endedAt: number; reason: EndReason }): Write {
    const { id, roomCode, since, openedBy, joined, peak, remote, party } = s;
    return {
      row: 'session', id, tableId, roomCode, since, openedBy, phones: joined, peak, remote, party,
      endedAt: end?.endedAt ?? null, reason: end?.reason ?? null, playSeconds: Math.round(playedMs(s, end?.endedAt ?? Date.now()) / 1000),
    };
  }

  /** Send the waiting rows, oldest first. If the database is away they stay, and the alarm tries again. */
  private async flush() {
    if (this.flushing || Date.now() < this.retryAt) return;
    this.flushing = true;
    const sql = this.openDb();
    try {
      while (this.waiting) {
        this.waiting = false; // set again by a save while we send
        const batch = await this.ctx.storage.list<Write>({ prefix: 'q:', limit: 100 });
        if (batch.size) this.waiting = true; // look again: there may be more
        for (const [key, row] of batch) {
          await this.write(sql, row).catch(async (err: unknown) => {
            if (!isRejected(err)) throw err;
            await this.report(err, 'floor.write');
          });
          await this.ctx.storage.delete(key);
        }
      }
      this.fails = this.retryAt = 0;
    } catch (err) {
      this.waiting = true;
      this.retryAt = Date.now() + Math.min(5 * MIN, 5000 * 2 ** this.fails);
      if (!this.fails++) await this.report(err, 'floor.write');
      await this.schedule();
    } finally {
      this.flushing = false;
      await sql.end({ timeout: 0 });
    }
  }

  private async write(sql: Sql, w: Write) {
    const time = (ms: number | null) => (ms === null ? null : new Date(ms));
    if (w.row === 'session')
      await sql`
        INSERT INTO table_sessions (id, cafe_id, table_id, room_code, started_at, ended_at, end_reason, end_estimated, opened_by, phones, peak_group, remote_players, party_size, play_seconds)
        VALUES (${w.id}, ${this.cafeId}, ${w.tableId}, ${w.roomCode}, ${time(w.since)}, ${time(w.endedAt)}, ${w.reason}, ${w.reason === 'idle'}, ${w.openedBy}, ${w.phones}, ${w.peak}, ${w.remote}, ${w.party}, ${w.playSeconds})
        ON CONFLICT (id) DO UPDATE SET room_code = excluded.room_code, ended_at = excluded.ended_at, end_reason = excluded.end_reason, end_estimated = excluded.end_estimated, phones = excluded.phones,
          peak_group = excluded.peak_group, remote_players = excluded.remote_players, party_size = excluded.party_size, play_seconds = excluded.play_seconds`;
    else if (w.row === 'offer' || w.row === 'claim') await writeOffer(sql, this.cafeId, w);
    else if (w.row === 'phone')
      await sql`
        INSERT INTO session_phones (session_id, phone_id, joined_at, left_at, removed) VALUES (${w.sessionId}, ${w.id}, ${time(w.joinedAt)}, ${time(w.leftAt)}, ${w.removed})
        ON CONFLICT (session_id, phone_id) DO UPDATE SET left_at = excluded.left_at, removed = excluded.removed`;
    else if (w.row === 'bill') await writeBill(sql, this.cafeId, w);
    else if (w.row === 'points') await writePoints(sql, this.cafeId, w);
    else
      await sql`
        INSERT INTO session_games (id, session_id, play_id, game_id, players, at_table, started_at, ended_at, finished)
        VALUES (${w.id}, ${w.sessionId}, ${w.playId}, ${w.gameId}, ${w.players}, ${w.atTable}::uuid[], ${time(w.startedAt)}, ${time(w.endedAt)}, ${w.finished})
        ON CONFLICT (id) DO UPDATE SET ended_at = excluded.ended_at, finished = excluded.finished`;
  }

  private report(err: unknown, where: string) {
    return reportError(this.env, err, { where });
  }
}
