import { face } from '../cards';
import { activeOrder, emit, handZone, moveCards, othersThan, slots } from '../eval';
import { type CardPattern, windowClock } from './contract';

// ---- play-and-claim (Bluff): play cards face down with a claimed rank; the others may call it; all pass = the pile clears ----

export const playAndClaim: CardPattern<'play-and-claim'> = {
  name: 'play-and-claim',
  zones: (p) => [p.playTo, p.clearTo],
  playZones: (p) => [p.playTo],
  turnPhase: 'play',
  allowed(_def, state, rs, seat, p) {
    const c = rs.claim;
    if (rs.winners.includes(seat)) return []; // finished: watching
    if (rs.phase === 'window') return c && c.seat !== seat && !rs.passes.includes(seat) ? [{ type: 'challenge' }, { type: 'pass' }] : [];
    if (state.turn !== seat) return [];
    const rank = p.sameClaim && c ? c.rank : null;
    return [{ type: 'claim', max: p.maxCards, rank }, ...(c ? [{ type: 'pass' as const }] : [])];
  },
  refusal: () => 'play with a claim',
  beforeRules(run, m, p) {
    const { rs } = run;
    if (m.fromHand && m.ev.to.zone === p.playTo) {
      rs.claim = { seat: m.actor, rank: rs.pendingClaim ?? rs.claim?.rank ?? null, cards: m.ctx.played.map((c) => c.id) };
      rs.pendingClaim = null;
      rs.turnPasses = 0;
      rs.passes = [];
      rs.phase = 'window';
    }
    return false;
  },
  intent(run, seat, ri, allowed, p) {
    const { rs, state, def } = run;
    switch (ri.type) {
      case 'claim': {
        if (allowed.type !== 'claim') return 'no claims in this game';
        if (!ri.rank) return 'claim a rank';
        if (ri.cards.length < 1 || ri.cards.length > allowed.max) return `play 1 to ${allowed.max} cards`;
        if (allowed.rank && ri.rank !== allowed.rank) return `the claim must stay ${allowed.rank}`;
        const hand = slots(state, { zone: handZone(def), seat });
        if (new Set(ri.cards).size !== ri.cards.length || !ri.cards.every((id) => hand.some((c) => c.id === id))) return 'claim cards from your hand';
        rs.pendingClaim = ri.rank;
        emit(run, { type: 'move', from: { zone: handZone(def), seat }, to: { zone: p.playTo }, cards: { ids: ri.cards }, faceUp: false }, seat);
        return null;
      }
      case 'challenge': {
        rs.challenger = seat;
        rs.phase = 'play';
        // Show everyone the claimed cards, then turn them back down before the rules move the stack into a hand.
        const pile = { zone: p.playTo };
        const at = slots(state, pile).flatMap((c, i) => (rs.claim!.cards.includes(c.id) ? [i] : []));
        if (at.length) for (let k = 0; k < 2; k++) emit(run, { type: 'flip', zone: pile, cards: { at } });
        // A fresh round either way: caught lying → the challenger leads; a wrong call → the claimer leads.
        const claim = rs.claim!;
        const lied = !claim.cards.every((id) => face(id).rank === claim.rank);
        run.flow.fire('challenge', { self: seat, played: [] });
        if (run.flow.settleRound()) return null;
        rs.claim = null;
        run.flow.turnTo(lied ? seat : claim.seat);
        return null;
      }
      case 'pass':
        if (rs.phase === 'window') {
          rs.passes.push(seat);
          if (rs.passes.length >= othersThan(state, rs, rs.claim!.seat)) {
            rs.phase = 'play';
            run.flow.advance(rs.claim!.seat);
          }
        } else {
          rs.turnPasses += 1;
          // Everyone still in passes in a row, the claimer included (claimer finished: everyone else).
          if (rs.turnPasses >= activeOrder(state, rs).length) {
            // Everyone passed: the stack is cleared and the last player to play leads (turnTo skips them if finished).
            moveCards(run, { zone: p.playTo }, { zone: p.clearTo }, 'all', false);
            const lead = rs.claim!.seat;
            rs.claim = null;
            rs.turnPasses = 0;
            run.flow.turnTo(lead);
          } else run.flow.advance(seat);
        }
        return null;
      default:
        return undefined;
    }
  },
  // Its timeout is the machine's default: the claim stands.
  clock: windowClock,
};
