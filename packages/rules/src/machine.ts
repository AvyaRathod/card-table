import {
  type Card,
  type Event,
  type GameDef,
  type GameIntent,
  type GameState,
  type Rank,
  type Rule,
  type RulesIntent,
  type RulesView,
  type SeatId,
  type Suit,
  type Trigger,
  type ZoneRef,
  zoneKey,
} from '@cardtable/schema';
import { face, list } from './cards';
import {
  type Ctx,
  type RuleIntent,
  type RulesState,
  type Run,
  activeOrder,
  cardsAt,
  cond,
  swapHands,
  counterValue,
  drawCards,
  drawZone,
  effect,
  emit,
  handZone,
  isGm,
  ledCard,
  moveCards,
  selMatches,
  stepSeat,
  turnOrder,
} from './eval';
import { CARD_CLOCKS, cardFor, contractOf, isParty, partyFor, partyOf } from './patterns';
import type { CardDef, CardName, CardPattern, PlayerMove } from './patterns/contract';

// ---- patterns (I1) ----

export type Pattern =
  | { pattern: 'free' }
  | { pattern: 'draw-discard'; drawFrom: string[]; discardTo: string[] }
  | { pattern: 'scat'; lives: number }
  | { pattern: 'play-or-draw'; playTo: string; drawFrom: string; liar: boolean }
  | { pattern: 'play-and-claim'; playTo: string; maxCards: number; sameClaim: boolean; clearTo: string }
  | { pattern: 'trick'; trickZone: string; wonZone: string; firstLead: 'afterDealer' | { holds: string }; auction?: AuctionDef; bids?: BidsDef; hearts?: HeartsDef; whist?: true }
  | { pattern: 'judge'; target: number; vote: boolean; rando: boolean }
  | { pattern: 'spin' }
  | { pattern: 'nhie' }
  | { pattern: 'mlt'; rounds: number }
  | { pattern: 'guess'; rounds: number; seconds: number; teams: boolean; bowl: number }
  | { pattern: 'hotseat'; rounds: number }
  | { pattern: 'twotruths'; seconds: number }
  | { pattern: 'trivia'; rounds: number; seconds: number }
  | { pattern: 'draw'; rounds: number; seconds: number }
  | { pattern: 'klondike'; draw: 1 | 3 }
  | { pattern: 'speed' }
  | { pattern: 'elevens' }
  | { pattern: 'golf' }
  | { pattern: 'ten' }
  | { pattern: 'boom' }
  | { pattern: 'four'; wins: number }
  | { pattern: 'goose' }
  | { pattern: 'bagh'; games: number }
  | { pattern: 'reversi'; old: boolean }
  | { pattern: 'mansion' }
  | { pattern: 'latrunculi'; simple: boolean }
  | { pattern: 'krieg' }
  | { pattern: 'battle'; salvo: boolean }
  | { pattern: 'who'; wins: number }
  | { pattern: 'same'; cards: number }
  | { pattern: 'land' }
  | { pattern: 'npat'; rounds: number; seconds: number; pick: number; letters: string }
  | { pattern: 'housie'; bingo: boolean }
  | { pattern: 'mafia'; mafia: number; police: number; doctor: number }
  | { pattern: 'imposter'; imposters: number; white: number; rounds: number; seconds: number; hints: boolean }
  | { pattern: 'lobbyist'; rounds: number; seconds: number }
  | { pattern: 'cabo'; cards: 4 | 6; easy: boolean; target: number };

export type AuctionDef = { opening: number; step: number; partners?: number };
export type BidsDef = { scoring?: 'taash' | 'tenPlusBid'; blindLast?: boolean; spades?: { target: number } };
export type HeartsDef = { target: number };

/** The def's turn pattern with defaults filled in. No `turn` = free; bet-round (not built: see UNBUILT) plays as free. */
export function patternOf(def: Pick<GameDef, 'turn'>): Pattern {
  const t = typeof def.turn === 'string' ? { pattern: def.turn } : (def.turn ?? { pattern: 'free' as const });
  switch (t.pattern) {
    case 'draw-discard':
      return { pattern: t.pattern, drawFrom: ('drawFrom' in t && t.drawFrom) || ['draw', 'discard'], discardTo: ('discardTo' in t && t.discardTo) || ['discard'] };
    case 'scat':
      return { pattern: 'scat', lives: 'lives' in t ? t.lives : 3 };
    case 'play-or-draw':
      return { pattern: t.pattern, playTo: ('playTo' in t && t.playTo) || 'discard', drawFrom: ('drawFrom' in t && t.drawFrom) || 'draw', liar: 'liar' in t && !!t.liar };
    case 'play-and-claim':
      return {
        pattern: t.pattern,
        playTo: ('playTo' in t && t.playTo) || 'centre',
        maxCards: ('maxCards' in t && t.maxCards) || 4,
        sameClaim: !('sameClaim' in t) || t.sameClaim !== false,
        clearTo: ('clearTo' in t && t.clearTo) || 'out',
      };
    case 'trick':
      return {
        pattern: t.pattern,
        trickZone: ('trickZone' in t && t.trickZone) || 'trick',
        wonZone: ('wonZone' in t && t.wonZone) || 'won',
        firstLead: ('firstLead' in t && t.firstLead) || 'afterDealer',
        ...('auction' in t && t.auction ? { auction: t.auction } : {}),
        ...('bids' in t && t.bids ? { bids: t.bids } : {}),
        ...('hearts' in t && t.hearts ? { hearts: t.hearts } : {}),
        ...('whist' in t && t.whist ? { whist: t.whist } : {}),
      };
    case 'judge':
      return { pattern: t.pattern, target: ('target' in t && t.target) || 7, vote: 'vote' in t && !!t.vote, rando: 'rando' in t && !!t.rando };
    case 'spin':
      return { pattern: 'spin' };
    case 'nhie':
      return { pattern: 'nhie' };
    case 'housie':
      return { pattern: 'housie', bingo: 'bingo' in t && !!t.bingo };
    case 'mlt':
      return { pattern: 'mlt', rounds: 'rounds' in t ? t.rounds : 10 };
    case 'klondike':
      return { pattern: 'klondike', draw: 'draw' in t && t.draw === 3 ? 3 : 1 };
    case 'speed':
      return { pattern: 'speed' };
    case 'elevens':
      return { pattern: 'elevens' };
    case 'golf':
      return { pattern: 'golf' };
    case 'ten':
      return { pattern: 'ten' };
    case 'boom':
      return { pattern: 'boom' };
    case 'mansion':
      return { pattern: 'mansion' };
    case 'four':
      return { pattern: 'four', wins: 'wins' in t ? t.wins : 2 };
    case 'goose':
      return { pattern: 'goose' };
    case 'bagh':
      return { pattern: 'bagh', games: 'games' in t ? t.games : 2 };
    case 'reversi':
      return { pattern: 'reversi', old: 'old' in t && t.old };
    case 'latrunculi':
      return { pattern: 'latrunculi', simple: 'simple' in t && t.simple };
    case 'krieg':
      return { pattern: 'krieg' };
    case 'battle':
      return { pattern: 'battle', salvo: 'salvo' in t && t.salvo };
    case 'who':
      return { pattern: 'who', wins: 'wins' in t ? t.wins : 1 };
    case 'same':
      return { pattern: 'same', cards: 'cards' in t ? t.cards : 20 };
    case 'land':
      return { pattern: 'land' };
    case 'draw':
      return 'rounds' in t && 'seconds' in t ? { pattern: 'draw', rounds: t.rounds, seconds: t.seconds } : { pattern: 'draw', rounds: 2, seconds: 80 };
    case 'trivia':
      return 'rounds' in t && 'seconds' in t ? { pattern: 'trivia', rounds: t.rounds, seconds: t.seconds } : { pattern: 'trivia', rounds: 10, seconds: 20 };
    case 'twotruths':
      return { pattern: 'twotruths', seconds: 'seconds' in t ? t.seconds : 180 };
    case 'hotseat':
      return { pattern: 'hotseat', rounds: 'rounds' in t ? t.rounds : 2 };
    case 'npat':
      return 'letters' in t ? { pattern: 'npat', rounds: t.rounds, seconds: t.seconds, pick: t.pick, letters: t.letters } : { pattern: 'npat', rounds: 5, seconds: 90, pick: 4, letters: 'ABCDEFGHIJKLMNOPRSTUW' };
    case 'guess':
      return 'seconds' in t ? { pattern: 'guess', rounds: t.rounds, seconds: t.seconds, teams: !!t.teams, bowl: t.bowl ?? 0 } : { pattern: 'guess', rounds: 2, seconds: 60, teams: false, bowl: 0 };
    case 'mafia':
      return 'mafia' in t ? { pattern: 'mafia', mafia: t.mafia, police: t.police, doctor: t.doctor } : { pattern: 'mafia', mafia: 1, police: 1, doctor: 1 };
    case 'imposter':
      return 'white' in t ? { pattern: 'imposter', imposters: t.imposters, white: t.white, rounds: t.rounds, seconds: t.seconds, hints: t.hints ?? true } : { pattern: 'imposter', imposters: 1, white: 0, rounds: 5, seconds: 180, hints: true };
    case 'lobbyist':
      return 'seconds' in t && 'rounds' in t ? { pattern: 'lobbyist', rounds: t.rounds, seconds: t.seconds } : { pattern: 'lobbyist', rounds: 5, seconds: 120 };
    case 'cabo':
      return { pattern: 'cabo', cards: 'cards' in t && t.cards === 6 ? 6 : 4, easy: 'easy' in t && !!t.easy, target: ('target' in t && t.target) || 100 };
    case 'free':
    case 'bet-round':
      return { pattern: 'free' };
  }
}

/** Zones a `legal` or `played` rule without `zone` applies to; null = any zone. */
function defaultZones(p: Pattern): readonly string[] | null {
  return isParty(p) ? null : cardFor(p.pattern).playZones(p);
}

/** The card pattern a def plays by, with its options; null for a party pattern. */
function cardOf(def: Pick<GameDef, 'turn'>): { m: CardPattern<CardName>; p: CardDef<CardName> } | null {
  const p = patternOf(def);
  return isParty(p) ? null : { m: cardFor(p.pattern), p };
}

const ruleZoneMatches = (r: Rule, p: Pattern, zone: string) => {
  const sel = 'zone' in r && r.zone !== undefined ? list(r.zone) : defaultZones(p);
  return !sel || sel.some((s) => selMatches(s, zone));
};

/** What a seat may do now under the pattern. `any` = no pattern limits (free play): whatever zone perms allow. Moves not touching the pattern's zones are always allowed. */
export type Allowed =
  | { type: 'any' }
  | { type: 'move'; from: ZoneRef[]; to: ZoneRef[]; max: number }
  | { type: 'chooseSuit' }
  | { type: 'swapHands' }
  | { type: 'chooseTrump' }
  | { type: 'claim'; max: number; rank: Rank | null }
  | { type: 'challenge' }
  | { type: 'pass' }
  | { type: 'bid' }
  | { type: 'callPartners' }
  | { type: 'nextRound' }
  | { type: 'continueGame' }
  | { type: 'endGame' }
  | { type: 'submit' }
  | { type: 'passCards' }
  | { type: 'pick' }
  | { type: 'spin' | 'choose' | 'redraw' | 'ask' | 'done' | 'answer' | 'target' | 'call' | 'mark' | 'check' | 'write' | 'flag' | 'stock' | 'place' | 'autoStep' | 'speed' | 'elevens' | 'golf' | 'cover' | 'lay' | 'boom' | 'scat' | 'drop' | 'bagh' | 'disc' | 'latrunculi' | 'fleet' | 'fire' | 'orders' | 'who' | 'same' | 'land' | 'cabo' };

export function allowedIntents(def: GameDef, state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const p = patternOf(def);
  if (rs.phase === 'over' || state.phase !== 'playing') return [];
  if (rs.phase === 'summary') {
    if (!isGm(state, seat)) return [];
    return rs.rounds && rs.round >= rs.rounds ? [{ type: 'continueGame' }, { type: 'endGame' }] : [{ type: 'nextRound' }, { type: 'endGame' }];
  }
  if (rs.prompt) return rs.prompt.seat === seat ? [{ type: rs.prompt.kind }] : [];
  if (isParty(p)) return partyFor(p.pattern).allowed(state, rs, seat);
  const card = cardFor(p.pattern);
  if (card.unrestricted) return card.allowed(def, state, rs, seat, p);
  if (rs.phase === 'dealing' || rs.turnTarget) return [];
  if (rs.phase === 'bid') return contractOf(rs)?.allowed(state, rs, seat) ?? [];
  return card.allowed(def, state, rs, seat, p);
}
const pickCount = (i: Extract<GameIntent, { type: 'move' }>) => ('ids' in i.cards ? i.cards.ids.length : 'top' in i.cards ? i.cards.top : i.cards.at.length);

/** Why the pattern forbids this intent now, or null. */
function patternViolation(def: GameDef, state: GameState, rs: RulesState, seat: SeatId, intent: GameIntent): string | null {
  const p = patternOf(def);
  if ((!isParty(p) && cardFor(p.pattern).unrestricted) || rs.phase === 'over') return null;
  if (intent.type === 'endTurn') return 'turns pass automatically in this game';
  if (intent.type !== 'move') return null;
  const zones = isParty(p) ? partyFor(p.pattern).zones : cardFor(p.pattern).zones(p);
  if (!zones.includes(intent.from.zone) && !zones.includes(intent.to.zone)) return null;
  if (rs.phase === 'summary') return 'the round is over: the next deal is coming';
  if (rs.prompt)
    return `waiting for ${rs.prompt.seat} to ${rs.prompt.kind === 'callPartners' ? 'call partner cards' : rs.prompt.kind === 'swapHands' ? 'pick a hand to swap with' : `choose ${rs.prompt.kind === 'chooseSuit' ? 'a suit' : 'trump'}`}`;
  if (rs.phase === 'bid') return rs.hearts ? 'pass your 3 cards first' : 'bidding comes first';
  const ok = allowedIntents(def, state, rs, seat).some(
    (a) => a.type === 'move' && a.from.some((r) => zoneKey(r) === zoneKey(intent.from)) && a.to.some((r) => zoneKey(r) === zoneKey(intent.to)) && pickCount(intent) <= a.max,
  );
  if (ok) return null;
  if (isParty(p)) return partyFor(p.pattern).moveHint;
  return cardFor(p.pattern).refusal?.(state, rs, seat, p) ?? (state.turn !== seat ? 'not your turn' : 'not a move this pattern allows now');
}
// ---- enforcement (I2) ----

export interface Verdict {
  verdict: 'ok' | 'warn' | 'block';
  /** Rule ids ("rule 3" when a rule has no id; "turn" = the turn pattern). */
  ruleIds: string[];
  messages: string[];
}

const ruleId = (r: Rule, i: number) => r.id ?? `rule ${i + 1}`;

function pickedCards(state: GameState, i: Extract<GameIntent, { type: 'move' }>): Card[] {
  const src = state.zones[zoneKey(i.from)]?.cards ?? [];
  const p = i.cards;
  const slots = 'ids' in p ? p.ids.map((id) => src.find((c) => c.id === id)) : 'top' in p ? src.slice(-p.top).reverse() : p.at.map((k) => src[k]);
  return slots.filter((c) => !!c).map((c) => face(c.id));
}

/** Every non-note legal rule that applies to a move into `to`: the failing ones. Errors count as failures in warn mode. */
function legalFailures(def: GameDef, state: GameState, rs: RulesState, seat: SeatId, to: ZoneRef, played: Card[]) {
  const p = patternOf(def);
  const out: { id: string; msg: string; mode: 'block' | 'warn' }[] = [];
  const stack = rs.drawStack;
  if (stack && to.zone === defaultZones(p)?.[0] && played.some((c) => c.rank !== stack.rank))
    out.push({ id: 'stack', msg: `play a ${stack.rank} or draw ${stack.count}`, mode: 'block' });
  const base: Ctx = { def, state, rs, self: seat, target: to, played, targetBefore: cardsAt(state, to), led: ledCard(rs), leaving: new Set(played.map((c) => c.id)) };
  (def.rules ?? []).forEach((r, i) => {
    if (!('legal' in r) || r.mode === 'note' || !ruleZoneMatches(r, p, to.zone)) return;
    try {
      if (cond(base, r.legal)) return;
      // Trick pattern fails open: if no card in hand passes, any card does.
      if (!isParty(p) && cardFor(p.pattern).failOpen) {
        const hand = cardsAt(state, { zone: handZone(def), seat });
        if (!hand.some((c) => cond({ ...base, played: [c], leaving: new Set([c.id]) }, r.legal))) return;
      }
      out.push({ id: ruleId(r, i), msg: `${ruleId(r, i)}: not a legal play`, mode: r.mode === 'block' ? 'block' : 'warn' });
    } catch (e) {
      out.push({ id: ruleId(r, i), msg: `${ruleId(r, i)} could not be checked: ${(e as Error).message}`, mode: 'warn' });
    }
  });
  return out;
}

/**
 * Check a player's intent before the engine applies it. Block = refuse; Warn = allow, log the flag (GM may undo); ok.
 * Rules don't block the GM moving other cards (a wrong rule must not freeze the game); the GM's own hand plays by the
 * rules. Evaluator errors degrade to Warn.
 * Pattern violations block when `turns.enforce`, else warn.
 */
export function checkIntent(def: GameDef, state: GameState, rs: RulesState, seat: SeatId, intent: GameIntent): Verdict {
  const v: Verdict = { verdict: 'ok', ruleIds: [], messages: [] };
  const add = (mode: 'warn' | 'block', id: string, msg: string) => {
    if (mode === 'block' || v.verdict === 'ok') v.verdict = mode;
    v.ruleIds.push(id);
    v.messages.push(msg);
  };
  try {
    const why = patternViolation(def, state, rs, seat, intent);
    if (why) add(def.turns.enforce ? 'block' : 'warn', 'turn', why);
    if (intent.type === 'move' && def.rules?.length) for (const f of legalFailures(def, state, rs, seat, intent.to, pickedCards(state, intent))) add(f.mode, f.id, f.msg);
  } catch (e) {
    add('warn', 'error', `rules could not check this move: ${(e as Error).message}`);
  }
  // The GM may override rules on other cards, but playing from their own hand they follow the rules like everyone.
  const ownHand = intent.type === 'move' && intent.from.zone === handZone(def) && intent.from.seat === seat;
  const p = patternOf(def);
  const strict = isParty(p) && !!partyFor(p.pattern).strict;
  if (v.verdict === 'block' && !ownHand && !strict && state.seats.find((s) => s.id === seat)?.role === 'gm') v.verdict = 'warn';
  return v;
}

/** True if `seat` has a card that passes every block/warn legal rule for the pattern's play zone. */
export function hasLegalPlay(def: GameDef, state: GameState, rs: RulesState, seat: SeatId): boolean {
  const p = patternOf(def);
  const zone = defaultZones(p)?.[0];
  if (!zone) return true;
  return cardsAt(state, { zone: handZone(def), seat }).some((c) => !legalFailures(def, state, rs, seat, { zone }, [c]).length);
}

/** Notes everyone sees: note rules, rules in Note mode, and `def.notes`. */
export function notesOf(def: GameDef): string[] {
  return [...(def.rules ?? []).flatMap((r) => ('note' in r ? [r.note] : [])), ...(def.notes ?? [])];
}

// ---- the machine ----

export interface RulesOut {
  rs: RulesState;
  /** Apply in order, after any intents already queued. */
  intents: RuleIntent[];
  /** Flags for the game log (rule errors, stuck turns, results). */
  log: string[];
}

function newRun(def: GameDef, state: GameState, rs: RulesState, now = 0): Run {
  const run: Run = {
    def,
    state,
    rs: JSON.parse(JSON.stringify(rs)) as RulesState,
    intents: [],
    log: [],
    now,
    roundOver: false,
    trickEnded: null,
    giveTurn: (seat) => turnTo(run, seat),
    flow: {
      turnTo: (seat) => turnTo(run, seat),
      advance: (seat) => advance(run, seat),
      startTurn: () => startTurn(run),
      fire: (trigger, ctx, zone) => fire(run, trigger, ctx, zone),
      settleRound: () => settleRound(run),
      endRound: () => endRound(run),
      firstLead: () => firstLead(run),
      takeStack: (seat) => takeStack(run, seat),
      recordRound: (results, extra) => recordRound(run, results, extra),
      legalFailures: (seat, to, played) => legalFailures(run.def, run.state, run.rs, seat, to, played),
    },
  };
  return run;
}
const out = (run: Run): RulesOut => ({ rs: run.rs, intents: run.intents, log: run.log });

/** Run every `when` rule for `trigger` (block and warn modes; note rules only display). */
function fire(run: Run, trigger: Trigger, ctx: Omit<Ctx, 'def' | 'state' | 'rs'>, zone?: string) {
  const p = patternOf(run.def);
  (run.def.rules ?? []).forEach((r, i) => {
    if (!('when' in r) || r.when !== trigger || r.mode === 'note') return;
    if (zone !== undefined && (trigger === 'played' || trigger === 'zoneEmpty') && !ruleZoneMatches(r, p, zone)) return;
    if (trigger === 'zoneEmpty' && !('zone' in r && r.zone)) return;
    for (const self of r.each ? turnOrder(run.state) : [ctx.self]) {
      const c = (): Ctx => ({ ...ctx, def: run.def, state: run.state, rs: run.rs, self });
      try {
        if (r.if && !cond(c(), r.if)) continue;
        for (const e of list(r.then)) effect(run, c(), e);
      } catch (e) {
        run.log.push(`${ruleId(r, i)} skipped: ${(e as Error).message}`);
      }
    }
  });
}

/** Give the turn to `seat` (setTurn; the turn starts when its `turn` event comes back), or start it now if it already holds it. */
function turnTo(run: Run, seat: SeatId) {
  if (run.state.turn === seat) return startTurn(run);
  if (!turnOrder(run.state).includes(seat)) return;
  // A finished player never leads: the next active player does.
  if (!activeOrder(run.state, run.rs).includes(seat)) return turnTo(run, stepSeat(run.state, run.rs, seat, 1));
  run.rs.turnTarget = seat;
  emit(run, { type: 'setTurn', seat });
}

function trumpForRound(def: GameDef, round: number): Suit | null {
  const t = def.cardOrder?.trump;
  if (!t || t === 'none' || t === 'firstOffSuit' || (typeof t === 'object' && 'choose' in t)) return null;
  if (typeof t === 'string') return t;
  const s = t.rotate[(round - 1) % t.rotate.length]!;
  return s === 'none' ? null : s;
}

function trumpChooser(run: Run): SeatId | null {
  const t = run.def.cardOrder?.trump;
  const ref = (typeof t === 'object' && 'choose' in t ? t.choose : undefined) ?? run.def.setup.find((s) => s.chooseTrump)?.chooseTrump;
  if (!ref) return null;
  const { rs, state } = run;
  if (ref === 'dealer') return rs.dealer;
  if (ref === 'afterDealer') return stepSeat(state, { ...rs, dir: 1 }, rs.dealer!, 1);
  return turnOrder(state).reduce((a, b) => (counterValue(run.def, state, ref.most, b) > counterValue(run.def, state, ref.most, a) ? b : a));
}

function beginRound(run: Run) {
  Object.assign(run.rs, { trick: [], claim: null, pendingClaim: null, passes: [], turnPasses: 0, chosenSuit: null, drawStack: null, prompt: null, winners: [], skip: 0, autoPasses: 0, phase: 'idle' });
  run.rs.trump = trumpForRound(run.def, run.rs.round);
  const p = patternOf(run.def);
  if (isParty(p)) return partyFor(p.pattern).start(run, p);
  if (cardFor(p.pattern).start?.(run, p)) return;
  const chooser = trumpChooser(run);
  if (chooser) {
    run.rs.phase = 'chooseTrump';
    run.rs.prompt = { kind: 'chooseTrump', seat: chooser };
    return;
  }
  firstLead(run);
}

function firstLead(run: Run) {
  const c = cardOf(run.def);
  turnTo(run, c?.m.firstLead?.(run, c.p) ?? stepSeat(run.state, { ...run.rs, dir: 1 }, run.rs.dealer!, 1));
}
function startTurn(run: Run) {
  const { rs, state, def } = run;
  const seat = state.turn;
  if (!seat || rs.phase === 'over' || rs.phase === 'chooseTrump' || rs.phase === 'bid') return;
  const c = cardOf(def);
  rs.phase = c?.m.turnPhase ?? 'play';
  fire(run, 'turnStart', { self: seat, played: [] });
  if (settleRound(run)) return;
  if (!activeOrder(state, rs).includes(seat)) return advance(run, seat); // just finished (a true claim, wrongly called)
  if (rs.drawStack?.bluff) return; // challenge or take the Wild Draw Four first
  const stuck = c?.m.stuck?.(c.p);
  if (stuck && !hasLegalPlay(def, run.state, rs, seat)) {
    if (++rs.autoPasses > turnOrder(state).length) return void run.log.push('nobody can play: waiting for the GM');
    if (rs.drawStack) return takeStack(run, seat), advance(run, seat);
    const n = run.intents.length;
    fire(run, 'noLegalPlay', { self: seat, played: [] });
    if (settleRound(run)) return;
    if (run.drawUntil && drawUntilPlayable(run, seat)) return; // the turn stays: play what you drew
    if (stuck.drawEndsTurn && run.intents.length > n) advance(run, seat);
  }
}

/** `seat` draws the stacked penalty (losing the turn is the caller's advance). */
function takeStack(run: Run, seat: SeatId) {
  drawCards(run, seat, run.rs.drawStack!.count);
  run.log.push(`${seat} draws ${run.rs.drawStack!.count}`);
  run.rs.drawStack = null;
}

/** Draw one at a time until `seat` can play; true if they can. */
function drawUntilPlayable(run: Run, seat: SeatId): boolean {
  run.drawUntil = undefined;
  const pile = { zone: drawZone(run.def) };
  while (!hasLegalPlay(run.def, run.state, run.rs, seat)) {
    // shortcut: an empty pile is refilled by a shuffle we can't see ahead, so draw one blind card and pass the turn.
    if (!cardsAt(run.state, pile).length) return drawCards(run, seat, 1), false;
    moveCards(run, pile, { zone: handZone(run.def), seat }, 1);
  }
  return true;
}

/** Pass the turn on from `seat` (direction, skips, pending prompt). */
function advance(run: Run, seat: SeatId) {
  if (run.rs.prompt) return;
  const steps = 1 + run.rs.skip;
  run.rs.skip = 0;
  turnTo(run, stepSeat(run.state, run.rs, seat, steps));
}

/** If an effect ended the round, run the round end; returns true when play stops here. */
function settleRound(run: Run): boolean {
  if (!run.roundOver) return false;
  run.roundOver = false;
  endRound(run);
  return true;
}

const hasEndGame = (def: GameDef) => (def.rules ?? []).some((r) => 'when' in r && list(r.then).some((e) => 'endGame' in e));

function endRound(run: Run) {
  const { rs } = run;
  if (rs.phase === 'over' || rs.phase === 'dealing' || rs.phase === 'summary') return;
  contractOf(rs)?.score(run, patternOf(run.def));
  fire(run, 'roundEnd', { self: rs.lastActor, played: [] });
  run.roundOver = false;
  if (run.def.rounds && !rs.gameWinners) return roundSummary(run);
  if (rs.gameWinners || (!hasEndGame(run.def) && !(rs.rounds && rs.round < rs.rounds))) {
    rs.phase = 'over';
    const w = rs.gameWinners ?? rs.winners;
    run.log.push(w.length ? `winner: ${w.join(', ')}` : 'game over');
    emit(run, { type: 'end' });
    return;
  }
  newRound(run);
}

// ---- multi-round games (GameDef.rounds): round summary → next deal, and the GM's continue / end after the last ----

/** The round is on the score sheet (recordRound); the scores show until the next deal, or after the last round the GM decides. */
function roundSummary(run: Run) {
  run.rs.phase = 'summary';
  run.rs.prompt = null;
  run.log.push(`round ${run.rs.round} of ${run.rs.rounds} over`);
}

/** Next round: every counter but `score` starts fresh (this round's points), then collect, shuffle and deal. */
function nextRound(run: Run) {
  for (const c of run.def.counters) {
    if (c.id === 'score') continue;
    for (const [key, value] of Object.entries(run.state.counters)) {
      const at = key.indexOf('@');
      if ((at < 0 ? key : key.slice(0, at)) !== c.id || value === c.initial) continue;
      emit(run, { type: 'counter', counter: at < 0 ? { counter: c.id } : { counter: c.id, seat: key.slice(at + 1) }, delta: c.initial - value });
    }
  }
  newRound(run);
}

/** Game over: the highest running total wins (ties share it). */
function finishGame(run: Run) {
  const { rs } = run;
  rs.gameWinners = rs.winners = topTotals(run);
  rs.phase = 'over';
  run.log.push(`game over after ${rs.round} round${rs.round > 1 ? 's' : ''}: winner ${rs.winners.join(', ')}`);
  emit(run, { type: 'end' });
}

/** Collect every card into the deck zone, shuffle, re-run setup for the next round, then wait for the deal (sentinel setTurn). */
function newRound(run: Run) {
  const { def, rs } = run;
  rs.round += 1;
  rs.dealer = stepSeat(run.state, { ...rs, dir: 1 }, rs.dealer!, 1);
  rs.phase = 'dealing';
  rs.dir = 1;
  const deck = def.zones.find((z) => z.owner === 'table')!.id;
  for (const key of Object.keys(run.state.zones)) {
    if (key === deck) continue;
    const i = key.indexOf('@');
    moveCards(run, i < 0 ? { zone: key } : { zone: key.slice(0, i), seat: key.slice(i + 1) }, { zone: deck }, 'all', false);
  }
  for (const st of def.setup) {
    if ('shuffle' in st) emit(run, { type: 'shuffle', zone: { zone: st.shuffle } });
    else if ('deal' in st) {
      const count = st.deal.byRound ? st.deal.byRound[(rs.round - 1) % st.deal.byRound.length]! : st.deal.count;
      emit(run, { type: 'deal', from: { zone: st.deal.from }, to: st.deal.to, count, faceUp: st.deal.faceUp ?? false });
    } else moveCards(run, { zone: st.move.from }, { zone: st.move.to }, st.move.count, st.move.faceUp ?? false);
  }
  emit(run, { type: 'setTurn', seat: rs.dealer! });
}

/** Rules state before the first turn. Dealer = last seat in turn order, so "after dealer" is the engine's first turn. */
export function initRules(state: GameState): RulesState {
  const order = turnOrder(state);
  return {
    round: 1, dealer: order.at(-1) ?? null, dir: 1, phase: 'idle', skip: 0, trump: null, chosenSuit: null, prompt: null,
    trick: [], trickSize: 0, claim: null, pendingClaim: null, challenger: null, passes: [], turnPasses: 0,
    turnTarget: null, autoPasses: 0, winners: [], gameWinners: null, lastActor: null,
    ...(state.def.rounds ? { rounds: state.def.rounds, history: [] } : {}),
  };
}

/** Turn patterns the schema accepts that have no machine yet (rule-library fixtures use them); they play as free play, and say so. */
const UNBUILT: Partial<Record<string, string>> = { 'bet-round': 'betting turns are not built yet: the app does not enforce turns in this game' };

/** Call once after Engine.init's setup events are committed. */
export function startRules(def: GameDef, state: GameState): RulesOut {
  const run = newRun(def, state, initRules(state));
  const named = typeof def.turn === 'string' ? def.turn : def.turn?.pattern;
  const unbuilt = named && UNBUILT[named];
  if (unbuilt) run.log.push(unbuilt);
  beginRound(run);
  return out(run);
}

/**
 * Call for every committed event, in order (player and system), with the state after it.
 * Player moves fire `played`/`zoneEmpty` and drive the pattern; turn events start turns; system events (actor null) are bookkeeping.
 */
export function afterEvent(def: GameDef, state: GameState, rs0: RulesState, event: Event): RulesOut {
  const run = newRun(def, state, rs0);
  const { rs } = run;
  if (state.phase === 'ended') rs.phase = 'over';
  if (rs.phase === 'over') return out(run);
  const party = partyOf(rs);
  if (party) {
    party.event(run, event);
    return out(run);
  }
  if (event.kind === 'turn') {
    if (rs.phase === 'dealing') {
      // The sentinel skip after a re-deal: the new hands are real now.
      rs.phase = 'idle';
      beginRound(run);
    } else if (rs.turnTarget) {
      if (event.seat === rs.turnTarget) {
        rs.turnTarget = null;
        startTurn(run);
      }
    } else if (event.actor !== null) startTurn(run);
    return out(run);
  }
  contractOf(rs)?.event?.(run, event);
  if (event.kind === 'moved' && event.actor !== null && rs.phase !== 'dealing') onPlayerMove(run, event as Extract<Event, { kind: 'moved' }>);
  return out(run);
}

function onPlayerMove(run: Run, ev: Extract<Event, { kind: 'moved' }>) {
  const { def, rs } = run;
  const actor = ev.actor!;
  rs.lastActor = actor;
  const hand = handZone(def);
  const fromHand = ev.from.zone === hand && ev.from.seat === actor;
  const toHand = ev.to.zone === hand && ev.to.seat === actor;
  const isTurn = run.state.turn === actor;
  const played = ev.cards.map((c) => face(c.id));
  const after = cardsAt(run.state, ev.to);
  const ctx = { self: actor, owner: ev.to.seat ?? null, target: ev.to, played, targetBefore: after.slice(0, after.length - played.length) };
  const isPlay = fromHand && isTurn && rs.phase === 'play' && !rs.prompt;
  const m: PlayerMove = { ev, actor, fromHand, toHand, isTurn, isPlay, ctx };
  const c = cardOf(def);

  if (c?.m.beforeRules?.(run, m, c.p)) return;
  fire(run, 'played', { ...ctx, led: null }, ev.to.zone);
  c?.m.afterRules?.(run, m, c.p);
  if (!run.state.zones[zoneKey(ev.from)]?.cards.length) fire(run, 'zoneEmpty', { ...ctx, owner: ev.from.seat ?? null }, ev.from.zone);
  if (settleRound(run)) return;
  c?.m.afterMove?.(run, m, c.p);
}
/**
 * Multi-round games (any pattern): add a round's points to each seat's `score` counter (if the def has one) and to
 * `rs.history`. After round `rs.rounds` the highest total wins (ties share); endRound then ends the game. With
 * GameDef.rounds the GM decides instead (roundSummary → continueGame / endGame).
 */
function recordRound(run: Run, results: NonNullable<RulesState['history']>[number]['results'], extra: { cards?: number } = {}) {
  const { rs, def } = run;
  const hasScore = def.counters.some((c) => c.id === 'score' && c.owner === 'each');
  for (const r of results) if (hasScore && r.points) emit(run, { type: 'counter', counter: { counter: 'score', seat: r.seat }, delta: r.points });
  const history = (rs.history ??= []);
  history.push({ round: rs.round, trump: rs.trump, ...extra, results });
  if (def.rounds || (rs.rounds && rs.round < rs.rounds)) return;
  rs.gameWinners = rs.winners = topTotals(run);
}

/** Seats with the highest score-sheet total (ties share). */
function topTotals(run: Run): SeatId[] {
  const history = run.rs.history ?? [];
  const total = (s: SeatId) => history.reduce((n, h) => n + (h.results.find((r) => r.seat === s)?.points ?? 0), 0);
  const order = turnOrder(run.state);
  const best = Math.max(...order.map(total));
  return order.filter((s) => total(s) === best);
}

// ---- rules intents (the parts of a turn the engine has no intent for) ----

/** How long the round summary shows before the next deal (skipTurn), unless the GM deals sooner. */
export const NEXT_ROUND_SECONDS = 15;

/**
 * The room's one deadline in this rules state: `key` names it (re-arm when it changes, not on every event) and `seconds`
 * is its length (null = no deadline). Rules deadlines run whatever the turn timer says; `turn` falls back to it.
 * When it runs out, the room calls skipTurn.
 */
export function deadline(rs: RulesState | null, turnSeconds: number | null): { key: string; seconds: number | null } {
  const own = rs && partyOf(rs)?.deadline(rs, turnSeconds);
  if (own) return own;
  for (const clock of CARD_CLOCKS) {
    const d = rs && clock(rs);
    if (d) return d;
  }
  // After the last round the GM decides: no clock.
  if (rs?.phase === 'summary') return { key: 'summary', seconds: rs.rounds && rs.round < rs.rounds ? NEXT_ROUND_SECONDS : null };
  return { key: 'turn', seconds: turnSeconds };
}

export type { RulesIntent };

/** The public part of the rules state (a claim's card ids stay secret). */
export const viewOf = (rs: RulesState): RulesView => ({
  phase: rs.phase,
  round: rs.round,
  dealer: rs.dealer,
  dir: rs.dir,
  trump: rs.trump,
  chosenSuit: rs.chosenSuit,
  ...(rs.drawStack ? { drawStack: rs.drawStack.count } : {}),
  ...(rs.drawStack?.bluff ? { stackChallenge: true as const } : {}),
  ...(rs.called ? { called: rs.called } : {}),
  prompt: rs.prompt,
  claim: rs.claim && { seat: rs.claim.seat, rank: rs.claim.rank, count: rs.claim.cards.length },
  passes: rs.passes,
  winners: rs.winners,
  ...(rs.auction ? { auction: rs.auction } : {}),
  ...(rs.rounds ? { rounds: rs.rounds, history: rs.history ?? [] } : {}),
  ...(rs.bids ? { bids: rs.bids } : {}),
  ...(rs.hearts ? { hearts: { target: rs.hearts.target, pass: rs.hearts.pass, passed: rs.hearts.passed }, received: rs.hearts.received } : {}),
  ...(rs.whist ? { whist: rs.whist } : {}),
  ...partyOf(rs)?.view(rs),
});

export { actionOf } from '@cardtable/schema';

/**
 * The turn timer ran out: move on the way the pattern would. An open prompt or challenge window is dropped
 * (no suit/trump chosen, the claim stands). Call instead of the engine's `skip` in games with rules.
 */
export function skipTurn(def: GameDef, state: GameState, rs0: RulesState): RulesOut {
  const run = newRun(def, state, rs0);
  const { rs } = run;
  const party = partyOf(rs);
  if (party) {
    party.timeout(run);
    return out(run);
  }
  if (rs.phase === 'summary') {
    if (rs.rounds && rs.round < rs.rounds) nextRound(run);
    return out(run);
  }
  if (rs.phase === 'over' || rs.phase === 'dealing' || !state.turn) return out(run);
  if (contractOf(rs)?.timeout(run)) return out(run);
  const c = cardOf(def);
  if (c?.m.timeout?.(run, c.p)) return out(run);
  const trumpPending = rs.prompt?.kind === 'chooseTrump';
  const from = rs.phase === 'window' && rs.claim ? rs.claim.seat : state.turn;
  Object.assign(rs, { prompt: null, passes: [], turnTarget: null });
  run.log.push(rs.phase === 'window' ? 'nobody called bluff in time: the claim stands' : `time ran out for ${state.turn}`);
  if (trumpPending) {
    rs.phase = 'idle';
    firstLead(run);
  } else {
    if (rs.drawStack && rs.phase === 'play') takeStack(run, state.turn);
    advance(run, from);
  }
  return out(run);
}

export type RulesIntentResult = ({ ok: true } & RulesOut) | { ok: false; reason: string };

/** Apply a rules intent from `seat`, which arrived at `now` (ms). Returned intents are already approved: apply them without checkIntent. */
export function applyRulesIntent(def: GameDef, state: GameState, rs0: RulesState, seat: SeatId, ri: RulesIntent, now = 0): RulesIntentResult {
  const run = newRun(def, state, rs0, now);
  const { rs } = run;
  const allowed = allowedIntents(def, state, rs, seat).find((a) => a.type === ri.type);
  if (!allowed) return { ok: false, reason: rs.phase === 'summary' && !isGm(state, seat) ? 'only the host can do that' : `you can't ${ri.type} now` };
  const party = partyOf(rs);
  if (party) {
    const why = party.intent(run, seat, ri);
    return why ? { ok: false, reason: why } : { ok: true, ...out(run) };
  }
  // The trick contract's intents (bids, trump, partners), then the card pattern's (claims, challenges, passes).
  const contract = contractOf(rs)?.intent(run, seat, ri);
  if (contract !== undefined) return contract ? { ok: false, reason: contract } : { ok: true, ...out(run) };
  const c = cardOf(def);
  const why = c?.m.intent?.(run, seat, ri, allowed, c.p);
  if (why !== undefined) return why ? { ok: false, reason: why } : { ok: true, ...out(run) };
  switch (ri.type) {
    case 'swapHands': {
      if (ri.seat === seat || !activeOrder(state, rs).includes(ri.seat)) return { ok: false, reason: 'pick another player' };
      rs.prompt = null;
      swapHands(run, seat, ri.seat);
      run.log.push(`${seat} swapped hands with ${ri.seat}`);
      advance(run, seat);
      break;
    }
    case 'chooseSuit':
      rs.chosenSuit = ri.suit;
      rs.prompt = null;
      run.log.push(`${seat} chose ${ri.suit}`);
      advance(run, seat);
      break;
    case 'chooseTrump':
      run.log.push(`${seat} chose trump ${ri.suit}`);
      rs.trump = ri.suit;
      rs.prompt = null;
      rs.phase = 'idle';
      firstLead(run);
      break;
    case 'nextRound':
      nextRound(run);
      break;
    case 'continueGame':
      rs.rounds = rs.round + ri.extraRounds;
      run.log.push(`the host added ${ri.extraRounds} round${ri.extraRounds > 1 ? 's' : ''}`);
      nextRound(run);
      break;
    case 'endGame':
      finishGame(run);
      break;
    case 'claim':
      return { ok: false, reason: 'no claims in this game' };
  }
  return { ok: true, ...out(run) };
}

