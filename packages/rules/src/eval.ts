import {
  type Amount,
  type BattleShip,
  type Card,
  type CardId,
  type Cond,
  type Effect,
  type GameDef,
  type GameIntent,
  type GameState,
  type LandColour,
  type ImposterRole, MafiaRole,
  type PlayerRef,
  type Rank,
  type RuleZoneRef,
  type RulesView,
  type SeatId,
  type Suit,
  type Trigger,
  type ZoneRef,
  counterKey,
  zoneKey,
} from '@cardtable/schema';
import { cardValue, colourOf, face, list, matchesFilter, ruleRank, strength, wildTest } from './cards';
import { compareScores, minDeadwood, teenPattiScore } from './forms';

/** land pattern: a street or building in front of a player, and the colour it counts as. */
export type LandPlaced = { card: CardId; colour: LandColour };

type KriegMine = NonNullable<RulesView['kriegMine']>[string];

/** Rules-side game state the engine doesn't keep (GameState is frozen). Plain JSON; persist it beside the game. */
export interface RulesState {
  round: number;
  dealer: SeatId | null;
  /** 1 = engine turn order, -1 = reversed by a `reverse` effect. */
  dir: 1 | -1;
  phase: RulesView['phase'];
  /** Extra seats to skip on the next pattern advance. */
  skip: number;
  trump: Suit | null;
  /** Suit named by `chooseSuit`; replaces the top card's suit for `matchesTop` until the next play. */
  chosenSuit: Suit | null;
  /**
   * Pending stacked draw (`drawStack`): only `rank` may be played on it (null: nothing), else the player draws `count`.
   * `bluff` (Wild Draw Four): the player to move may challenge; `lied` = its player held a card of the colour in play.
   */
  drawStack?: { count: number; rank: string | null; bluff?: { seat: SeatId; lied: boolean } } | null;
  /** The last challenge's outcome, public until the next play (RulesView.called). */
  called?: NonNullable<RulesView['called']> | null;
  /** A seat must answer before play goes on. */
  prompt: { kind: 'chooseSuit' | 'chooseTrump' | 'callPartners' | 'swapHands'; seat: SeatId } | null;
  trick: { seat: SeatId; card: CardId }[];
  /** Seats that hold cards when the trick was led (the trick completes when they have all played). */
  trickSize: number;
  /** play-and-claim: the last play and its claim. Liar's Last Card: `honest` = the face-down card really matches. */
  claim: { seat: SeatId; rank: Rank | null; cards: CardId[]; honest?: boolean } | null;
  pendingClaim: Rank | null;
  challenger: SeatId | null;
  /** play-and-claim: window passes, or consecutive turn passes. */
  passes: SeatId[];
  turnPasses: number;
  /** System skips are on their way to this seat; turn events before it are ignored. */
  turnTarget: SeatId | null;
  /** Turns passed automatically in a row (guards against an endless noLegalPlay loop). */
  autoPasses: number;
  winners: SeatId[];
  gameWinners: SeatId[] | null;
  lastActor: SeatId | null;
  /** Auction games (trick pattern with `auction`): the bidding and the bid team. All public (RulesView.auction). */
  auction?: NonNullable<RulesView['auction']> | null;
  /** Multi-round games: rounds in the game and the score sheet (public: RulesView.rounds / history). */
  rounds?: number;
  history?: NonNullable<RulesView['history']>;
  /** Exact-bid games (trick pattern with `bids`): this round's bids and tricks. All public (RulesView.bids). */
  bids?: NonNullable<RulesView['bids']>;
  /** Hearts: `chosen` = each seat's 3 cards to pass (secret until all are in); `received` = what each was passed. */
  hearts?: NonNullable<RulesView['hearts']> & { chosen: Record<SeatId, CardId[]>; received: Record<SeatId, CardId[]> };
  /** German Whist. All public (RulesView.whist). */
  whist?: NonNullable<RulesView['whist']>;
  /** speed pattern. Every card lives here: `hands` by slot (each their own: RulesView.slots), personal piles (`draw`), `stuck` piles, and `under` = all played cards but the two on top. `shuffling` as in golf. */
  speed?: Omit<NonNullable<RulesView['speed']>, 'left' | 'stuck'> & { hands: Record<SeatId, (CardId | null)[]>; draw: Record<SeatId, CardId[]>; stuck: [CardId[], CardId[]]; under: CardId[]; shuffling: 'deal' | 'refill' | null };
  /** elevens pattern. Every card in play lives here: `hands` (each their own: RulesView.hands), the deck (`draw`, top last) and what each has collected (`won`). */
  elevens?: Omit<NonNullable<RulesView['elevens']>, 'held' | 'won' | 'stock'> & { hands: Record<SeatId, CardId[]>; draw: CardId[]; won: Record<SeatId, CardId[]> };
  /** scat pattern. Every card lives here: `hands` (each their own: RulesView.hands), the stock (`draw`) and discard `pile` (top last). `shuffling`: a shuffle is on its way to deal, or to make a new stock. */
  scat?: Omit<NonNullable<RulesView['scat']>, 'stock' | 'discard'> & { hands: Record<SeatId, CardId[]>; draw: CardId[]; pile: CardId[]; shuffling: 'deal' | 'refill' | null };
  /** golf pattern. Every card lives here, never in a zone: `hands` by slot, the stock (`draw`) and discard `pile` (top last). `shuffling`: a shuffle is on its way to deal, or to make a new stock. */
  golf?: Omit<NonNullable<RulesView['golf']>, 'grids' | 'stock' | 'discard'> & { hands: Record<SeatId, { card: CardId; up: boolean }[]>; draw: CardId[]; pile: CardId[]; shuffling: 'deal' | 'refill' | null };
  /** ten pattern. `piles` = each player's face-down cards (top last), `picks` = the pile each chose for their next card, in the order they chose. */
  ten?: Omit<NonNullable<RulesView['ten']>, 'left' | 'chosen'> & { piles: Record<SeatId, CardId[]>; picks: Record<SeatId, number> };
  /** boom pattern. Every card lives here: `hands` (each their own: RulesView.hands) and the draw pile (`draw`, top last). `todo` = who still plays to this hand after `turn`. */
  boom?: Omit<NonNullable<RulesView['boom']>, 'counts' | 'stock'> & { hands: Record<SeatId, CardId[]>; draw: CardId[]; todo: SeatId[] };
  /** goose pattern. All public (RulesView.goose). */
  goose?: NonNullable<RulesView['goose']>;
  /** bagh pattern. All public (RulesView.bagh). `seen` = positions since the last goat came in or was eaten: none may come back. */
  bagh?: Omit<NonNullable<RulesView['bagh']>, 'banned'> & { seen: string[] };
  /** reversi pattern. All public (RulesView.reversi). */
  reversi?: NonNullable<RulesView['reversi']>;
  /** mansion pattern. All public (RulesView.mansion). */
  mansion?: NonNullable<RulesView['mansion']>;
  /** latrunculi pattern. All public (RulesView.latrunculi). */
  latrunculi?: NonNullable<RulesView['latrunculi']>;
  /** krieg pattern. Server-only: `armies`, `missions`, `drafts` (this turn's orders), `foes`, `news`, `frames` (the view gives each side its own). */
  krieg?: Omit<NonNullable<RulesView['krieg']>, 'result'> & {
    armies: Record<SeatId, KriegMine['units']>;
    missions: Record<SeatId, number>;
    drafts: Record<SeatId, KriegMine['orders']>;
    reached: SeatId[];
    foes: Record<SeatId, KriegMine['foes']>;
    news: Record<SeatId, KriegMine['news']>;
    frames: NonNullable<NonNullable<RulesView['krieg']>['result']>['frames'];
  };
  /** four pattern. All public (RulesView.four). */
  four?: NonNullable<RulesView['four']>;
  /** battle pattern. `fleets` = where everyone's ships are (each their own: RulesView.fleets); `fired` = the shots at each sea. */
  battle?: Omit<NonNullable<RulesView['battle']>, 'seas' | 'ready' | 'shots'> & { fleets: Record<SeatId, BattleShip[]>; fired: Record<SeatId, number[]> };
  /** who pattern. `faces` = the secret faces, `down` = the faces each player has turned down (each their own: RulesView.boards). `deals` = shuffles used. */
  who?: Omit<NonNullable<RulesView['who']>, 'left'> & { faces: Record<SeatId, number>; down: Record<SeatId, number[]>; dealing: boolean };
  /** same pattern. `pile` = the cards to come, next first. `until` = when each player's wait after a wrong tap ends (ms). */
  same?: Omit<NonNullable<RulesView['same']>, 'left'> & { pile: number[]; until: Record<SeatId, number>; cards: number };
  /**
   * land pattern. Every card lives here: `hands` (each their own: RulesView.hands), banks, streets and buildings with the
   * colour they count as, the stock (`draw`) and discard `pile` (top last). `spare` = the order of the next new stock.
   * `ending`: the turn ends once nothing is pending; `again` = the same player follows. `tick` = moves made (the clock's key).
   */
  land?: Omit<NonNullable<RulesView['land']>, 'tables' | 'stock' | 'discard'> & {
    hands: Record<SeatId, CardId[]>;
    banks: Record<SeatId, CardId[]>;
    streets: Record<SeatId, LandPlaced[]>;
    builds: Record<SeatId, LandPlaced[]>;
    draw: CardId[];
    pile: CardId[];
    spare: CardId[];
    ending: boolean;
    again: boolean;
    tick: number;
  };
  /**
   * judge pattern. `subs` (who submitted which cards) and `votes` (who voted for which group) are private: viewOf
   * only shows who is done, until `last` names the round's winners.
   */
  judge?: Omit<NonNullable<RulesView['judge']>, 'submitted' | 'voted'> & { rando: boolean; subs: Record<string, CardId[]>; votes: Record<SeatId, number> };
  /** spin pattern (Truth or Dare). All public (RulesView.spin): the asker's options are private as their hand. */
  spin?: NonNullable<RulesView['spin']>;
  /** nhie pattern (Never Have I Ever). `answers` stay private until everyone has answered (RulesView.nhie.last). */
  nhie?: Omit<NonNullable<RulesView['nhie']>, 'answered'> & { answers: Record<SeatId, boolean> };
  /** Votes stay here (voter → pick) until the reveal; the view shows who voted, and each phone its own ballot. */
  mlt?: Omit<NonNullable<RulesView['mlt']>, 'voted'> & { votes: Record<SeatId, SeatId> };
  /** draw pattern. `word` = the drawer's word, shown (RulesView.words) only to the drawer. */
  draw?: NonNullable<RulesView['draw']> & { word: CardId | null };
  /** klondike pattern. All public (RulesView.klondike). */
  klondike?: NonNullable<RulesView['klondike']>;
  /** trivia pattern. `picks` = this question's picks (private until the reveal). */
  trivia?: Omit<NonNullable<RulesView['trivia']>, 'answered'> & { picks: Record<SeatId, number> };
  /** twotruths pattern. `drafts`/`lies` = each player's statements and which is the lie; `votes` = this subject's votes (all private until the reveal). */
  twotruths?: Omit<NonNullable<RulesView['twotruths']>, 'voted'> & { drafts: Record<SeatId, string[]>; lies: Record<SeatId, number>; votes: Record<SeatId, number> };
  /** hotseat pattern. `picks` = the hot seat's pick and everyone's prediction (private until the reveal: RulesView.choices, each their own). */
  hotseat?: Omit<NonNullable<RulesView['hotseat']>, 'answered'> & { picks: Record<SeatId, boolean> };
  /** npat pattern. `drafts` = each player's answers as last saved (private until the round ends: RulesView.drafts, each their own). */
  npat?: NonNullable<RulesView['npat']> & { drafts: Record<SeatId, string[]>; letters: string; pick: number };
  /** guess pattern. `word` = the word up now, shown (RulesView.words) only to `seers`: the players but the guesser when it went up (Charades: the actor and the other team). */
  guess?: NonNullable<RulesView['guess']> & { word: CardId | null; seers: SeatId[] };
  /** housie pattern. Tickets, marks and the called numbers are private (RulesView.tickets: each seat its own, the host the numbers). */
  housie?: Omit<NonNullable<RulesView['housie']>, 'count'> & { tickets: Record<SeatId, number[][]>; marks: Record<SeatId, number[]>; called: number[] };
  /**
   * cabo pattern. Every card lives here, never in a zone (the deck zone only shuffles): `hands` by slot (null = matched
   * away), the `draw` pile and the discard `pile` (top last), the turn player's `drawn` card. `known` = what each seat
   * has seen and is still where they saw it (key "seat:slot"); `glimpse` = what each is looking at now. `shuffling`:
   * a shuffle is on its way to deal the round or to turn the discard into a new draw pile. `starter` leads the round.
   */
  cabo?: Omit<NonNullable<RulesView['cabo']>, 'slots' | 'discard' | 'piles'> & {
    hands: Record<SeatId, (CardId | null)[]>;
    draw: CardId[];
    pile: CardId[];
    drawn: CardId | null;
    known: Record<SeatId, Record<string, CardId>>;
    glimpse: Record<SeatId, { seat: SeatId; slot: number; card: CardId }[]>;
    shuffling: 'deal' | 'refill' | null;
    starter: SeatId | null;
  };
  /** imposter pattern. Roles and words are private until the round is won: viewOf shows each seat only its own word. */
  imposter?: Omit<NonNullable<RulesView['imposter']>, 'counts'> & {
    counts: { imposters: number; white: number };
    roles: Record<SeatId, ImposterRole>;
    words: { word: string; other: string } | null;
    /** The deal's shuffled order, until the word lands too. */
    perm: number[] | null;
  };
  /** lobbyist pattern. Answers, votes and who the Lobbyist is stay here until the reveal; viewOf shows each phone only its own. */
  lobbyist?: Omit<NonNullable<RulesView['lobbyist']>, 'answered' | 'voted'> & { answers: Record<SeatId, boolean>; votes: Record<SeatId, SeatId>; lobbyist: SeatId | null };
  /** mafia pattern. Roles, night picks and police results are private: viewOf shows each seat only its own (RulesView.secret). */
  mafia?: Omit<NonNullable<RulesView['mafia']>, 'voted' | 'alive' | 'roles'> & {
    roles: Record<SeatId, MafiaRole>;
    /** Seats still in (dead players watch). */
    alive: SeatId[];
    /** Tonight's picks by mafia, police and doctors; then today's votes. */
    picks: Record<SeatId, SeatId>;
    votes: Record<SeatId, SeatId>;
    /** Night teams whose top pick tied tonight: they pick again. */
    revote: MafiaRole[];
    checks: Record<SeatId, { seat: SeatId; mafia: boolean }[]>;
  };
}

/** An intent the rules want applied. actor null = system: apply as the GM and stamp the events with actor null. */
export interface RuleIntent {
  actor: SeatId | null;
  intent: GameIntent;
}

export interface Ctx {
  def: GameDef;
  state: GameState;
  rs: RulesState;
  self: SeatId | null;
  /** Owner of the trigger zone. */
  owner?: SeatId | null;
  /** Zone being played to. */
  target?: ZoneRef;
  /** Cards just played (or being played); the last one lands on top and is the one checked. */
  played: Card[];
  /** Target zone cards before the move. */
  targetBefore?: Card[];
  /** Led card of the current trick, as it was before this play. */
  led?: Card | null;
  /** Cards that are leaving their zone (legal checks): `forms` ignores them. */
  leaving?: Set<CardId>;
}

class RuleError extends Error {}
export const fail = (m: string): never => {
  throw new RuleError(m);
};

// ---- seats, teams, counters ----

/** Playing seats in the engine's turn order (seats order, reversed for counterclockwise). */
export function turnOrder(state: GameState): SeatId[] {
  const p = state.seats.filter((s) => s.plays && s.role !== 'spectator').map((s) => s.id);
  return state.def.turns.order === 'clockwise' ? p : p.reverse();
}

/** Shedding games that play on until one player is left (play-and-claim: Bluff): a `win` finishes that player, not the round. */
export const playsToLast = (def: GameDef) => (typeof def.turn === 'object' ? def.turn.pattern : def.turn) === 'play-and-claim';

/** Seats still in play: turn order minus finished seats (rs.winners, in finishing order) in play-to-last games. */
export function activeOrder(state: GameState, rs: RulesState): SeatId[] {
  const order = turnOrder(state);
  return playsToLast(state.def) ? order.filter((s) => !rs.winners.includes(s)) : order;
}

/** The seat `n` steps from `seat` in rules direction (`dir`), counting only active seats (`seat` itself may have finished). */
export function stepSeat(state: GameState, rs: RulesState, seat: SeatId, n: number): SeatId {
  const order = turnOrder(state);
  const live = activeOrder(state, rs);
  if (live.length === order.length) {
    const i = order.indexOf(seat);
    const k = (((i + n * rs.dir) % order.length) + order.length) % order.length;
    return order[k]!;
  }
  if (!live.length) return seat;
  const step = (n < 0 ? -1 : 1) * rs.dir;
  let i = order.indexOf(seat);
  for (let left = Math.abs(n); left > 0; ) {
    i = (i + step + order.length) % order.length;
    if (live.includes(order[i]!)) left--;
  }
  return order[i]!;
}

/** Team id of a seat with `teams: "opposite"`: "team1" for the 1st, 3rd, … playing seat in seat order. */
export function teamOf(state: GameState, seat: SeatId): string {
  const i = state.seats.filter((s) => s.plays && s.role !== 'spectator').findIndex((s) => s.id === seat);
  return `team${(i % 2) + 1}`;
}
const teamSeats = (state: GameState, team: string) => turnOrder(state).filter((s) => teamOf(state, s) === team);

/** Counter instance for a seat: `each` → the seat's, `team` → its team's ("tricks@team1"), `table` → the shared one. */
export function counterRef(def: GameDef, state: GameState, id: string, seat: SeatId | null) {
  const c = def.counters.find((x) => x.id === id) ?? fail(`no counter "${id}"`);
  if (c.owner === 'table') return { counter: id };
  if (!seat) return fail(`counter "${id}" needs a player`);
  return { counter: id, seat: c.owner === 'team' ? teamOf(state, seat) : seat };
}
export function counterValue(def: GameDef, state: GameState, id: string, seat: SeatId | null): number {
  const ref = counterRef(def, state, id, seat);
  return state.counters[counterKey(ref)] ?? def.counters.find((x) => x.id === id)!.initial;
}

// ---- zones ----

/** The per-player hand zone ("hand", else the first `each` zone; "hand" when there is none, which then matches nothing). */
export const handZone = (def: GameDef) =>
  def.zones.find((z) => z.id === 'hand' && z.owner === 'each')?.id ?? def.zones.find((z) => z.owner === 'each')?.id ?? 'hand';
export const cardsAt = (state: GameState, r: ZoneRef): Card[] => (state.zones[zoneKey(r)]?.cards ?? []).map((c) => face(c.id));

/** True if a selector item ("discard", "tableau*") names this zone id. */
export const selMatches = (sel: string, zone: string) => (sel.endsWith('*') ? new RegExp(`^${sel.slice(0, -1)}\\d+$`).test(zone) : sel === zone);

function zoneIds(def: GameDef, id: string): string[] {
  const ids = def.zones.map((z) => z.id).filter((z) => selMatches(id, z));
  return ids.length ? ids : fail(`no zone "${id}"`);
}

/** Zone instances a rule zone ref names (not "played"). */
export function resolveZones(c: Ctx, ref: RuleZoneRef): ZoneRef[] {
  if (ref === 'target') return [c.target ?? fail('no target zone here')];
  const id = typeof ref === 'string' ? ref : ref.zone;
  const of = typeof ref === 'string' ? undefined : ref.of;
  return zoneIds(c.def, id).flatMap((zone) => {
    if (c.def.zones.find((z) => z.id === zone)!.owner === 'table') return [{ zone }];
    const seats = of === 'all' ? turnOrder(c.state) : of ? players(c, of) : [c.self ?? fail(`zone "${zone}" needs a player`)];
    return seats.map((seat) => ({ zone, seat }));
  });
}

function cardsOf(c: Ctx, ref: RuleZoneRef): Card[] {
  if (ref === 'played') return c.played;
  if (ref === 'target' && c.targetBefore) return c.targetBefore;
  return resolveZones(c, ref).flatMap((r) => cardsAt(c.state, r));
}

// ---- players ----

export function trickWinner(def: GameDef, rs: RulesState): SeatId | null {
  const plays = rs.trick.map((p) => ({ seat: p.seat, c: face(p.card) }));
  const led = plays[0]?.c.suit;
  const pool = plays.filter((p) => rs.trump && p.c.suit === rs.trump);
  const cands = pool.length ? pool : plays.filter((p) => p.c.suit === led);
  let best = cands[0];
  // `>=`: of two identical cards (two decks) the one played later wins (kalinitidi.com). One deck never ties.
  for (const p of cands) if (strength(def, p.c.rank) >= strength(def, best!.c.rank)) best = p;
  return best?.seat ?? null;
}

export function players(c: Ctx, ref: PlayerRef): SeatId[] {
  const self = () => c.self ?? fail('no acting player here');
  if (typeof ref === 'string')
    switch (ref) {
      case 'self':
        return [self()];
      case 'owner':
        return [c.owner ?? fail('no zone owner here')];
      case 'next':
        return [stepSeat(c.state, c.rs, self(), 1)];
      case 'prev':
        return [stepSeat(c.state, c.rs, self(), -1)];
      case 'others':
        return turnOrder(c.state).filter((s) => s !== self());
      case 'opponents': {
        const s = self();
        return turnOrder(c.state).filter((x) => x !== s && (!c.def.teams || teamOf(c.state, x) !== teamOf(c.state, s)));
      }
      case 'trickWinner':
        return [trickWinner(c.def, c.rs) ?? fail('no trick in play')];
      case 'claimer':
        return [c.rs.claim?.seat ?? fail('no claim')];
      case 'challenger':
        return [c.rs.challenger ?? fail('no challenger')];
    }
  if ('bestHand' in ref) {
    // shortcut: only Teen Patti order; poker fails (degrades to a log flag) until the Phase 4 bet-round work.
    if (ref.bestHand.order === 'poker') fail('poker hand order is not supported yet');
    let best: { seat: SeatId; score: number[] } | null = null;
    for (const seat of turnOrder(c.state)) {
      const score = teenPattiScore(cardsAt(c.state, { zone: ref.bestHand.zone, seat }));
      if (!best || compareScores(score, best.score) > 0) best = { seat, score };
    }
    return best ? [best.seat] : [];
  }
  // most / least: candidates are teams if the first counter is team-owned, else seats; later ids break ties.
  const ids = list('most' in ref ? ref.most : ref.least);
  const sign = 'most' in ref ? 1 : -1;
  const team = c.def.counters.find((x) => x.id === ids[0])?.owner === 'team';
  const cands = team ? [...new Set(turnOrder(c.state).map((s) => teamOf(c.state, s)))].map((t) => teamSeats(c.state, t)) : turnOrder(c.state).map((s) => [s]);
  const key = (seats: SeatId[]) => ids.map((id) => sign * counterValue(c.def, c.state, id, seats[0]!));
  return cands.reduce((a, b) => (compareScores(key(b), key(a)) > 0 ? b : a));
}

// ---- amounts and conditions ----

export function amount(c: Ctx, a: Amount): number {
  if (typeof a === 'number') return a;
  if (a === 'round') return c.rs.round;
  let v: number;
  const wild = wildTest(c.def, c.state);
  if ('count' in a) v = cardsOf(c, a.count).filter((x) => !a.where || matchesFilter(x, a.where)).length;
  else if ('sum' in a) v = cardsOf(c, a.sum).filter((x) => !a.where || matchesFilter(x, a.where)).reduce((s, x) => s + cardValue(c.def, x, wild), 0);
  else if ('deadwood' in a) v = deadwood(c, cardsOf(c, a.deadwood), { groups: 'setOrRun', size: 3 });
  else v = counterValue(c.def, c.state, a.counter, players(c, a.of ?? 'self')[0] ?? null);
  v = v * (a.times ?? 1) + (a.plus ?? 0);
  return a.max === undefined ? v : Math.min(v, a.max);
}

function deadwood(c: Ctx, cards: Card[], f: { groups: 'set' | 'run' | 'setOrRun'; size?: number; minRuns?: number; minPureRuns?: number }) {
  const wild = wildTest(c.def, c.state);
  const ace = c.def.cardOrder?.ace ?? 'high';
  return minDeadwood(cards, { ...f, size: f.size ?? 3, ace, isWild: wild, value: (x) => cardValue(c.def, x, wild) });
}

const OPS = { eq: (a: number, b: number) => a === b, ne: (a: number, b: number) => a !== b, lt: (a: number, b: number) => a < b, lte: (a: number, b: number) => a <= b, gt: (a: number, b: number) => a > b, gte: (a: number, b: number) => a >= b };

const checked = (c: Ctx) => c.played.at(-1) ?? fail('no card played');

function topOf(c: Ctx, zone: RuleZoneRef): Card | undefined {
  return cardsOf(c, zone).at(-1);
}

export function cond(c: Ctx, k: Cond): boolean {
  if ('any' in k) return k.any.some((x) => cond(c, x));
  if ('all' in k) return k.all.every((x) => cond(c, x));
  if ('not' in k) return !cond(c, k.not);
  if ('cmp' in k) return OPS[k.cmp[1]](amount(c, k.cmp[0]), amount(c, k.cmp[2]));
  if ('rank' in k) return list(k.rank).map(ruleRank).includes(checked(c).rank);
  if ('suit' in k) return list(k.suit).includes(checked(c).suit!);
  if ('colour' in k) return colourOf(checked(c).suit) === k.colour;
  if ('followsSuit' in k) return !c.led || checked(c).suit === c.led.suit;
  if ('matchesClaim' in k) {
    const cl = c.rs.claim ?? fail('no claim');
    return cl.cards.every((id) => face(id).rank === cl.rank);
  }
  if ('matchesTop' in k) {
    const zone = k.zone ?? 'target';
    const top = topOf(c, zone);
    if (!top) return false;
    const card = checked(c);
    const suit = zone === 'target' && c.rs.chosenSuit ? c.rs.chosenSuit : top.suit;
    // A colourless top (a Wild turned up at the start, no colour named yet): any card goes.
    if (!suit && top.rank !== 'JK' && k.matchesTop.includes('suit')) return true;
    return k.matchesTop.some((a) =>
      a === 'rank' ? card.rank === top.rank : a === 'suit' ? !!suit && card.suit === suit : !!top.suit && colourOf(card.suit) === colourOf(suit),
    );
  }
  if ('rankVs' in k) {
    const ref = k.rankVs.card === 'led' ? c.led : topOf(c, k.rankVs.zone ?? 'target');
    if (!ref) return false;
    const d = strength(c.def, checked(c).rank) - strength(c.def, ref.rank);
    return { higher: d > 0, lower: d < 0, next: d === 1, prev: d === -1 }[k.rankVs.cmp];
  }
  // forms: the cards left in `of` after this play (or the played cards themselves).
  const of = k.forms.of ?? 'played';
  const cards = of === 'played' ? c.played : cardsOf(c, of).filter((x) => !c.leaving?.has(x.id));
  return deadwood(c, cards, k.forms) <= (k.forms.maxDeadwood ?? 0);
}

// ---- effects ----

/** Outputs of one rules step; `state` is a working copy that tracks the emitted intents. */
export interface Run {
  def: GameDef;
  state: GameState;
  rs: RulesState;
  intents: RuleIntent[];
  log: string[];
  /** When the intent arrived (ms), for the few rules that need it. Only set for rules intents. */
  now: number;
  roundOver: boolean;
  /** Set by `endTrick`: who leads next. */
  trickEnded: SeatId | null;
  /** Set by `drawUntilPlayable`: the machine draws for this seat until it can play. */
  drawUntil?: SeatId;
  /** Give the turn to `seat` the machine's way (patterns call this; the machine supplies it). */
  giveTurn: (seat: SeatId) => void;
  /** The machine's shared turn flow, for card patterns (supplied by the machine, so patterns never import it). */
  flow: Flow;
}

/** Shared card-game flow the machine runs; card pattern modules drive their turns through it. */
export interface Flow {
  /** Give the turn to `seat` (or start it now if it already holds it). */
  turnTo(seat: SeatId): void;
  /** Pass the turn on from `seat` (direction, skips, pending prompt). */
  advance(seat: SeatId): void;
  startTurn(): void;
  /** Run the def's `when` rules for a trigger (zone-scoped triggers only for rules on that zone). */
  fire(trigger: Trigger, ctx: Omit<Ctx, 'def' | 'state' | 'rs'>, zone?: string): void;
  /** If an effect ended the round, run the round end; true when play stops here. */
  settleRound(): boolean;
  endRound(): void;
  /** The first lead of a round (after trump is settled). */
  firstLead(): void;
  /** `seat` draws the stacked penalty. */
  takeStack(seat: SeatId): void;
  /** Add a round's results to the score sheet (multi-round games). */
  recordRound(results: NonNullable<RulesState['history']>[number]['results'], extra?: { cards?: number }): void;
  /** The failing legal rules for `seat` playing `played` into `to`. */
  legalFailures(seat: SeatId, to: ZoneRef, played: Card[]): { id: string; msg: string; mode: 'block' | 'warn' }[];
}

/** The trick's led card (null before the lead). */
export const ledCard = (rs: RulesState) => (rs.trick[0] ? face(rs.trick[0].card) : null);
/** How many players still in, other than `seat` (who must pass on a claim before it stands). */
export const othersThan = (state: GameState, rs: RulesState, seat: SeatId) => activeOrder(state, rs).filter((s) => s !== seat).length;

export const isGm = (state: GameState, seat: SeatId) => state.seats.find((s) => s.id === seat)?.role === 'gm';
/** The cards in a zone (none if it doesn't exist). */
export const slots = (state: GameState, ref: ZoneRef) => state.zones[zoneKey(ref)]?.cards ?? [];

/** Engine-order successor (what the engine's `skip`/`endTurn` gives). */
export function engineNext(state: GameState): SeatId | null {
  const order = turnOrder(state);
  const i = state.turn ? order.indexOf(state.turn) : -1;
  return order[(i + 1) % order.length] ?? null;
}

/** Track an intent in the working state (approximate: shuffles keep order, deals take from the top). */
function simulate(s: GameState, i: GameIntent): GameState {
  const zones = { ...s.zones };
  const mv = (from: string, to: string, pos: number[], faceUp?: boolean) => {
    const src = zones[from]?.cards ?? [];
    const moved = pos.map((p) => src[p]!).map((c) => (faceUp === undefined ? c : { ...c, faceUp }));
    zones[from] = { cards: src.filter((_, p) => !pos.includes(p)) };
    zones[to] = { cards: [...(zones[to]?.cards ?? []), ...moved] };
  };
  switch (i.type) {
    case 'move': {
      const src = zones[zoneKey(i.from)]?.cards ?? [];
      const p = i.cards;
      const pos = 'top' in p ? Array.from({ length: Math.min(p.top, src.length) }, (_, k) => src.length - 1 - k) : 'at' in p ? p.at : p.ids.map((id) => src.findIndex((c) => c.id === id));
      mv(zoneKey(i.from), zoneKey(i.to), pos, i.faceUp);
      return { ...s, zones };
    }
    case 'deal': {
      const seats = turnOrder(s);
      for (let k = 0; k < i.count && zones[zoneKey(i.from)]!.cards.length; k++)
        for (const seat of seats) {
          const n = zones[zoneKey(i.from)]!.cards.length;
          if (n) mv(zoneKey(i.from), zoneKey({ zone: i.to, seat }), [n - 1]);
        }
      return { ...s, zones };
    }
    case 'counter': {
      const key = counterKey(i.counter);
      return { ...s, counters: { ...s.counters, [key]: (s.counters[key] ?? 0) + i.delta } };
    }
    case 'skip':
      return { ...s, turn: engineNext(s) };
    case 'setTurn':
      return { ...s, turn: i.seat };
    case 'end':
      return { ...s, phase: 'ended' };
    default:
      return s;
  }
}

export function emit(run: Run, intent: GameIntent, actor: SeatId | null = null) {
  run.intents.push({ actor, intent });
  run.state = simulate(run.state, intent);
}

/** Move `count` top cards (or all) between zone instances; no-op when the source is empty. */
export function moveCards(run: Run, from: ZoneRef, to: ZoneRef, count: number | 'all', faceUp?: boolean) {
  const n = run.state.zones[zoneKey(from)]?.cards.length ?? 0;
  const k = count === 'all' ? n : Math.min(count, n);
  if (!k) return;
  emit(run, { type: 'move', from, to, cards: count === 'all' ? { at: Array.from({ length: n }, (_, i) => i) } : { top: k }, ...(faceUp === undefined ? {} : { faceUp }) });
}

export function drawZone(def: GameDef): string {
  const t = typeof def.turn === 'object' ? def.turn : undefined;
  if (t?.pattern === 'play-or-draw' && t.drawFrom) return t.drawFrom;
  if (t?.pattern === 'draw-discard' && t.drawFrom) return t.drawFrom[0]!;
  return def.zones.find((z) => z.id === 'draw')?.id ?? def.zones.find((z) => z.owner === 'table')!.id;
}

/**
 * Draw `n` to `seat`'s hand. play-or-draw: a short draw pile first takes back the play pile under its top card and shuffles.
 * Other patterns just draw fewer cards.
 */
export function drawCards(run: Run, seat: SeatId, n: number) {
  const pile = drawZone(run.def);
  const t = typeof run.def.turn === 'object' ? run.def.turn : { pattern: run.def.turn };
  const played = t.pattern === 'play-or-draw' ? (('playTo' in t && t.playTo) || 'discard') : null;
  const k = played ? (run.state.zones[played]?.cards.length ?? 0) - 1 : 0;
  if (played && k > 0 && (run.state.zones[pile]?.cards.length ?? 0) < n) {
    emit(run, { type: 'move', from: { zone: played }, to: { zone: pile }, cards: { at: Array.from({ length: k }, (_, i) => i) }, faceUp: false });
    emit(run, { type: 'shuffle', zone: { zone: pile } });
  }
  moveCards(run, { zone: pile }, { zone: handZone(run.def), seat }, n);
}

/**
 * Move each hand's cards to the next hand in `seats` (the last to the first). Moved cards land on top, so a hand's own
 * cards are always its first n: no temp pile, and no ids (the GM can't see hands to pick by id).
 */
function rotateHands(run: Run, seats: SeatId[]) {
  const hz = handZone(run.def);
  const ref = (seat: SeatId) => ({ zone: hz, seat });
  const held = seats.map((s) => run.state.zones[zoneKey(ref(s))]?.cards.length ?? 0);
  seats.forEach((s, i) => {
    if (held[i]) emit(run, { type: 'move', from: ref(s), to: ref(seats[(i + 1) % seats.length]!), cards: { at: Array.from({ length: held[i]! }, (_, k) => k) }, faceUp: false });
  });
}

/** Seven-Zero 7: hands `a` and `b` change places. */
export const swapHands = (run: Run, a: SeatId, b: SeatId) => rotateHands(run, [a, b]);

/** Seven-Zero 0: every active hand moves one seat on in the direction of play. */
const passHands = (run: Run) => {
  const first = activeOrder(run.state, run.rs)[0]!;
  const seats = [first];
  for (let s = stepSeat(run.state, run.rs, first, 1); s !== first; s = stepSeat(run.state, run.rs, s, 1)) seats.push(s);
  rotateHands(run, seats);
};

export function effect(run: Run, c: Ctx, e: Effect) {
  const { rs } = run;
  if ('skip' in e) rs.skip += e.skip;
  else if ('reverse' in e) {
    if (turnOrder(run.state).length <= 2) rs.skip += 1;
    else rs.dir = rs.dir === 1 ? -1 : 1;
  } else if ('draw' in e) for (const seat of players(c, e.who ?? 'self')) drawCards(run, seat, e.draw);
  else if ('drawStack' in e) {
    const card = c.played[0] ?? fail('no card played');
    if (e.challenge) {
      // Legal only without a card of the colour in play (the named colour, else the card it went on).
      const colour = rs.chosenSuit ?? c.targetBefore?.at(-1)?.suit ?? null;
      const self = c.self ?? fail('no player');
      const lied = !!colour && cardsAt(run.state, { zone: handZone(run.def), seat: self }).some((x) => x.suit === colour);
      rs.drawStack = { count: e.drawStack, rank: null, bluff: { seat: self, lied } };
    } else rs.drawStack = { count: (rs.drawStack?.count ?? 0) + e.drawStack, rank: card.rank };
  } else if ('swapHands' in e) rs.prompt = { kind: 'swapHands', seat: c.self ?? fail('no player to choose') };
  else if ('passHands' in e) passHands(run);
  else if ('drawUntilPlayable' in e) run.drawUntil = c.self ?? fail('no player to draw');
  else if ('chooseSuit' in e) rs.prompt = { kind: 'chooseSuit', seat: c.self ?? fail('no player to choose') };
  else if ('move' in e) {
    const from = resolveZones(c, e.move.from)[0] ?? fail('no source zone');
    const to = resolveZones(c, e.move.to)[0] ?? fail('no destination zone');
    moveCards(run, from, to, e.move.count, e.move.faceUp);
  } else if ('points' in e) {
    const id = e.points.counter ?? 'points';
    const delta = Math.round(amount(c, e.points.add));
    const refs = new Map(players(c, e.points.who).map((s) => { const r = counterRef(run.def, run.state, id, s); return [counterKey(r), r]; }));
    if (delta) for (const r of refs.values()) emit(run, { type: 'counter', counter: r, delta });
  } else if ('endRound' in e) run.roundOver = true;
  else if ('win' in e) {
    if (playsToLast(run.def)) {
      for (const s of players(c, e.win)) if (!rs.winners.includes(s)) rs.winners.push(s);
      if (activeOrder(run.state, rs).length <= 1) run.roundOver = true;
    } else {
      rs.winners = players(c, e.win);
      run.roundOver = true;
    }
  } else if ('endGame' in e) {
    rs.gameWinners = players(c, e.endGame);
    run.roundOver = true;
  } else if ('endTrick' in e) run.trickEnded = trickWinner(run.def, rs) ?? fail('no trick in play');
}

/** Top up `pile` from `used` (shuffled) when it holds fewer than `need` cards. */
export function refill(run: Run, pile: string, used: string, need: number) {
  if (slots(run.state, { zone: pile }).length >= need) return;
  moveCards(run, { zone: used }, { zone: pile }, 'all', false);
  emit(run, { type: 'shuffle', zone: { zone: pile } });
}
