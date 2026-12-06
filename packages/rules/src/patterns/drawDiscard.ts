import { handZone } from '../eval';
import type { CardPattern } from './contract';

/** Draw one (from any `drawFrom`), then discard one; the discard ends the turn. */
export const drawDiscard: CardPattern<'draw-discard'> = {
  name: 'draw-discard',
  zones: (p) => [...p.drawFrom, ...p.discardTo],
  playZones: (p) => p.discardTo,
  turnPhase: 'draw',
  allowed(def, state, rs, seat, p) {
    if (state.turn !== seat) return [];
    const hand = { zone: handZone(def), seat };
    return rs.phase === 'draw'
      ? [{ type: 'move', from: p.drawFrom.map((zone) => ({ zone })), to: [hand], max: 1 }]
      : [{ type: 'move', from: [hand], to: p.discardTo.map((zone) => ({ zone })), max: 1 }];
  },
  refusal: (state, rs, seat) => (state.turn !== seat ? 'not your turn' : rs.phase === 'draw' ? 'draw first' : 'discard one card'),
  afterMove(run, m, p) {
    const { rs } = run;
    if (!m.isTurn) return;
    if (rs.phase === 'draw' && m.toHand && p.drawFrom.includes(m.ev.from.zone)) rs.phase = 'discard';
    else if (rs.phase === 'discard' && m.fromHand && p.discardTo.includes(m.ev.to.zone)) run.flow.advance(m.actor);
  },
};
