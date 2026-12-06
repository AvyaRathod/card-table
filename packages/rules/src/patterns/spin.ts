import { type Event, type GameState, type RulesIntent, type SeatId } from '@cardtable/schema';
import { face } from '../cards';
import { type RulesState, type Run, emit, moveCards, turnOrder, isGm, slots, refill } from '../eval';
import { type PartyPattern, NO_CLOCK, type Allowed } from './contract';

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
  if (order[0]) run.giveTurn(order[0]);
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
  if (t.asker) run.giveTurn(t.asker);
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
      run.giveTurn(t.asker!);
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
    run.giveTurn(t.answerer!);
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
    if (first) run.giveTurn(first);
  }
}

export const spin: PartyPattern<'spin'> = {
  name: 'spin',
  zones: Object.values(S),
  owns: (rs) => !!rs.spin,
  moveHint: 'use the buttons',
  start: (run) => startSpin(run),
  allowed: spinAllowed,
  event: spinEvent,
  intent: spinIntent,
  view: (rs) => ({ spin: rs.spin! }),
  deadline: () => NO_CLOCK,
  timeout: () => {},
};
