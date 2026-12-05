import {
  type Card,
  type CardId,
  type Event,
  type GameDef,
  type GameIntent,
  type GameState,
  type MafiaRole,
  type Rank,
  type Rule,
  type RulesAction,
  type RulesIntent,
  type RulesView,
  type SeatId,
  type Suit,
  type Trigger,
  type ZoneRef,
  parseTextCard,
  zoneKey,
} from '@cardtable/schema';
import { cardValue, face, isCode, list, strength } from './cards';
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
  moveCards,
  selMatches,
  stepSeat,
  trickWinner,
  turnOrder,
} from './eval';

// ---- patterns (I1) ----

export type Pattern =
  | { pattern: 'free' }
  | { pattern: 'draw-discard'; drawFrom: string[]; discardTo: string[] }
  | { pattern: 'play-or-draw'; playTo: string; drawFrom: string; liar: boolean }
  | { pattern: 'play-and-claim'; playTo: string; maxCards: number; sameClaim: boolean; clearTo: string }
  | { pattern: 'trick'; trickZone: string; wonZone: string; firstLead: 'afterDealer' | { holds: string }; auction?: AuctionDef; bids?: BidsDef }
  | { pattern: 'judge'; target: number; vote: boolean; rando: boolean }
  | { pattern: 'spin' }
  | { pattern: 'nhie' }
  | { pattern: 'housie' }
  | { pattern: 'mafia'; mafia: number; police: number; doctor: number };

export type AuctionDef = { opening: number; step: number; partners?: number };
export type BidsDef = { scoring?: 'taash' | 'tenPlusBid'; blindLast?: boolean };

/** The def's turn pattern with defaults filled in. No `turn` = free; bet-round (Phase 4) runs as free for now. */
export function patternOf(def: GameDef): Pattern {
  const t = typeof def.turn === 'string' ? { pattern: def.turn } : (def.turn ?? { pattern: 'free' as const });
  switch (t.pattern) {
    case 'draw-discard':
      return { pattern: t.pattern, drawFrom: ('drawFrom' in t && t.drawFrom) || ['draw', 'discard'], discardTo: ('discardTo' in t && t.discardTo) || ['discard'] };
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
      };
    case 'judge':
      return { pattern: t.pattern, target: ('target' in t && t.target) || 7, vote: 'vote' in t && !!t.vote, rando: 'rando' in t && !!t.rando };
    case 'spin':
      return { pattern: 'spin' };
    case 'nhie':
      return { pattern: 'nhie' };
    case 'housie':
      return { pattern: 'housie' };
    case 'mafia':
      return 'mafia' in t ? { pattern: 'mafia', mafia: t.mafia, police: t.police, doctor: t.doctor } : { pattern: 'mafia', mafia: 1, police: 1, doctor: 1 };
    default:
      // shortcut: bet-round runs as free play until the Phase 4 pattern exists.
      return { pattern: 'free' };
  }
}

/** Zones a `legal` or `played` rule without `zone` applies to; null = any zone. */
function defaultZones(p: Pattern): string[] | null {
  switch (p.pattern) {
    case 'free':
    case 'judge':
    case 'spin':
    case 'nhie':
    case 'housie':
    case 'mafia':
      return null;
    case 'draw-discard':
      return p.discardTo;
    case 'trick':
      return [p.trickZone];
    default:
      return [p.playTo];
  }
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
  | { type: 'pick' }
  | { type: 'spin' | 'choose' | 'redraw' | 'ask' | 'done' | 'answer' | 'target' | 'call' | 'mark' | 'check' };

const isGm = (state: GameState, seat: SeatId) => state.seats.find((s) => s.id === seat)?.role === 'gm';

export function allowedIntents(def: GameDef, state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const p = patternOf(def);
  if (rs.phase === 'over' || state.phase !== 'playing') return [];
  if (rs.phase === 'summary') {
    if (!isGm(state, seat)) return [];
    return rs.rounds && rs.round >= rs.rounds ? [{ type: 'continueGame' }, { type: 'endGame' }] : [{ type: 'nextRound' }, { type: 'endGame' }];
  }
  if (rs.prompt) return rs.prompt.seat === seat ? [{ type: rs.prompt.kind }] : [];
  if (p.pattern === 'judge') return judgeAllowed(state, rs, seat);
  if (p.pattern === 'spin') return spinAllowed(state, rs, seat);
  if (p.pattern === 'nhie') return nhieAllowed(state, rs, seat);
  if (p.pattern === 'mafia') return mafiaAllowed(rs, seat);
  if (p.pattern === 'housie') return housieAllowed(state, rs, seat);
  if (p.pattern === 'free') return [{ type: 'any' }];
  if (rs.phase === 'dealing' || rs.turnTarget) return [];
  if (rs.phase === 'bid') return state.turn === seat ? (rs.bids ? [{ type: 'bid' }] : [{ type: 'bid' }, { type: 'pass' }]) : [];
  const hand = { zone: handZone(def), seat };
  if (p.pattern === 'play-and-claim') {
    const c = rs.claim;
    if (rs.winners.includes(seat)) return []; // finished: watching
    if (rs.phase === 'window') return c && c.seat !== seat && !rs.passes.includes(seat) ? [{ type: 'challenge' }, { type: 'pass' }] : [];
    if (state.turn !== seat) return [];
    const rank = p.sameClaim && c ? c.rank : null;
    return [{ type: 'claim', max: p.maxCards, rank }, ...(c ? [{ type: 'pass' as const }] : [])];
  }
  // Liar's Last Card: a face-down card is on the pile; everyone but its player may call it.
  if (p.pattern === 'play-or-draw' && rs.phase === 'window')
    return rs.claim && rs.claim.seat !== seat && !rs.passes.includes(seat) ? [{ type: 'challenge' }, { type: 'pass' }] : [];
  if (state.turn !== seat) return [];
  // A Wild Draw Four on you: challenge it or take the cards.
  if (p.pattern === 'play-or-draw' && rs.drawStack?.bluff) return [{ type: 'challenge' }, { type: 'pass' }];
  if (p.pattern === 'play-or-draw' && p.liar)
    return [
      { type: 'claim', max: 1, rank: null },
      { type: 'move', from: [{ zone: p.drawFrom }], to: [hand], max: 1 },
    ];
  if (p.pattern === 'draw-discard')
    return rs.phase === 'draw'
      ? [{ type: 'move', from: p.drawFrom.map((zone) => ({ zone })), to: [hand], max: 1 }]
      : [{ type: 'move', from: [hand], to: p.discardTo.map((zone) => ({ zone })), max: 1 }];
  if (p.pattern === 'play-or-draw')
    return [
      { type: 'move', from: [hand], to: [{ zone: p.playTo }], max: 1 },
      { type: 'move', from: [{ zone: p.drawFrom }], to: [hand], max: 1 },
    ];
  return [{ type: 'move', from: [hand], to: [{ zone: p.trickZone }], max: 1 }];
}

const patternZones = (p: Pattern): string[] =>
  p.pattern === 'draw-discard' ? [...p.drawFrom, ...p.discardTo]
  : p.pattern === 'play-or-draw' ? [p.playTo, p.drawFrom]
  : p.pattern === 'play-and-claim' ? [p.playTo, p.clearTo]
  : p.pattern === 'trick' ? [p.trickZone, p.wonZone]
  : p.pattern === 'judge' ? Object.values(J)
  : p.pattern === 'spin' ? Object.values(S)
  : p.pattern === 'nhie' ? Object.values(N)
  : p.pattern === 'mafia' ? [M.deck]
  : p.pattern === 'housie' ? Object.values(H)
  : [];

const pickCount = (i: Extract<GameIntent, { type: 'move' }>) => ('ids' in i.cards ? i.cards.ids.length : 'top' in i.cards ? i.cards.top : i.cards.at.length);

/** Why the pattern forbids this intent now, or null. */
function patternViolation(def: GameDef, state: GameState, rs: RulesState, seat: SeatId, intent: GameIntent): string | null {
  const p = patternOf(def);
  if (p.pattern === 'free' || rs.phase === 'over') return null;
  if (intent.type === 'endTurn') return 'turns pass automatically in this game';
  if (intent.type !== 'move') return null;
  const zones = patternZones(p);
  if (!zones.includes(intent.from.zone) && !zones.includes(intent.to.zone)) return null;
  if (rs.phase === 'summary') return 'the round is over: the next deal is coming';
  if (rs.prompt)
    return `waiting for ${rs.prompt.seat} to ${rs.prompt.kind === 'callPartners' ? 'call partner cards' : rs.prompt.kind === 'swapHands' ? 'pick a hand to swap with' : `choose ${rs.prompt.kind === 'chooseSuit' ? 'a suit' : 'trump'}`}`;
  if (rs.phase === 'bid') return 'bidding comes first';
  const ok = allowedIntents(def, state, rs, seat).some(
    (a) => a.type === 'move' && a.from.some((r) => zoneKey(r) === zoneKey(intent.from)) && a.to.some((r) => zoneKey(r) === zoneKey(intent.to)) && pickCount(intent) <= a.max,
  );
  if (ok) return null;
  if (p.pattern === 'play-and-claim' || (p.pattern === 'play-or-draw' && p.liar && rs.phase !== 'window')) return 'play with a claim';
  if (p.pattern === 'play-or-draw' && rs.phase === 'window') return 'wait for Liar! calls';
  if (p.pattern === 'play-or-draw' && rs.drawStack?.bluff && state.turn === seat) return `challenge the +${rs.drawStack.count} or take it`;
  if (p.pattern === 'judge') return 'pick cards and tap Submit';
  if (p.pattern === 'spin' || p.pattern === 'nhie' || p.pattern === 'mafia' || p.pattern === 'housie') return 'use the buttons';
  return state.turn !== seat ? 'not your turn' : p.pattern === 'draw-discard' ? (rs.phase === 'draw' ? 'draw first' : 'discard one card') : 'not a move this pattern allows now';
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

const ledCard = (rs: RulesState) => (rs.trick[0] ? face(rs.trick[0].card) : null);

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
      if (p.pattern === 'trick') {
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
  if (v.verdict === 'block' && !ownHand && state.seats.find((s) => s.id === seat)?.role === 'gm') v.verdict = 'warn';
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

const newRun = (def: GameDef, state: GameState, rs: RulesState): Run => ({
  def,
  state,
  rs: JSON.parse(JSON.stringify(rs)) as RulesState,
  intents: [],
  log: [],
  roundOver: false,
  trickEnded: null,
});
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
  if (p.pattern === 'judge') return startJudge(run, p);
  if (p.pattern === 'spin') return startSpin(run);
  if (p.pattern === 'nhie') return startNhie(run);
  if (p.pattern === 'mafia') return startMafia(run, p);
  if (p.pattern === 'housie') return startHousie(run);
  if (p.pattern === 'trick' && p.auction) return startAuction(run, p.auction);
  if (p.pattern === 'trick' && p.bids) return startBids(run, p.bids);
  const chooser = trumpChooser(run);
  if (chooser) {
    run.rs.phase = 'chooseTrump';
    run.rs.prompt = { kind: 'chooseTrump', seat: chooser };
    return;
  }
  firstLead(run);
}

function firstLead(run: Run) {
  const p = patternOf(run.def);
  let seat = stepSeat(run.state, { ...run.rs, dir: 1 }, run.rs.dealer!, 1);
  if (p.pattern === 'trick' && p.firstLead !== 'afterDealer') {
    const code = p.firstLead.holds;
    seat = turnOrder(run.state).find((s) => cardsAt(run.state, { zone: handZone(run.def), seat: s }).some((c) => isCode(c, code))) ?? seat;
  }
  turnTo(run, seat);
}

function startTurn(run: Run) {
  const { rs, state, def } = run;
  const seat = state.turn;
  if (!seat || rs.phase === 'over' || rs.phase === 'chooseTrump' || rs.phase === 'bid') return;
  const p = patternOf(def);
  rs.phase = p.pattern === 'draw-discard' ? 'draw' : p.pattern === 'free' ? 'idle' : 'play';
  fire(run, 'turnStart', { self: seat, played: [] });
  if (settleRound(run)) return;
  if (!activeOrder(state, rs).includes(seat)) return advance(run, seat); // just finished (a true claim, wrongly called)
  if (rs.drawStack?.bluff) return; // challenge or take the Wild Draw Four first
  // Liar's: a card can always go down (as a lie), so nobody is drawn for automatically.
  if ((p.pattern === 'trick' || (p.pattern === 'play-or-draw' && !p.liar)) && !hasLegalPlay(def, run.state, rs, seat)) {
    if (++rs.autoPasses > turnOrder(state).length) return void run.log.push('nobody can play: waiting for the GM');
    if (rs.drawStack) return takeStack(run, seat), advance(run, seat);
    const n = run.intents.length;
    fire(run, 'noLegalPlay', { self: seat, played: [] });
    if (settleRound(run)) return;
    if (run.drawUntil && drawUntilPlayable(run, seat)) return; // the turn stays: play what you drew
    // play-or-draw: drawing ends the turn.
    if (p.pattern === 'play-or-draw' && run.intents.length > n) advance(run, seat);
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
  if (rs.auction) scoreAuction(run);
  if (rs.bids) scoreBids(run);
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

/** Call once after Engine.init's setup events are committed. */
export function startRules(def: GameDef, state: GameState): RulesOut {
  const run = newRun(def, state, initRules(state));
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
  if (rs.judge) {
    judgeEvent(run, event);
    return out(run);
  }
  if (rs.spin) {
    spinEvent(run, event);
    return out(run);
  }
  if (rs.nhie) {
    nhieEvent(run, event);
    return out(run);
  }
  if (rs.mafia) {
    mafiaEvent(run, event);
    return out(run);
  }
  if (rs.housie) {
    if (event.kind === 'gmChanged') rs.housie.host = event.seat; // the new host calls and checks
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
  if (event.kind === 'moved' && event.actor !== null && rs.phase !== 'dealing') onPlayerMove(run, event as Extract<Event, { kind: 'moved' }>);
  return out(run);
}

function onPlayerMove(run: Run, ev: Extract<Event, { kind: 'moved' }>) {
  const { def, rs } = run;
  const p = patternOf(def);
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
  // Liar's: the face-down card counts once it stands (liarStand), not now.
  if (p.pattern === 'play-or-draw' && rs.phase === 'window' && ev.to.zone === p.playTo) return;
  if (p.pattern === 'trick' && isPlay && ev.to.zone === p.trickZone) return trickPlay(run, ctx, p);
  if (p.pattern === 'play-and-claim' && fromHand && ev.to.zone === p.playTo) {
    rs.claim = { seat: actor, rank: rs.pendingClaim ?? rs.claim?.rank ?? null, cards: played.map((c) => c.id) };
    rs.pendingClaim = null;
    rs.turnPasses = 0;
    rs.passes = [];
    rs.phase = 'window';
  }
  const shed = p.pattern === 'play-or-draw' && isPlay && ev.to.zone === p.playTo;
  if (shed) {
    rs.autoPasses = 0;
    rs.called = null;
  }
  fire(run, 'played', { ...ctx, led: null }, ev.to.zone);
  // Cleared after the rules ran: a Wild Draw Four checks the colour it went on.
  if (shed) rs.chosenSuit = null;
  if (!run.state.zones[zoneKey(ev.from)]?.cards.length) fire(run, 'zoneEmpty', { ...ctx, owner: ev.from.seat ?? null }, ev.from.zone);
  if (settleRound(run)) return;

  if (p.pattern === 'draw-discard' && isTurn) {
    if (rs.phase === 'draw' && toHand && p.drawFrom.includes(ev.from.zone)) rs.phase = 'discard';
    else if (rs.phase === 'discard' && fromHand && p.discardTo.includes(ev.to.zone)) advance(run, actor);
  }
  const onTurn = isTurn && rs.phase === 'play' && !rs.prompt;
  // Drawing instead of stacking takes the whole penalty (this draw is the first card of it).
  if (p.pattern === 'play-or-draw' && onTurn && toHand && ev.from.zone === p.drawFrom && rs.drawStack) {
    rs.drawStack.count -= 1;
    if (rs.drawStack.count) takeStack(run, actor);
    rs.drawStack = null;
  }
  if (p.pattern === 'play-or-draw' && onTurn && ((fromHand && ev.to.zone === p.playTo) || (toHand && ev.from.zone === p.drawFrom))) advance(run, actor);
}

function trickPlay(run: Run, ctx: Omit<Ctx, 'def' | 'state' | 'rs'>, p: Extract<Pattern, { pattern: 'trick' }>) {
  const { def, rs } = run;
  const seat = ctx.self!;
  const card = ctx.played.at(-1)!;
  const led = ledCard(rs);
  const hand = handZone(def);
  if (!led) rs.trickSize = turnOrder(run.state).filter((s) => s === seat || cardsAt(run.state, { zone: hand, seat: s }).length).length;
  if (def.cardOrder?.trump === 'firstOffSuit' && !rs.trump && led && card.suit && card.suit !== led.suit) rs.trump = card.suit;
  rs.trick.push({ seat, card: card.id });
  const a = rs.auction;
  // A called card reveals its player as a partner; with two decks only its first copy played does.
  const called = a?.partnerCards.find((code) => isCode(card, code) && !a.spent?.includes(code));
  if (a && called) {
    a.spent = [...(a.spent ?? []), called];
    if (seat !== a.bidder && !a.partners.includes(seat)) a.partners.push(seat);
  }
  fire(run, 'played', { ...ctx, led }, p.trickZone);
  if (settleRound(run)) return;
  const holders = () => turnOrder(run.state).filter((s) => cardsAt(run.state, { zone: hand, seat: s }).length);
  if (run.trickEnded) {
    const lead = run.trickEnded;
    run.trickEnded = null;
    rs.trick = [];
    return holders().length <= 1 ? endRound(run) : turnTo(run, lead);
  }
  if (rs.trick.length >= rs.trickSize) {
    const w = trickWinner(def, rs)!;
    if (rs.bids) rs.bids.won[w] = (rs.bids.won[w] ?? 0) + 1;
    fire(run, 'trickComplete', { self: w, played: [] });
    const won = def.zones.find((z) => z.id === p.wonZone);
    moveCards(run, { zone: p.trickZone }, won?.owner === 'each' ? { zone: p.wonZone, seat: w } : { zone: p.wonZone }, 'all', false);
    rs.trick = [];
    rs.lastActor = w;
    if (settleRound(run)) return;
    return holders().length <= 1 ? endRound(run) : turnTo(run, w);
  }
  let next = stepSeat(run.state, rs, seat, 1);
  while (next !== seat && !cardsAt(run.state, { zone: hand, seat: next }).length) next = stepSeat(run.state, rs, next, 1);
  turnTo(run, next);
}

// ---- auction (Kaali Teeri): bid → trump → partner cards → tricks → score ----

/** Partner cards by player count when the def doesn't say: 4 → 1, 5–7 → 2, 8+ → 3. */
export const defaultPartners = (players: number) => (players <= 4 ? 1 : players <= 7 ? 2 : 3);

/** Points on every card in play (the most anyone can bid). */
function deckPoints(run: Run) {
  return Object.values(run.state.zones).reduce((n, z) => n + z.cards.reduce((m, c) => m + cardValue(run.def, face(c.id), () => false), 0), 0);
}

function startAuction(run: Run, def: AuctionDef) {
  const { rs, state } = run;
  const order = turnOrder(state);
  rs.phase = 'bid';
  rs.auction = {
    opening: def.opening, step: def.step, max: deckPoints(run), high: null, bidder: null, passed: [],
    partnerCount: Math.min(def.partners ?? defaultPartners(order.length), Math.max(1, order.length - 3)), partnerCards: [], partners: [], spent: [],
  };
  turnTo(run, stepSeat(state, { ...rs, dir: 1 }, rs.dealer!, 1));
}

function auctionPass(run: Run, seat: SeatId) {
  run.rs.auction!.passed.push(seat);
  nextBidder(run, seat);
}

/** After a bid or pass by `seat`: the next bidder still in, the winner, or (nobody bid) a lower opening and a new auction. */
function nextBidder(run: Run, seat: SeatId) {
  const { rs, state } = run;
  const a = rs.auction!;
  const left = turnOrder(state).filter((s) => !a.passed.includes(s));
  if (a.bidder && (a.high === a.max || (left.length === 1 && left[0] === a.bidder))) {
    rs.phase = 'chooseTrump';
    rs.prompt = { kind: 'chooseTrump', seat: a.bidder };
    run.log.push(`${a.bidder} won the bid at ${a.high}`);
    return turnTo(run, a.bidder);
  }
  if (!left.length) {
    a.opening = Math.max(a.step, a.opening - a.step);
    a.passed = [];
    run.log.push(`nobody bid: the opening bid drops to ${a.opening}`);
    return turnTo(run, stepSeat(state, { ...rs, dir: 1 }, rs.dealer!, 1));
  }
  let next = stepSeat(state, rs, seat, 1);
  while (a.passed.includes(next)) next = stepSeat(state, rs, next, 1);
  turnTo(run, next);
}

/** Round end: the bid team (bidder + revealed partners) needs MORE than the bid. Made: bidder +2×bid, partners +bid. Missed: bidder −bid, opponents +bid. */
function scoreAuction(run: Run) {
  const { rs, def } = run;
  const a = rs.auction!;
  if (!a.bidder || a.high === null) return;
  const p = patternOf(def);
  const won = p.pattern === 'trick' ? p.wonZone : 'won';
  const each = def.zones.find((z) => z.id === won)?.owner === 'each';
  const took = (s: SeatId) => (each ? cardsAt(run.state, { zone: won, seat: s }) : []).reduce((n, c) => n + cardValue(def, c, () => false), 0);
  const team = [a.bidder, ...a.partners];
  const others = turnOrder(run.state).filter((s) => !team.includes(s));
  const made = team.reduce((n, s) => n + took(s), 0) > a.high;
  rs.winners = made ? team : others;
  run.log.push(made ? `the bid team made ${a.high}` : `the bid team missed ${a.high}`);
  const results = turnOrder(run.state).map((seat) => ({
    seat,
    points: seat === a.bidder ? (made ? 2 * a.high! : -a.high!) : team.includes(seat) ? (made ? a.high! : 0) : made ? 0 : a.high!,
  }));
  if (rs.rounds) return recordRound(run, results);
  if (!def.counters.some((c) => c.id === 'score' && c.owner === 'each')) return;
  for (const r of results) if (r.points) emit(run, { type: 'counter', counter: { counter: 'score', seat: r.seat }, delta: r.points });
}

// ---- exact bids (Judgement / Kachuful): bid tricks → play → score → next deal, for `byRound` rounds ----

/** Rounds in the game: the length of the deal's `byRound` list (1 without one). */
const roundsOf = (def: GameDef) => def.setup.reduce((n, s) => ('deal' in s && s.deal.byRound ? Math.max(n, s.deal.byRound.length) : n), 1);

/** The one bid `seat` may not make: the dealer, last to bid, can't make the bids add up to the cards (the hook rule). */
export function hookBan(b: Pick<NonNullable<RulesView['bids']>, 'bids' | 'cards'>, dealer: SeatId | null, seat: SeatId): number | null {
  if (seat !== dealer) return null;
  const n = b.cards - Object.entries(b.bids).reduce((t, [s, v]) => (s === seat ? t : t + v), 0);
  return n >= 0 && n <= b.cards ? n : null;
}

/** Points for one round: missed = 0; made = 10 for 0 or 1 and 10 × bid above (taash), or 10 + bid. */
/** `taash`: made 0/1 = 10, made n = 10n; missed bid 0 = -5, missed 1 = -10, missed n = -10n. `tenPlusBid`: made = 10 + bid, missed = 0. */
export const bidPoints = (scoring: BidsDef['scoring'], bid: number, won: number) =>
  scoring === 'tenPlusBid' ? (bid === won ? 10 + bid : 0) : bid === won ? (bid <= 1 ? 10 : 10 * bid) : bid === 0 ? -5 : -10 * bid;

function startBids(run: Run, def: BidsDef) {
  const { rs, state } = run;
  rs.rounds ??= roundsOf(run.def);
  rs.phase = 'bid';
  rs.bids = { cards: cardsAt(state, { zone: handZone(run.def), seat: rs.dealer! }).length, blind: !!def.blindLast && rs.round === rs.rounds, bids: {}, won: {} };
  turnTo(run, stepSeat(state, { ...rs, dir: 1 }, rs.dealer!, 1));
}

/** Record a bid; the dealer's is the last, then the seat after the dealer leads. */
function placeBid(run: Run, seat: SeatId, amount: number) {
  const { rs } = run;
  rs.bids!.bids[seat] = amount;
  run.log.push(`${seat} bid ${amount}`);
  if (seat === rs.dealer) {
    rs.phase = 'idle';
    return firstLead(run);
  }
  turnTo(run, stepSeat(run.state, { ...rs, dir: 1 }, seat, 1));
}

/** Round end: each seat's points for the round. */
function scoreBids(run: Run) {
  const { rs, def } = run;
  const b = rs.bids!;
  const p = patternOf(def);
  const scoring = p.pattern === 'trick' ? p.bids?.scoring : undefined;
  const results = turnOrder(run.state).map((seat) => {
    const bid = b.bids[seat] ?? 0;
    const won = b.won[seat] ?? 0;
    return { seat, bid, won, points: bidPoints(scoring, bid, won) };
  });
  recordRound(run, results, { cards: b.cards });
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

/** How long everyone else has to call bluff after a claim (play-and-claim 'window'); then the claim stands (skipTurn). */
export const CHALLENGE_SECONDS = 20;
/** How long the auction winner has for trump and partner cards together; then skipTurn picks for them. */
export const PICK_SECONDS = 60;
/** How long the round summary shows before the next deal (skipTurn), unless the GM deals sooner. */
export const NEXT_ROUND_SECONDS = 15;

/**
 * The room's one deadline in this rules state: `key` names it (re-arm when it changes, not on every event) and `seconds`
 * is its length (null = no deadline). Rules deadlines run whatever the turn timer says; `turn` falls back to it.
 * When it runs out, the room calls skipTurn.
 */
export function deadline(rs: RulesState | null, turnSeconds: number | null): { key: string; seconds: number | null } {
  if (rs?.spin || rs?.nhie || rs?.mafia || rs?.housie) return { key: 'party', seconds: null }; // a party game at its own pace: no turn timer
  if (rs?.judge && (rs.phase === 'play' || rs.phase === 'window'))
    return { key: `judge:${rs.round}:${rs.phase}`, seconds: turnSeconds ?? (rs.phase === 'play' ? SUBMIT_SECONDS : JUDGE_SECONDS) };
  if (rs?.phase === 'window') return { key: 'window', seconds: CHALLENGE_SECONDS };
  if (rs?.auction && rs.prompt) return { key: 'pick', seconds: PICK_SECONDS };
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
  ...(rs.judge ? { judge: judgeView(rs.judge) } : {}),
  ...(rs.spin ? { spin: rs.spin } : {}),
  ...(rs.nhie ? { nhie: nhieView(rs.nhie) } : {}),
  ...(rs.mafia ? mafiaView(rs.mafia) : {}),
  ...(rs.housie ? housieView(rs.housie) : {}),
});

/** A rules intent as everyone may see it. */
/** undefined = no public action at all: a night pick must not even show who made it (it would give their role away). */
export const actionOf = (ri: RulesIntent): RulesAction | undefined =>
  ri.type === 'target' || ri.type === 'mark' ? undefined
  : ri.type === 'claim' ? { type: 'claim', rank: ri.rank, count: ri.cards.length }
  : ri.type === 'submit' ? { type: 'submit', count: ri.cards.length }
  : ri.type === 'pick' ? { type: 'pick' } // a vote stays secret; the result shows in `last`
  : ri.type === 'answer' ? { type: 'answer' } // secret until everyone has answered
  : ri;

/** The suit `seat` holds most of (ties: ♠ ♥ ♦ ♣). */
function longestSuit(run: Run, seat: SeatId): Suit {
  const mine = cardsAt(run.state, { zone: handZone(run.def), seat });
  return (['S', 'H', 'D', 'C'] as Suit[]).reduce((best, s) => (mine.filter((c) => c.suit === s).length > mine.filter((c) => c.suit === best).length ? s : best));
}

/** The `n` cards worth most (then highest rank, trump first, ♠ ♥ ♦ ♣) that are in the deck and that `seat` holds no copy of. */
function bestCalls(run: Run, seat: SeatId, n: number): string[] {
  const mine = cardsAt(run.state, { zone: handZone(run.def), seat });
  const all = Object.values(run.state.zones).flatMap((z) => z.cards.map((c) => face(c.id)));
  const pool = [...new Map(all.filter((c) => c.suit && !mine.some((m) => m.rank === c.rank && m.suit === c.suit)).map((c) => [`${c.rank}${c.suit}`, c])).values()];
  const suit = (c: Card) => (c.suit === run.rs.trump ? -1 : 'SHDC'.indexOf(c.suit!));
  pool.sort((a, b) => cardValue(run.def, b, () => false) - cardValue(run.def, a, () => false) || strength(run.def, b.rank) - strength(run.def, a.rank) || suit(a) - suit(b));
  return pool.slice(0, n).map((c) => `${c.rank}${c.suit}`);
}

/** Auction winner's trump: then the partner-card prompt. */
function setTrump(run: Run, seat: SeatId, suit: Suit) {
  run.rs.trump = suit;
  run.rs.phase = 'chooseTrump';
  run.rs.prompt = { kind: 'callPartners', seat };
}

/** Auction winner's partner cards: then the winner leads. */
function setPartners(run: Run, seat: SeatId, codes: string[]) {
  run.rs.auction!.partnerCards = codes;
  run.rs.prompt = null;
  run.rs.phase = 'idle';
  turnTo(run, seat);
}

/**
 * The turn timer ran out: move on the way the pattern would. An open prompt or challenge window is dropped
 * (no suit/trump chosen, the claim stands). Call instead of the engine's `skip` in games with rules.
 */
export function skipTurn(def: GameDef, state: GameState, rs0: RulesState): RulesOut {
  const run = newRun(def, state, rs0);
  const { rs } = run;
  if (rs.judge) {
    if (rs.phase === 'play' || rs.phase === 'window') judgeTimeout(run);
    return out(run);
  }
  if (rs.spin || rs.nhie || rs.mafia || rs.housie) return out(run);
  if (rs.phase === 'summary') {
    if (rs.rounds && rs.round < rs.rounds) nextRound(run);
    return out(run);
  }
  if (rs.phase === 'over' || rs.phase === 'dealing' || !state.turn) return out(run);
  if (rs.phase === 'bid' && rs.bids) {
    const amount = hookBan(rs.bids, rs.dealer, state.turn) === 0 ? 1 : 0;
    run.log.push(`time ran out for ${state.turn}: bid ${amount}`);
    placeBid(run, state.turn, amount);
    return out(run);
  }
  if (rs.auction && rs.prompt) {
    // PICK_SECONDS ran out: the suit they hold most of, and the best cards they don't hold.
    const seat = rs.prompt.seat;
    if (rs.prompt.kind === 'chooseTrump') setTrump(run, seat, longestSuit(run, seat));
    const codes = bestCalls(run, seat, rs.auction.partnerCount);
    run.log.push(`time ran out for ${seat}: trump ${rs.trump}, partner card${codes.length > 1 ? 's' : ''} ${codes.join(', ')}`);
    setPartners(run, seat, codes);
    return out(run);
  }
  if (rs.phase === 'bid') {
    run.log.push(`time ran out for ${state.turn}: pass`);
    auctionPass(run, state.turn);
    return out(run);
  }
  const p = patternOf(def);
  if (rs.phase === 'window' && p.pattern === 'play-or-draw') {
    run.log.push('nobody called it in time: the card stands');
    liarStand(run, p);
    return out(run);
  }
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

const othersThan = (state: GameState, rs: RulesState, seat: SeatId) => activeOrder(state, rs).filter((s) => s !== seat).length;

export type RulesIntentResult = ({ ok: true } & RulesOut) | { ok: false; reason: string };

/** Apply a rules intent from `seat`. Returned intents are already approved: apply them without checkIntent. */
export function applyRulesIntent(def: GameDef, state: GameState, rs0: RulesState, seat: SeatId, ri: RulesIntent): RulesIntentResult {
  const run = newRun(def, state, rs0);
  const { rs } = run;
  const p = patternOf(def);
  const allowed = allowedIntents(def, state, rs, seat).find((a) => a.type === ri.type);
  if (!allowed) return { ok: false, reason: rs.phase === 'summary' && !isGm(state, seat) ? 'only the host can do that' : `you can't ${ri.type} now` };
  if (rs.nhie || rs.mafia || rs.housie) {
    const why = rs.nhie ? nhieIntent(run, seat, ri) : rs.mafia ? mafiaIntent(run, seat, ri) : housieIntent(run, seat, ri);
    return why ? { ok: false, reason: why } : { ok: true, ...out(run) };
  }
  if (rs.spin) {
    const why = spinIntent(run, seat, ri);
    return why ? { ok: false, reason: why } : { ok: true, ...out(run) };
  }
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
      if (rs.auction) {
        setTrump(run, seat, ri.suit);
        break;
      }
      rs.trump = ri.suit;
      rs.prompt = null;
      rs.phase = 'idle';
      firstLead(run);
      break;
    case 'bid': {
      if (rs.bids) {
        const b = rs.bids;
        if (ri.amount > b.cards) return { ok: false, reason: `bid 0 to ${b.cards}` };
        if (ri.amount === hookBan(b, rs.dealer, seat)) return { ok: false, reason: `the dealer can't bid ${ri.amount}: the bids would add up to ${b.cards}` };
        placeBid(run, seat, ri.amount);
        break;
      }
      const a = rs.auction!;
      const least = a.high === null ? a.opening : a.high + a.step;
      if (ri.amount < least) return { ok: false, reason: `bid at least ${least}` };
      if (ri.amount > a.max) return { ok: false, reason: `the most you can bid is ${a.max}` };
      if ((ri.amount - a.opening) % a.step) return { ok: false, reason: `bids go up in steps of ${a.step}` };
      a.high = ri.amount;
      a.bidder = seat;
      nextBidder(run, seat);
      break;
    }
    case 'callPartners': {
      const a = rs.auction!;
      const codes = [...new Set(ri.cards)];
      if (codes.length !== a.partnerCount) return { ok: false, reason: `call ${a.partnerCount} different partner card${a.partnerCount > 1 ? 's' : ''}` };
      const mine = cardsAt(state, { zone: handZone(def), seat });
      if (codes.some((code) => mine.some((c) => isCode(c, code)))) return { ok: false, reason: 'call cards you do not hold' };
      const inPlay = Object.values(state.zones).flatMap((z) => z.cards.map((c) => face(c.id)));
      if (!codes.every((code) => inPlay.some((c) => isCode(c, code)))) return { ok: false, reason: 'that card is not in this deck' };
      setPartners(run, seat, codes); // the bid winner leads
      break;
    }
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
    case 'submit': {
      const j = rs.judge!;
      const hand = state.zones[zoneKey({ zone: 'hand', seat })]?.cards ?? [];
      if (ri.cards.length !== j.blanks) return { ok: false, reason: `pick ${j.blanks} card${j.blanks > 1 ? 's' : ''}` };
      if (new Set(ri.cards).size !== ri.cards.length || !ri.cards.every((id) => hand.some((c) => c.id === id))) return { ok: false, reason: 'pick cards from your hand' };
      submitCards(run, seat, ri.cards);
      break;
    }
    case 'pick': {
      const j = rs.judge!;
      if (!j.groups?.[ri.group]) return { ok: false, reason: 'no such card' };
      if (!j.vote) {
        award(run, [ownerOf(j, ri.group)]);
        break;
      }
      if (ownerOf(j, ri.group) === seat) return { ok: false, reason: 'vote for someone else’s card' };
      j.votes[seat] = ri.group;
      if (turnOrder(state).every((s) => j.votes[s] !== undefined)) tally(run);
      break;
    }
    case 'claim': {
      if (p.pattern === 'play-or-draw' && p.liar) {
        const hand = state.zones[zoneKey({ zone: handZone(def), seat })]?.cards ?? [];
        if (ri.cards.length !== 1 || !hand.some((c) => c.id === ri.cards[0])) return { ok: false, reason: 'play one card from your hand' };
        // Judged now, against the pile as it is; nobody sees the card unless it is called or stands.
        const honest = !legalFailures(def, state, rs, seat, { zone: p.playTo }, [face(ri.cards[0]!)]).length;
        rs.claim = { seat, rank: null, cards: ri.cards, honest };
        Object.assign(rs, { phase: 'window', passes: [], called: null, challenger: null });
        emit(run, { type: 'move', from: { zone: handZone(def), seat }, to: { zone: p.playTo }, cards: { ids: ri.cards }, faceUp: false }, seat);
        break;
      }
      if (p.pattern !== 'play-and-claim' || allowed.type !== 'claim') return { ok: false, reason: 'no claims in this game' };
      if (!ri.rank) return { ok: false, reason: 'claim a rank' };
      if (ri.cards.length < 1 || ri.cards.length > allowed.max) return { ok: false, reason: `play 1 to ${allowed.max} cards` };
      if (allowed.rank && ri.rank !== allowed.rank) return { ok: false, reason: `the claim must stay ${allowed.rank}` };
      const hand = state.zones[zoneKey({ zone: handZone(def), seat })]?.cards ?? [];
      if (new Set(ri.cards).size !== ri.cards.length || !ri.cards.every((id) => hand.some((c) => c.id === id))) return { ok: false, reason: 'claim cards from your hand' };
      rs.pendingClaim = ri.rank;
      emit(run, { type: 'move', from: { zone: handZone(def), seat }, to: { zone: p.playTo }, cards: { ids: ri.cards }, faceUp: false }, seat);
      break;
    }
    case 'challenge': {
      if (p.pattern === 'play-or-draw') {
        challengeLastCard(run, p, seat);
        break;
      }
      rs.challenger = seat;
      rs.phase = 'play';
      // Show everyone the claimed cards, then turn them back down before the rules move the stack into a hand.
      const pile = p.pattern === 'play-and-claim' ? { zone: p.playTo } : null;
      const at = pile ? (state.zones[zoneKey(pile)]?.cards ?? []).flatMap((c, i) => (rs.claim!.cards.includes(c.id) ? [i] : [])) : [];
      if (pile && at.length) for (let k = 0; k < 2; k++) emit(run, { type: 'flip', zone: pile, cards: { at } });
      // A fresh round either way: caught lying → the challenger leads; a wrong call → the claimer leads.
      const claim = rs.claim!;
      const lied = !claim.cards.every((id) => face(id).rank === claim.rank);
      fire(run, 'challenge', { self: seat, played: [] });
      if (settleRound(run)) break;
      rs.claim = null;
      turnTo(run, lied ? seat : claim.seat);
      break;
    }
    case 'pass':
      if (rs.phase === 'bid') auctionPass(run, seat);
      else if (p.pattern === 'play-or-draw' && rs.drawStack?.bluff) {
        takeStack(run, seat);
        advance(run, seat);
      } else if (rs.phase === 'window') {
        rs.passes.push(seat);
        if (p.pattern === 'play-or-draw') {
          if (rs.passes.length >= othersThan(state, rs, rs.claim!.seat)) liarStand(run, p);
        } else if (rs.passes.length >= othersThan(state, rs, rs.claim!.seat)) {
          rs.phase = 'play';
          advance(run, rs.claim!.seat);
        }
      } else if (p.pattern === 'play-and-claim') {
        rs.turnPasses += 1;
        // Everyone still in passes in a row, the claimer included (claimer finished: everyone else).
        if (rs.turnPasses >= activeOrder(state, rs).length) {
          // Everyone passed: the stack is cleared and the last player to play leads (turnTo skips them if finished).
          moveCards(run, { zone: p.playTo }, { zone: p.clearTo }, 'all', false);
          const lead = rs.claim!.seat;
          rs.claim = null;
          rs.turnPasses = 0;
          turnTo(run, lead);
        } else advance(run, seat);
      }
      break;
  }
  return { ok: true, ...out(run) };
}

// ---- Last Card challenges: Wild Draw Four, and Liar's face-down plays ----

type PlayOrDraw = Extract<Pattern, { pattern: 'play-or-draw' }>;

function challengeLastCard(run: Run, p: PlayOrDraw, seat: SeatId) {
  const { rs } = run;
  const four = rs.drawStack?.bluff;
  if (four) {
    const n = rs.drawStack!.count;
    rs.drawStack = null;
    if (four.lied) {
      // Caught: the bluffer draws, and the challenger plays on as normal.
      drawCards(run, four.seat, n);
      rs.called = { caller: seat, claimer: four.seat, lied: true, drew: n };
      run.log.push(`${seat} caught ${four.seat}: ${four.seat} draws ${n}`);
      return startTurn(run);
    }
    drawCards(run, seat, n + 2);
    rs.called = { caller: seat, claimer: four.seat, lied: false, drew: n + 2 };
    run.log.push(`${four.seat} played it fairly: ${seat} draws ${n + 2}`);
    return advance(run, seat);
  }
  // Liar's: turn the card up for everyone.
  const claim = rs.claim!;
  const pile = { zone: p.playTo };
  const at = (run.state.zones[p.playTo]?.cards.length ?? 1) - 1;
  emit(run, { type: 'flip', zone: pile, cards: { at: [at] } });
  rs.challenger = seat;
  if (claim.honest) {
    drawCards(run, seat, 2);
    rs.called = { caller: seat, claimer: claim.seat, lied: false, drew: 2, card: claim.cards[0] };
    return liarStand(run, p, true);
  }
  emit(run, { type: 'move', from: pile, to: { zone: handZone(run.def), seat: claim.seat }, cards: { ids: claim.cards }, faceUp: false });
  drawCards(run, claim.seat, 2);
  rs.called = { caller: seat, claimer: claim.seat, lied: true, drew: 2, card: claim.cards[0] };
  rs.claim = null;
  rs.phase = 'play';
  advance(run, claim.seat);
}

/** Liar's: the face-down card stands (uncalled, or truly matching): it turns up and is played, with its effects. */
function liarStand(run: Run, p: PlayOrDraw, shown = false) {
  const { rs } = run;
  const claim = rs.claim!;
  const seat = claim.seat;
  const pile = { zone: p.playTo };
  const cards = cardsAt(run.state, pile);
  if (!shown) emit(run, { type: 'flip', zone: pile, cards: { at: [cards.length - 1] } });
  Object.assign(rs, { claim: null, passes: [], phase: 'play', autoPasses: 0 });
  const played = claim.cards.map(face);
  fire(run, 'played', { self: seat, owner: null, target: pile, played, targetBefore: cards.slice(0, -1), led: null }, p.playTo);
  rs.chosenSuit = null;
  const hand = { zone: handZone(run.def), seat };
  if (!cardsAt(run.state, hand).length) fire(run, 'zoneEmpty', { self: seat, owner: seat, played }, hand.zone);
  if (settleRound(run)) return;
  advance(run, seat);
}

// ---- judge (fill-in-the-blank party game): prompt → secret submissions → anonymous reveal → judge's pick → next judge ----

/** The judge pattern's fixed table zones. */
const J = { answers: 'answers', prompts: 'prompts', prompt: 'prompt', sub: 'submitted', usedA: 'usedAnswers', usedP: 'usedPrompts' };
/** Answer cards in every hand at the start of a round. */
export const HAND_SIZE = 7;
/** The pretend player's id in scores and results. */
export const RANDO = 'rando';
/** Default time to submit, and for the judge (or the voters) to pick, when the room has no turn timer. */
export const SUBMIT_SECONDS = 90;
export const JUDGE_SECONDS = 60;

type Judge = NonNullable<RulesState['judge']>;

const judgeView = ({ rando: _rando, subs, votes, ...j }: Judge): NonNullable<RulesView['judge']> => ({ ...j, submitted: Object.keys(subs), voted: Object.keys(votes) });

/** Blanks on a prompt card (the def's text deck says); 1 for anything else. */
const blanksOf = (def: GameDef, id: CardId) => (def.deck.base === 'text' ? (def.deck.prompts[parseTextCard(id)?.n ?? -1] ?? 1) : 1);
const slots = (state: GameState, ref: ZoneRef) => state.zones[zoneKey(ref)]?.cards ?? [];

/** Who must submit this round: everyone but the judge (everyone when voting), plus Rando. */
const submitters = (state: GameState, j: Judge) => [...turnOrder(state).filter((s) => j.vote || s !== j.judge), ...(j.rando ? [RANDO] : [])];
const ownerOf = (j: Judge, group: number) => Object.keys(j.subs).find((s) => j.subs[s]![0] === j.groups![group]![0])!;

function judgeAllowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const j = rs.judge!;
  if (!turnOrder(state).includes(seat)) return [];
  if (rs.phase === 'play') return (j.vote || seat !== j.judge) && !j.subs[seat] ? [{ type: 'submit' }] : [];
  if (rs.phase === 'window') return (j.vote ? j.votes[seat] === undefined : seat === j.judge) ? [{ type: 'pick' }] : [];
  return [];
}

function startJudge(run: Run, p: Extract<Pattern, { pattern: 'judge' }>) {
  const order = turnOrder(run.state);
  const players = [...order, ...(p.rando ? [RANDO] : [])];
  run.rs.judge = {
    vote: p.vote, target: p.target, rando: p.rando, judge: order[0] ?? null, prompt: null, blanks: 1,
    subs: {}, votes: {}, groups: null, scores: Object.fromEntries(players.map((s) => [s, 0])), last: null,
  };
  const card = slots(run.state, { zone: J.prompt }).at(-1);
  if (card) openRound(run, card.id);
  if (order[0]) turnTo(run, order[0]);
}

/** A prompt is up: submissions open; Rando plays the top answer card(s) blind. */
function openRound(run: Run, prompt: CardId) {
  const j = run.rs.judge!;
  Object.assign(j, { prompt, blanks: blanksOf(run.def, prompt), subs: {}, votes: {}, groups: null });
  run.rs.phase = 'play';
  const deck = slots(run.state, { zone: J.answers });
  if (j.rando && deck.length >= j.blanks) {
    j.subs[RANDO] = deck.slice(-j.blanks).reverse().map((c) => c.id);
    moveCards(run, { zone: J.answers }, { zone: J.sub }, j.blanks, false);
  }
}

/** Cards leave the hand face down, moved by the system (nobody may move into `submitted` themselves). */
function submitCards(run: Run, seat: string, ids: CardId[]) {
  run.rs.judge!.subs[seat] = ids;
  const hand = slots(run.state, { zone: 'hand', seat });
  // By position: the system may not name cards it can't see (engine pick rule).
  emit(run, { type: 'move', from: { zone: 'hand', seat }, to: { zone: J.sub }, cards: { at: ids.map((id) => hand.findIndex((c) => c.id === id)) }, faceUp: false });
  allIn(run);
}

/** Everyone has submitted: shuffle the pile so positions no longer tell who played what; judgeEvent then reveals it. */
function allIn(run: Run) {
  const j = run.rs.judge!;
  if (run.rs.phase !== 'play' || !submitters(run.state, j).every((s) => j.subs[s])) return;
  run.rs.phase = 'idle'; // until the shuffle comes back
  emit(run, { type: 'shuffle', zone: { zone: J.sub } });
}

function judgeEvent(run: Run, e: Event) {
  const { rs } = run;
  const j = rs.judge!;
  if (e.kind === 'turn' && rs.turnTarget && e.seat === rs.turnTarget) rs.turnTarget = null;
  if (e.kind === 'seatRemoved') allIn(run); // the last missing player left
  if (e.kind === 'moved' && e.actor === null && e.to.zone === J.prompt && e.cards.length) openRound(run, e.cards.at(-1)!.id);
  if (e.kind === 'shuffled' && e.zone.zone === J.sub && rs.phase === 'idle' && j.prompt) {
    // Groups in shuffled order: anonymous for everyone; only the server keeps the owners (subs).
    const at = new Map(e.cards.map((c, i) => [c.id, i]));
    j.groups = Object.values(j.subs).sort((a, b) => at.get(a[0]!)! - at.get(b[0]!)!);
    emit(run, { type: 'reveal', zone: { zone: J.sub } });
    rs.phase = 'window';
  }
}

/** Voting: the most-voted submission(s) score. Nobody voted: nobody scores. */
function tally(run: Run) {
  const j = run.rs.judge!;
  const n = j.groups!.map((_, g) => Object.values(j.votes).filter((v) => v === g).length);
  const best = Math.max(...n);
  award(run, best ? n.flatMap((k, g) => (k === best ? [ownerOf(j, g)] : [])) : []);
}

/** Owners of the winning submissions score a point; reaching the target ends the game, else the next judge's round. */
function award(run: Run, owners: string[]) {
  const { rs } = run;
  const j = rs.judge!;
  for (const s of owners) j.scores[s] = (j.scores[s] ?? 0) + 1;
  j.last = { prompt: j.prompt!, winners: owners.map((seat) => ({ seat, cards: j.subs[seat]! })) };
  run.log.push(owners.length ? `round ${rs.round}: ${owners.join(', ')} scored` : `round ${rs.round}: no votes`);
  if (owners.some((s) => j.scores[s]! >= j.target)) {
    const top = Math.max(...Object.values(j.scores));
    rs.gameWinners = rs.winners = Object.keys(j.scores).filter((s) => j.scores[s] === top);
    rs.phase = 'over';
    run.log.push(`winner: ${rs.winners.join(', ')}`);
    emit(run, { type: 'end' });
    return;
  }
  nextJudgeRound(run);
}

/** Clear the table, refill hands to HAND_SIZE (reshuffling used answers when the deck runs low), next prompt, next judge. */
function nextJudgeRound(run: Run) {
  const { rs } = run;
  const j = rs.judge!;
  const order = turnOrder(run.state);
  moveCards(run, { zone: J.sub }, { zone: J.usedA }, 'all', false);
  moveCards(run, { zone: J.prompt }, { zone: J.usedP }, 'all', false);
  const need = order.map((seat) => [seat, Math.max(0, HAND_SIZE - slots(run.state, { zone: 'hand', seat }).length)] as const);
  if (slots(run.state, { zone: J.answers }).length < need.reduce((t, [, n]) => t + n, 0) + (j.rando ? 2 : 0)) {
    moveCards(run, { zone: J.usedA }, { zone: J.answers }, 'all', false);
    emit(run, { type: 'shuffle', zone: { zone: J.answers } });
  }
  for (const [seat, n] of need) if (n) moveCards(run, { zone: J.answers }, { zone: 'hand', seat }, n, false);
  if (!slots(run.state, { zone: J.prompts }).length) {
    moveCards(run, { zone: J.usedP }, { zone: J.prompts }, 'all', false);
    emit(run, { type: 'shuffle', zone: { zone: J.prompts } });
  }
  Object.assign(j, { prompt: null, groups: null, subs: {}, votes: {}, judge: stepSeat(run.state, rs, j.judge ?? order[0]!, 1) });
  rs.round += 1;
  rs.phase = 'idle';
  moveCards(run, { zone: J.prompts }, { zone: J.prompt }, 1, true); // judgeEvent opens the round when it lands
  turnTo(run, j.judge!);
}

/** Time ran out. Submitting: late players play their top card(s). Judging: the first (randomly placed) submission wins; voting: the votes so far count. */
function judgeTimeout(run: Run) {
  const { rs, state } = run;
  const j = rs.judge!;
  if (rs.phase === 'window') {
    if (j.vote) return tally(run);
    run.log.push('time ran out: the first card wins');
    return award(run, [ownerOf(j, 0)]);
  }
  const late = submitters(state, j).filter((s) => !j.subs[s] && s !== RANDO);
  run.log.push(`time ran out: cards played for ${late.join(', ')}`);
  for (const seat of late) {
    const ids = slots(run.state, { zone: 'hand', seat }).slice(-j.blanks).reverse().map((c) => c.id);
    if (ids.length === j.blanks) submitCards(run, seat, ids);
  }
  if (rs.phase !== 'play') return;
  // Someone had too few cards: go on with what is in.
  if (!Object.keys(j.subs).length) return nextJudgeRound(run);
  rs.phase = 'idle';
  emit(run, { type: 'shuffle', zone: { zone: J.sub } });
}

// ---- spin (Truth or Dare): spin → the server's random picks asker (neck) and answerer (base) → truth or dare → the asker's 5 options → done ----

/** The spin pattern's fixed table zones. Truths are the text deck's prompts, dares its answers. */
const S = { dares: 'dares', truths: 'truths', usedDares: 'usedDares', usedTruths: 'usedTruths', prompt: 'prompt' };
/** Options the asker gets, and how many times a round they may swap them for new ones. */
export const OPTIONS = 5;
export const REDRAWS = 2;
/** Cards a spin's shuffle needs: their relative ranks are the random numbers (see spinResult). */
const SPIN_CARDS = 16;

type Spin = NonNullable<RulesState['spin']>;

function spinAllowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.spin!;
  const a: Allowed[] = [];
  if (t.step === 'spin' && (seat === state.turn || isGm(state, seat))) a.push({ type: 'spin' });
  if (t.step === 'choose' && seat === t.answerer) a.push({ type: 'choose' });
  if (t.step === 'pick' && seat === t.asker) a.push({ type: 'ask' }, ...(t.redraws < REDRAWS ? [{ type: 'redraw' as const }] : []));
  if (t.step === 'perform' && seat === t.asker) a.push({ type: 'done' });
  // Pass: the answerer, or the asker for them (one phone passed around).
  if ((t.step === 'perform' || t.step === 'pick') && (seat === t.answerer || seat === t.asker)) a.push({ type: 'pass' });
  return a;
}

function startSpin(run: Run) {
  const order = turnOrder(run.state);
  run.rs.phase = 'play';
  run.rs.spin = { step: 'spin', asker: null, answerer: null, angle: 0, spins: 0, dare: null, prompt: null, redraws: 0, passes: {} };
  if (order[0]) turnTo(run, order[0]);
}

/** Relative rank of card i among cards 0..i of a uniformly shuffled pile: uniform on 0..i, independent for each i (Lehmer code). */
const rankAt = (ids: string[], i: number) => ids.slice(0, i).filter((x) => x < ids[i]!).length;

/**
 * Where the bottle stops, from a crypto-shuffled pile of at least SPIN_CARDS cards: the neck lands near seat k
 * (uniform), off-centre by up to 35% of a seat's slice (never exactly centred), so the base's nearest seat is always one
 * player, never the asker. Seats sit evenly around the circle in turn order, seat 0 at the top, clockwise. Odd counts:
 * the base falls between two seats and the nearer one answers.
 */
export function spinResult(shuffled: string[], n: number): { asker: number; answerer: number; angle: number } {
  const k = rankAt(shuffled, n - 1);
  const off = ((rankAt(shuffled, SPIN_CARDS - 1) + 0.5) / SPIN_CARDS - 0.5) * 0.7;
  const slice = 360 / n;
  const base = (k + off + n / 2) % n; // where the base points, in seats
  const answerer = Math.round(base) % n;
  return { asker: k, answerer: answerer === k ? (k + 1) % n : answerer, angle: (k + off) * slice };
}

/** Refill a short pile from its used pile (shuffled). */
function refill(run: Run, pile: string, used: string, need: number) {
  if (slots(run.state, { zone: pile }).length >= need) return;
  moveCards(run, { zone: used }, { zone: pile }, 'all', false);
  emit(run, { type: 'shuffle', zone: { zone: pile } });
}

const optionsPile = (t: Spin): [string, string] => (t.dare ? [S.dares, S.usedDares] : [S.truths, S.usedTruths]);

/** Deal the asker 5 options face down (only their phone sees them). */
function dealOptions(run: Run) {
  const t = run.rs.spin!;
  const [pile, used] = optionsPile(t);
  refill(run, pile, used, OPTIONS);
  moveCards(run, { zone: pile }, { zone: 'hand', seat: t.asker! }, OPTIONS, false);
}

/** Clear the round: options and prompt to the used pile; the asker spins next. */
function nextSpin(run: Run) {
  const t = run.rs.spin!;
  if (t.dare !== null) {
    const used = optionsPile(t)[1];
    moveCards(run, { zone: 'hand', seat: t.asker! }, { zone: used }, 'all', false);
    moveCards(run, { zone: S.prompt }, { zone: used }, 'all', false);
  }
  Object.assign(t, { step: 'spin', dare: null, prompt: null, redraws: 0 });
  run.rs.round += 1;
  if (t.asker) turnTo(run, t.asker);
}

/** Why the spin pattern refuses this intent, or null once applied. allowedIntents has already checked who and when. */
function spinIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.spin!;
  switch (ri.type) {
    case 'spin':
      if (turnOrder(run.state).length < 2) return 'needs 2 players';
      t.step = 'spinning'; // spinEvent finishes it when the shuffle comes back
      refill(run, S.truths, S.usedTruths, SPIN_CARDS);
      emit(run, { type: 'shuffle', zone: { zone: S.truths } });
      return null;
    case 'choose':
      Object.assign(t, { step: 'pick', dare: ri.dare });
      run.log.push(`${t.answerer} chose ${ri.dare ? 'dare' : 'truth'}`);
      dealOptions(run);
      turnTo(run, t.asker!);
      return null;
    case 'redraw':
      t.redraws += 1;
      moveCards(run, { zone: 'hand', seat }, { zone: optionsPile(t)[1] }, 'all', false);
      dealOptions(run);
      return null;
    case 'ask': {
      const at = slots(run.state, { zone: 'hand', seat }).findIndex((c) => c.id === ri.card);
      if (at < 0) return 'pick one of your options';
      // By position: the system may not name cards it can't see (engine pick rule).
      emit(run, { type: 'move', from: { zone: 'hand', seat }, to: { zone: S.prompt }, cards: { at: [at] }, faceUp: true });
      Object.assign(t, { step: 'perform', prompt: ri.card });
      return null;
    }
    case 'done':
      nextSpin(run);
      return null;
    case 'pass': {
      const who = t.answerer!;
      t.passes[who] = (t.passes[who] ?? 0) + 1;
      run.log.push(`${who} passed`);
      nextSpin(run);
      return null;
    }
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function spinEvent(run: Run, e: Event) {
  const { rs } = run;
  const t = rs.spin!;
  if (e.kind === 'turn' && rs.turnTarget && e.seat === rs.turnTarget) rs.turnTarget = null;
  if (e.kind === 'shuffled' && e.zone.zone === S.truths && t.step === 'spinning') {
    const order = turnOrder(run.state);
    const r = spinResult(e.cards.map((c) => c.id), order.length);
    Object.assign(t, { step: 'choose', asker: order[r.asker]!, answerer: order[r.answerer]!, angle: r.angle, spins: t.spins + 1 });
    turnTo(run, t.answerer!);
  }
  // Someone in this round left: their cards are gone with them or go back; spin again.
  if (e.kind === 'seatRemoved' && t.step !== 'spin' && (e.seat === t.asker || e.seat === t.answerer)) {
    if (t.dare !== null) {
      const used = optionsPile(t)[1];
      if (e.seat !== t.asker) moveCards(run, { zone: 'hand', seat: t.asker! }, { zone: used }, 'all', false);
      moveCards(run, { zone: S.prompt }, { zone: used }, 'all', false);
    }
    Object.assign(t, { step: 'spin', dare: null, prompt: null, redraws: 0, asker: null, answerer: null });
    const first = turnOrder(run.state)[0];
    if (first) turnTo(run, first);
  }
}

// ---- nhie (Never Have I Ever): the asker's 5 secret options → ask one → everyone answers → reveal → next player asks ----

/** The nhie pattern's fixed table zones. `box` keeps the deck's unused answer card. */
const N = { box: 'box', questions: 'questions', used: 'used', prompt: 'prompt' };

type Nhie = NonNullable<RulesState['nhie']>;

const nhieView = ({ answers, ...t }: Nhie): NonNullable<RulesView['nhie']> => ({ ...t, answered: Object.keys(answers) });

function nhieAllowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.nhie!;
  if (!turnOrder(state).includes(seat)) return [];
  if (t.step === 'pick') return seat === t.asker ? [{ type: 'ask' }] : [];
  return t.answers[seat] === undefined ? [{ type: 'answer' }] : [];
}

/** `seat` asks next: deal them 5 options face down (only their phone sees them). */
function nhieTurn(run: Run, seat: SeatId) {
  Object.assign(run.rs.nhie!, { step: 'pick', asker: seat, prompt: null, answers: {} });
  refill(run, N.questions, N.used, OPTIONS);
  moveCards(run, { zone: N.questions }, { zone: 'hand', seat }, OPTIONS, false);
  turnTo(run, seat);
}

function startNhie(run: Run) {
  const first = turnOrder(run.state)[0];
  run.rs.phase = 'play';
  run.rs.nhie = { step: 'pick', asker: first ?? null, prompt: null, answers: {}, last: null, haves: {} };
  if (first) nhieTurn(run, first);
}

/** Everyone still in has answered: show all answers, then the next player in the circle asks. */
function nhieAllIn(run: Run) {
  const t = run.rs.nhie!;
  const order = turnOrder(run.state);
  if (t.step !== 'answer' || !order.every((s) => t.answers[s] !== undefined)) return;
  t.last = { asker: t.asker!, prompt: t.prompt!, answers: t.answers };
  for (const [s, yes] of Object.entries(t.answers)) if (yes) t.haves[s] = (t.haves[s] ?? 0) + 1;
  moveCards(run, { zone: N.prompt }, { zone: N.used }, 'all', false);
  run.rs.round += 1;
  const next = order[(order.indexOf(t.asker!) + 1) % order.length];
  if (next) nhieTurn(run, next);
}

function nhieIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const t = run.rs.nhie!;
  switch (ri.type) {
    case 'ask': {
      const at = slots(run.state, { zone: 'hand', seat }).findIndex((c) => c.id === ri.card);
      if (at < 0) return 'pick one of your options';
      // By position: the system may not name cards it can't see (engine pick rule).
      emit(run, { type: 'move', from: { zone: 'hand', seat }, to: { zone: N.prompt }, cards: { at: [at] }, faceUp: true });
      moveCards(run, { zone: 'hand', seat }, { zone: N.used }, 'all', false);
      Object.assign(t, { step: 'answer', prompt: ri.card, answers: {} });
      return null;
    }
    case 'answer':
      t.answers[seat] = ri.yes;
      nhieAllIn(run);
      return null;
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function nhieEvent(run: Run, e: Event) {
  const { rs } = run;
  const t = rs.nhie!;
  if (e.kind === 'turn' && rs.turnTarget && e.seat === rs.turnTarget) rs.turnTarget = null;
  if (e.kind !== 'seatRemoved') return;
  delete t.answers[e.seat];
  // The asker left mid-pick (their options went with them): the first player asks instead.
  if (t.step === 'pick' && e.seat === t.asker) {
    const first = turnOrder(run.state)[0];
    if (first) nhieTurn(run, first);
  } else nhieAllIn(run);
}

// ---- mafia: secret roles → night (mafia kill, police suspect, doctors save) → day (everyone votes one out) → … until a side wins ----

/** The mafia pattern's one zone: its shuffle is the random role deal. */
const M = { deck: 'deck' };

type Mafia = NonNullable<RulesState['mafia']>;

const ROLE_ORDER: MafiaRole[] = ['mafia', 'police', 'doctor', 'civilian'];

function mafiaAllowed(rs: RulesState, seat: SeatId): Allowed[] {
  const m = rs.mafia!;
  if (m.step === 'over' || !m.alive.includes(seat)) return [];
  if (m.step === 'night' && (m.roles[seat] ?? 'civilian') === 'civilian') return [];
  return [{ type: 'target' }];
}

/** Role counts for `n` players: at least 1 mafia, fewer mafia than everyone else, the rest civilians. */
export function mafiaCounts(n: number, want: { mafia: number; police: number; doctor: number }): Mafia['counts'] {
  const mafia = Math.max(1, Math.min(want.mafia, Math.floor((n - 1) / 2)));
  const police = Math.max(0, Math.min(want.police, n - mafia));
  const doctor = Math.max(0, Math.min(want.doctor, n - mafia - police));
  return { mafia, police, doctor, civilian: n - mafia - police - doctor };
}

function startMafia(run: Run, p: Extract<Pattern, { pattern: 'mafia' }>) {
  const order = turnOrder(run.state);
  const counts = mafiaCounts(order.length, p);
  if (counts.mafia !== p.mafia || counts.police !== p.police || counts.doctor !== p.doctor)
    run.log.push(`roles adjusted for ${order.length} players: ${counts.mafia} mafia, ${counts.police} police, ${counts.doctor} doctor`);
  run.rs.phase = 'play';
  run.rs.mafia = {
    step: 'night', night: 1, counts, roles: {}, alive: order, picks: {}, votes: {}, revote: [], checks: {},
    lastNight: null, lastVote: null, dead: [], winner: null,
  };
  emit(run, { type: 'shuffle', zone: { zone: M.deck } }); // mafiaEvent deals the roles from it
}

/** Seats with the most votes. */
function topVoted(votes: Record<SeatId, SeatId>): SeatId[] {
  const n: Record<SeatId, number> = {};
  for (const t of Object.values(votes)) n[t] = (n[t] ?? 0) + 1;
  const max = Math.max(0, ...Object.values(n));
  return Object.keys(n).filter((s) => n[s] === max);
}

function mafiaOut(m: Mafia, seat: SeatId, how: Mafia['dead'][number]['how']) {
  m.alive = m.alive.filter((s) => s !== seat);
  m.dead.push({ seat, role: m.roles[seat] ?? 'civilian', how });
  for (const k of [m.picks, m.votes]) for (const [s, t] of Object.entries(k)) if (s === seat || t === seat) delete k[s];
}

/** No mafia left: the town wins. One or no one left besides the mafia: the mafia win. */
function mafiaWon(run: Run): boolean {
  const m = run.rs.mafia!;
  const mafia = m.alive.filter((s) => m.roles[s] === 'mafia').length;
  const winner = mafia === 0 ? 'town' : m.alive.length - mafia <= 1 ? 'mafia' : null;
  if (!winner) return false;
  Object.assign(m, { step: 'over', winner, picks: {}, votes: {} });
  run.rs.phase = 'over';
  run.rs.winners = run.rs.gameWinners = Object.keys(m.roles).filter((s) => (m.roles[s] === 'mafia') === (winner === 'mafia'));
  run.log.push(winner === 'town' ? 'every mafia member is out: the town wins' : 'the mafia have taken over: the mafia win');
  emit(run, { type: 'end' });
  return true;
}

/**
 * Every night role has picked. Each team (mafia, police, doctors) must land on one player: most picks, and a tied top
 * sends that team to pick again. Then the mafia's choice dies unless it is the doctors' choice; the police learn theirs.
 */
function mafiaNight(run: Run) {
  const m = run.rs.mafia!;
  if (m.step !== 'night' || !Object.keys(m.roles).length) return;
  const acting = m.alive.filter((s) => m.roles[s] !== 'civilian');
  if (!acting.every((s) => m.picks[s])) return;
  const by = (role: MafiaRole) => acting.filter((s) => m.roles[s] === role);
  const choice: Partial<Record<MafiaRole, SeatId>> = {};
  m.revote = [];
  for (const role of ['mafia', 'police', 'doctor'] as const) {
    const team = by(role);
    if (!team.length) continue;
    const top = topVoted(Object.fromEntries(team.map((s) => [s, m.picks[s]!])));
    if (top.length === 1) choice[role] = top[0];
    else {
      m.revote.push(role);
      for (const s of team) delete m.picks[s];
    }
  }
  if (m.revote.length) return;
  const attacked = choice.mafia ?? null;
  const saved = !!attacked && choice.doctor === attacked;
  const suspect = choice.police;
  if (suspect) for (const s of by('police')) (m.checks[s] ??= []).push({ seat: suspect, mafia: m.roles[suspect] === 'mafia' });
  m.lastNight = { attacked, saved, policeRight: suspect ? m.roles[suspect] === 'mafia' : null };
  Object.assign(m, { picks: {}, lastVote: null });
  if (attacked && !saved) mafiaOut(m, attacked, 'killed');
  if (mafiaWon(run)) return;
  m.step = 'day';
}

/** Everyone still in has voted: the most votes goes out, then night falls. A tied top: everyone votes again. */
function mafiaDay(run: Run) {
  const m = run.rs.mafia!;
  if (m.step !== 'day' || !m.alive.every((s) => m.votes[s])) return;
  const top = topVoted(m.votes);
  const out = top.length === 1 ? top[0]! : null;
  m.lastVote = { out, votes: m.votes };
  m.votes = {};
  if (!out) return;
  mafiaOut(m, out, 'voted');
  if (mafiaWon(run)) return;
  Object.assign(m, { step: 'night', night: m.night + 1, lastNight: null });
  run.rs.round = m.night;
}

function mafiaIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const m = run.rs.mafia!;
  if (ri.type !== 'target') return `you can't ${ri.type} in this game`;
  if (!m.alive.includes(ri.seat)) return 'pick a player who is still in';
  if (m.step === 'day') {
    if (ri.seat === seat) return "you can't vote for yourself";
    m.votes[seat] = ri.seat;
    mafiaDay(run);
    return null;
  }
  const role = m.roles[seat];
  if (role === 'mafia' && m.roles[ri.seat] === 'mafia') return 'pick someone who is not mafia';
  if (role === 'police' && ri.seat === seat) return 'suspect someone else';
  m.picks[seat] = ri.seat;
  mafiaNight(run);
  return null;
}

function mafiaEvent(run: Run, e: Event) {
  const m = run.rs.mafia!;
  if (e.kind === 'shuffled' && e.zone.zone === M.deck && !Object.keys(m.roles).length) {
    // The crypto shuffle's order of answer cards A0…A(n-1) is a uniformly random seating of the roles.
    const order = turnOrder(run.state);
    const perm = e.cards.map((c) => parseTextCard(c.id)).filter((t) => t?.kind === 'A' && t.n < order.length).map((t) => t!.n);
    const roles = ROLE_ORDER.flatMap((r) => Array<MafiaRole>(m.counts[r]).fill(r));
    perm.forEach((seatAt, i) => (m.roles[order[seatAt]!] = roles[i] ?? 'civilian'));
  }
  if (e.kind === 'seatRemoved' && m.step !== 'over' && m.alive.includes(e.seat)) {
    mafiaOut(m, e.seat, 'left');
    if (mafiaWon(run)) return;
    mafiaNight(run);
    mafiaDay(run);
  }
}

/** Public part, plus each seat's own secret (the engine sends every phone only its own). */
function mafiaView({ roles, picks, votes, revote, checks, ...m }: Mafia): Pick<RulesView, 'mafia' | 'secret'> {
  const secret: NonNullable<RulesView['secret']> = {};
  for (const [s, role] of Object.entries(roles)) {
    const team = role === 'civilian' ? [] : Object.keys(roles).filter((x) => x !== s && roles[x] === role);
    const mine = m.step === 'night' ? Object.fromEntries([s, ...team].filter((x) => picks[x]).map((x) => [x, picks[x]!])) : votes[s] ? { [s]: votes[s] } : {};
    secret[s] = { role, team, picks: mine, checks: checks[s] ?? [], revote: revote.includes(role) };
  }
  return {
    mafia: { ...m, voted: m.step === 'day' ? Object.keys(votes) : [], roles: m.step === 'over' ? roles : null },
    secret,
  };
}

// ---- housie (tambola): the app is the host's helper. Random tickets, numbers drawn for the host to call out, claims checked. ----

/** The housie pattern's zones: the 90 numbers still in the bag, and those drawn. Neither shows any faces. */
const H = { bag: 'bag', called: 'called' };
type Housie = NonNullable<RulesState['housie']>;
type PrizeName = Housie['prizes'][number]['prize'];
const PRIZES: PrizeName[] = ['line1', 'line2', 'line3', 'corners', 'full1', 'full2', 'full3'];

/** Small seeded generator (mulberry32): tickets from the crypto-shuffled bag, so every client replays the same. */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const fnv = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const shuffled = <T>(xs: T[], rand: () => number) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/**
 * A standard ticket: 3×9, 15 numbers, 5 a row, every column 1–3 numbers (column c: 1–9, 10–19, …, 80–90), ascending
 * down each column. Columns are placed most-filled first onto the emptiest rows, so the rows always end at 5 each.
 */
export function housieTicket(rand: () => number): number[][] {
  const counts = Array<number>(9).fill(1);
  for (let extra = 6; extra > 0; ) {
    const c = Math.floor(rand() * 9);
    if (counts[c]! < 3) counts[c]!++, extra--;
  }
  const grid = [0, 1, 2].map(() => Array<number>(9).fill(0));
  const load = [0, 0, 0];
  const cols = shuffled([...counts.keys()], rand).sort((a, b) => counts[b]! - counts[a]!);
  for (const c of cols) {
    const rows = shuffled([0, 1, 2], rand).sort((a, b) => load[a]! - load[b]!).slice(0, counts[c]).sort();
    const lo = c === 0 ? 1 : c * 10;
    const hi = c === 8 ? 90 : c * 10 + 9;
    const nums = shuffled(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), rand).slice(0, rows.length).sort((a, b) => a - b);
    rows.forEach((r, i) => ((grid[r]![c] = nums[i]!), load[r]!++));
  }
  return grid;
}

/** The numbers a prize needs: a row's 5, the first and last of the top and bottom rows, or all 15. */
export function prizeNumbers(ticket: number[][], prize: PrizeName): number[] {
  const row = (r: number) => ticket[r]!.filter((n) => n > 0);
  if (prize === 'line1' || prize === 'line2' || prize === 'line3') return row(Number(prize.at(-1)) - 1);
  if (prize === 'corners') return [row(0)[0]!, row(0).at(-1)!, row(2)[0]!, row(2).at(-1)!];
  return ticket.flat().filter((n) => n > 0);
}

function housieAllowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const h = rs.housie!;
  if (h.over) return [];
  const a: Allowed[] = [];
  if (isGm(state, seat)) a.push({ type: 'call' }, { type: 'check' });
  if (h.tickets[seat]) a.push({ type: 'mark' });
  return a;
}

function startHousie(run: Run) {
  const { state } = run;
  const rand = mulberry(fnv(slots(state, { zone: H.bag }).map((c) => c.id).join()));
  const tickets = Object.fromEntries(turnOrder(state).map((s) => [s, housieTicket(rand)]));
  run.rs.phase = 'play';
  run.rs.housie = {
    host: state.seats.find((s) => s.role === 'gm')?.id ?? null, tickets, marks: {}, called: [],
    prizes: PRIZES.map((prize) => ({ prize, winner: null })), check: null, over: false,
  };
  emit(run, { type: 'shuffle', zone: { zone: H.bag } }); // a fresh order for the draws, unrelated to the tickets
}

function housieIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const h = run.rs.housie!;
  switch (ri.type) {
    case 'call': {
      const top = slots(run.state, { zone: H.bag }).at(-1);
      if (!top) return 'all 90 numbers are out';
      h.called.push(parseTextCard(top.id)!.n + 1);
      moveCards(run, { zone: H.bag }, { zone: H.called }, 1, false);
      return null;
    }
    case 'mark': {
      if (!h.tickets[seat]!.flat().includes(ri.n)) return 'that number is not on your ticket';
      const m = (h.marks[seat] ??= []);
      h.marks[seat] = m.includes(ri.n) ? m.filter((x) => x !== ri.n) : [...m, ri.n];
      return null;
    }
    case 'check': {
      const ticket = h.tickets[ri.seat];
      if (!ticket) return 'that player has no ticket';
      const open = h.prizes.find((p) => (ri.prize === 'full' ? p.prize.startsWith('full') : p.prize === ri.prize) && !p.winner);
      if (!open) return ri.prize === 'full' ? 'all three full houses are won' : 'that prize is already won';
      const need = prizeNumbers(ticket, open.prize);
      const ok = need.every((n) => h.called.includes(n));
      h.check = { seat: ri.seat, prize: open.prize, ok, ticket, need };
      if (!ok) return null;
      open.winner = ri.seat;
      run.log.push(`${ri.seat} won ${open.prize}`);
      if (h.prizes.every((p) => p.winner)) {
        h.over = true;
        run.rs.phase = 'over';
        run.rs.winners = run.rs.gameWinners = [...new Set(h.prizes.map((p) => p.winner!))];
        emit(run, { type: 'end' });
      }
      return null;
    }
    default:
      return `you can't ${ri.type} in this game`;
  }
}

function housieView({ tickets, marks, called, ...h }: Housie): Pick<RulesView, 'housie' | 'tickets'> {
  const mine: NonNullable<RulesView['tickets']> = {};
  for (const [s, ticket] of Object.entries(tickets)) mine[s] = { ticket, marks: marks[s] ?? [] };
  if (h.host) mine[h.host] = { ...(mine[h.host] ?? { ticket: null, marks: [] }), called };
  return { housie: { ...h, count: called.length }, tickets: mine };
}
