import { type Event, type GameState, type RulesIntent, type RulesView, type SeatId } from '@cardtable/schema';
import { face } from '../cards';
import { type RulesState, type Run, emit, moveCards, turnOrder, slots, refill } from '../eval';
import { OPTIONS } from './spin';
import { type PartyPattern, NO_CLOCK, type Allowed } from './contract';

// ---- nhie (Never Have I Ever): the asker's 5 secret options → ask one → everyone answers → reveal → next player asks ----

/** The nhie pattern's fixed table zones. `box` keeps the deck's unused answer card. */
const N = { box: 'box', questions: 'questions', used: 'used', prompt: 'prompt' };

type Nhie = NonNullable<RulesState['nhie']>;

const nhieView = ({ answers, ...t }: Nhie): NonNullable<RulesView['nhie']> => ({ ...t, answered: Object.keys(answers) });

function nhieAllowed(state: GameState, rs: RulesState, seat: SeatId): Allowed[] {
  const t = rs.nhie!;
  if (!turnOrder(state).includes(seat)) return [];
  if (t.step === 'pick') return seat === t.asker ? [{ type: 'ask' }] : [];
  // Until the last one is in, an answer can be changed (a mis-tap).
  return [{ type: 'answer' }];
}

/** `seat` asks next: deal them 5 options face down (only their phone sees them). */
function nhieTurn(run: Run, seat: SeatId) {
  Object.assign(run.rs.nhie!, { step: 'pick', asker: seat, prompt: null, answers: {} });
  refill(run, N.questions, N.used, OPTIONS);
  moveCards(run, { zone: N.questions }, { zone: 'hand', seat }, OPTIONS, false);
  run.giveTurn(seat);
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

export const nhie: PartyPattern<'nhie'> = {
  name: 'nhie',
  zones: Object.values(N),
  owns: (rs) => !!rs.nhie,
  moveHint: 'use the buttons',
  start: (run) => startNhie(run),
  allowed: nhieAllowed,
  event: nhieEvent,
  intent: nhieIntent,
  view: (rs) => ({ nhie: nhieView(rs.nhie!) }),
  deadline: () => NO_CLOCK,
  timeout: () => {},
};
