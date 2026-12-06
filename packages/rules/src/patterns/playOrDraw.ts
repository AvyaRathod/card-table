import type { SeatId } from '@cardtable/schema';
import { face } from '../cards';
import { type Run, cardsAt, drawCards, emit, handZone, othersThan, slots } from '../eval';
import { type CardDef, type CardPattern, windowClock } from './contract';

// ---- play-or-draw (Last Card): play one card onto the pile or draw one; stacked draws; Wild Draw Four challenges; Liar's face-down plays ----

type PlayOrDraw = CardDef<'play-or-draw'>;

export const playOrDraw: CardPattern<'play-or-draw'> = {
  name: 'play-or-draw',
  zones: (p) => [p.playTo, p.drawFrom],
  playZones: (p) => [p.playTo],
  turnPhase: 'play',
  // Liar's: a card can always go down (as a lie), so nobody is drawn for automatically.
  stuck: (p) => (p.liar ? null : { drawEndsTurn: true }),
  allowed(def, state, rs, seat, p) {
    // Liar's: a face-down card is on the pile; everyone but its player may call it.
    if (rs.phase === 'window') return rs.claim && rs.claim.seat !== seat && !rs.passes.includes(seat) ? [{ type: 'challenge' }, { type: 'pass' }] : [];
    if (state.turn !== seat) return [];
    // A Wild Draw Four on you: challenge it or take the cards.
    if (rs.drawStack?.bluff) return [{ type: 'challenge' }, { type: 'pass' }];
    const hand = { zone: handZone(def), seat };
    if (p.liar)
      return [
        { type: 'claim', max: 1, rank: null },
        { type: 'move', from: [{ zone: p.drawFrom }], to: [hand], max: 1 },
      ];
    return [
      { type: 'move', from: [hand], to: [{ zone: p.playTo }], max: 1 },
      { type: 'move', from: [{ zone: p.drawFrom }], to: [hand], max: 1 },
    ];
  },
  refusal(state, rs, seat, p) {
    if (p.liar && rs.phase !== 'window') return 'play with a claim';
    if (rs.phase === 'window') return 'wait for Liar! calls';
    if (rs.drawStack?.bluff && state.turn === seat) return `challenge the +${rs.drawStack.count} or take it`;
    return null;
  },
  beforeRules(run, m, p) {
    const { rs } = run;
    // Liar's: the face-down card counts once it stands (liarStand), not now.
    if (rs.phase === 'window' && m.ev.to.zone === p.playTo) return true;
    if (m.isPlay && m.ev.to.zone === p.playTo) {
      rs.autoPasses = 0;
      rs.called = null;
    }
    return false;
  },
  // Cleared after the rules ran: a Wild Draw Four checks the colour it went on.
  afterRules(run, m, p) {
    if (m.isPlay && m.ev.to.zone === p.playTo) run.rs.chosenSuit = null;
  },
  afterMove(run, m, p) {
    const { rs } = run;
    const { ev } = m;
    const onTurn = m.isTurn && rs.phase === 'play' && !rs.prompt;
    // Drawing instead of stacking takes the whole penalty (this draw is the first card of it).
    if (onTurn && m.toHand && ev.from.zone === p.drawFrom && rs.drawStack) {
      rs.drawStack.count -= 1;
      if (rs.drawStack.count) run.flow.takeStack(m.actor);
      rs.drawStack = null;
    }
    if (onTurn && ((m.fromHand && ev.to.zone === p.playTo) || (m.toHand && ev.from.zone === p.drawFrom))) run.flow.advance(m.actor);
  },
  intent(run, seat, ri, _allowed, p) {
    const { rs, state, def } = run;
    switch (ri.type) {
      case 'claim': {
        if (!p.liar) return undefined;
        const hand = slots(state, { zone: handZone(def), seat });
        if (ri.cards.length !== 1 || !hand.some((c) => c.id === ri.cards[0])) return 'play one card from your hand';
        // Judged now, against the pile as it is; nobody sees the card unless it is called or stands.
        const honest = !run.flow.legalFailures(seat, { zone: p.playTo }, [face(ri.cards[0]!)]).length;
        rs.claim = { seat, rank: null, cards: ri.cards, honest };
        Object.assign(rs, { phase: 'window', passes: [], called: null, challenger: null });
        emit(run, { type: 'move', from: { zone: handZone(def), seat }, to: { zone: p.playTo }, cards: { ids: ri.cards }, faceUp: false }, seat);
        return null;
      }
      case 'challenge':
        challengeLastCard(run, p, seat);
        return null;
      case 'pass':
        if (rs.drawStack?.bluff) {
          run.flow.takeStack(seat);
          run.flow.advance(seat);
        } else if (rs.phase === 'window') {
          rs.passes.push(seat);
          if (rs.passes.length >= othersThan(state, rs, rs.claim!.seat)) liarStand(run, p);
        }
        return null;
      default:
        return undefined;
    }
  },
  clock: windowClock,
  timeout(run, p) {
    if (run.rs.phase !== 'window') return false;
    run.log.push('nobody called it in time: the card stands');
    liarStand(run, p);
    return true;
  },
};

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
      return run.flow.startTurn();
    }
    drawCards(run, seat, n + 2);
    rs.called = { caller: seat, claimer: four.seat, lied: false, drew: n + 2 };
    run.log.push(`${four.seat} played it fairly: ${seat} draws ${n + 2}`);
    return run.flow.advance(seat);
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
  run.flow.advance(claim.seat);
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
  run.flow.fire('played', { self: seat, owner: null, target: pile, played, targetBefore: cards.slice(0, -1), led: null }, p.playTo);
  rs.chosenSuit = null;
  const hand = { zone: handZone(run.def), seat };
  if (!cardsAt(run.state, hand).length) run.flow.fire('zoneEmpty', { self: seat, owner: seat, played }, hand.zone);
  if (run.flow.settleRound()) return;
  run.flow.advance(seat);
}
