import { type CardId, type RulesIntent, type RulesView, type SeatId, parseCardId } from '@cardtable/schema';
import { type RulesState, type Run, emit, turnOrder } from '../eval';
import { WHO_FACES, WHO_TRAITS } from '../whoFaces';
import { NO_CLOCK, type PartyPattern } from './contract';

// ---- who (Who Is It?): a secret face each; ask yes/no questions, then name the other's. A wrong name loses the round ----

const DECK = 'deck';
type Who = NonNullable<RulesState['who']>;

const other = (w: Who, seat: SeatId) => w.order.find((s) => s !== seat)!;

/** The face a playing card stands for (A–6 of each suit = 24); null for the rest of the deck. */
function faceOf(id: CardId): number | null {
  const { rank, suit } = parseCardId(id);
  const n = rank === 'A' ? 1 : Number(rank);
  return n <= 6 ? ['S', 'H', 'D', 'C'].indexOf(suit!) * 6 + n - 1 : null;
}

function giveTurn(run: Run, seat: SeatId) {
  const w = run.rs.who!;
  Object.assign(w, { step: 'ask', turn: seat, ask: null, turns: w.turns + 1 });
  run.giveTurn(seat);
}

/** Asks for the shuffle that picks this round's faces; the first turn follows it. */
function deal(run: Run) {
  Object.assign(run.rs.who!, { step: 'ask', turn: null, ask: null, log: [], last: null, dealing: true });
  emit(run, { type: 'shuffle', zone: { zone: DECK } });
}

function finish(run: Run, winner: SeatId) {
  Object.assign(run.rs.who!, { step: 'over', turn: null, ask: null });
  run.rs.winners = run.rs.gameWinners = [winner];
  run.rs.phase = 'over';
  run.log.push(`game over: ${winner} won`);
  emit(run, { type: 'end' });
}

function guess(run: Run, seat: SeatId, n: number) {
  const w = run.rs.who!;
  const winner = w.faces[other(w, seat)] === n ? seat : other(w, seat);
  Object.assign(w, { step: 'reveal', turn: null, last: { winner, by: seat, guess: n, faces: w.faces } });
  w.wins[winner] = (w.wins[winner] ?? 0) + 1;
  run.log.push(`${seat} named ${WHO_FACES[n]!.name}: ${winner === seat ? 'right' : 'wrong'}`);
  if (w.wins[winner]! >= w.target) finish(run, winner);
}

function whoIntent(run: Run, seat: SeatId, ri: RulesIntent): string | null {
  const w = run.rs.who!;
  if (ri.type === 'done') {
    if (w.step !== 'reveal') return 'the round is not over';
    w.starter = other(w, w.starter);
    run.rs.round += 1;
    deal(run);
    return null;
  }
  if (ri.type !== 'who') return `you can't ${ri.type} in Who Is It?`;
  if (w.dealing || (w.step !== 'ask' && w.step !== 'answer')) return 'the round is over';
  const foe = other(w, seat);
  switch (ri.act) {
    case 'flip': {
      if (ri.n === undefined) return 'pick a face';
      const down = w.down[seat]!;
      w.down[seat] = down.includes(ri.n) ? down.filter((x) => x !== ri.n) : [...down, ri.n];
      return null;
    }
    case 'yes':
    case 'no':
      if (w.step !== 'answer' || !w.ask || w.ask.seat === seat) return 'there is nothing to answer';
      w.log.push({ seat: foe, trait: null, text: w.ask.text, yes: ri.act === 'yes' });
      giveTurn(run, seat);
      return null;
  }
  if (w.step !== 'ask' || w.turn !== seat) return 'wait for your turn';
  switch (ri.act) {
    case 'trait': {
      const t = WHO_TRAITS[ri.n ?? -1];
      if (!t) return 'pick a question';
      const yes = t.is(WHO_FACES[w.faces[foe]!]!);
      const out = WHO_FACES.flatMap((f, i) => (t.is(f) === yes ? [] : [i]));
      w.down[seat] = [...new Set([...w.down[seat]!, ...out])];
      w.log.push({ seat, trait: ri.n!, text: null, yes });
      giveTurn(run, foe);
      return null;
    }
    case 'ask':
      Object.assign(w, { step: 'answer', ask: { seat, text: ri.text || null } });
      return null;
    case 'guess':
      if (ri.n === undefined) return 'pick a face';
      guess(run, seat, ri.n);
      return null;
  }
}

function whoView({ faces, down, dealing: _, ...pub }: Who): Pick<RulesView, 'who' | 'boards'> {
  return {
    who: { ...pub, left: Object.fromEntries(pub.order.map((s) => [s, WHO_FACES.length - (down[s]?.length ?? 0)])) },
    boards: Object.fromEntries(pub.order.filter((s) => faces[s] !== undefined).map((s) => [s, { face: faces[s]!, down: down[s]! }])),
  };
}

export const who: PartyPattern<'who'> = {
  name: 'who',
  zones: [DECK],
  owns: (rs) => !!rs.who,
  moveHint: 'tap a question or a face',
  start(run, p) {
    const order = turnOrder(run.state);
    run.rs.phase = 'play';
    run.rs.who = { step: 'ask', target: p.wins, order, turn: null, starter: order[0]!, turns: 0, ask: null, log: [], wins: Object.fromEntries(order.map((s) => [s, 0])), last: null, faces: {}, down: {}, dealing: true };
    deal(run);
  },
  allowed(_state, rs, seat) {
    const w = rs.who!;
    if (!w.order.includes(seat) || w.dealing || w.step === 'over') return [];
    return w.step === 'reveal' ? [{ type: 'done' }] : [{ type: 'who' }]; // off turn: answering, and turning faces down
  },
  event(run, e) {
    const w = run.rs.who!;
    if (e.kind === 'shuffled' && e.zone.zone === DECK && w.dealing) {
      const picks = e.cards.map((c) => faceOf(c.id)).filter((n) => n !== null);
      w.faces = Object.fromEntries(w.order.map((s, i) => [s, picks[i]!]));
      w.down = Object.fromEntries(w.order.map((s) => [s, []]));
      w.dealing = false;
      giveTurn(run, w.starter);
    }
    if (e.kind === 'seatRemoved' && w.step !== 'over' && w.order.includes(e.seat)) finish(run, other(w, e.seat));
  },
  intent: whoIntent,
  view: (rs) => whoView(rs.who!),
  deadline(rs, turnSeconds) {
    const w = rs.who!;
    return turnSeconds && (w.step === 'ask' || w.step === 'answer') ? { key: `who:${w.turns}:${w.step}`, seconds: turnSeconds } : NO_CLOCK;
  },
  /** An unasked question is a missed turn; an unanswered one goes back to the asker, to ask again. */
  timeout(run) {
    const w = run.rs.who!;
    if (w.dealing || !w.turn || (w.step !== 'ask' && w.step !== 'answer')) return;
    run.log.push(`time ran out for ${w.step === 'ask' ? w.turn : other(w, w.turn)}`);
    giveTurn(run, w.step === 'ask' ? other(w, w.turn) : w.turn);
  },
};
