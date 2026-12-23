import { isCode } from '../cards';
import { type Ctx, type Run, cardsAt, handZone, ledCard, moveCards, stepSeat, trickWinner, turnOrder } from '../eval';
import { startAuction } from './auction';
import { startBids } from './bids';
import { startHearts } from './hearts';
import { startWhist, whistTrick } from './whist';
import type { CardDef, CardPattern } from './contract';

// ---- trick: each plays one card to the trick; the best takes it and leads. Optionally an auction (Kaali Teeri) or exact bids (Judgement) first, or a stock to win cards from (German Whist) ----

export const trick: CardPattern<'trick'> = {
  name: 'trick',
  zones: (p) => [p.trickZone, p.wonZone, ...(p.whist ? ['draw', 'up'] : [])],
  playZones: (p) => [p.trickZone],
  turnPhase: 'play',
  stuck: () => ({ drawEndsTurn: false }),
  failOpen: true,
  allowed: (def, state, _rs, seat, p) => (state.turn === seat ? [{ type: 'move', from: [{ zone: handZone(def), seat }], to: [{ zone: p.trickZone }], max: 1 }] : []),
  start(run, p) {
    if (p.auction) return startAuction(run, p.auction), true;
    if (p.bids) return startBids(run, p.bids), true;
    if (p.hearts) return startHearts(run, p.hearts);
    if (p.whist) startWhist(run);
    return false;
  },
  firstLead(run, p) {
    if (p.firstLead === 'afterDealer') return null;
    const code = p.firstLead.holds;
    return turnOrder(run.state).find((s) => cardsAt(run.state, { zone: handZone(run.def), seat: s }).some((c) => isCode(c, code))) ?? null;
  },
  beforeRules(run, m, p) {
    if (!m.isPlay || m.ev.to.zone !== p.trickZone) return false;
    trickPlay(run, m.ctx, p);
    return true;
  },
};

function trickPlay(run: Run, ctx: Omit<Ctx, 'def' | 'state' | 'rs'>, p: CardDef<'trick'>) {
  const { def, rs, flow } = run;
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
  flow.fire('played', { ...ctx, led }, p.trickZone);
  if (flow.settleRound()) return;
  const holders = () => turnOrder(run.state).filter((s) => cardsAt(run.state, { zone: hand, seat: s }).length);
  if (run.trickEnded) {
    const lead = run.trickEnded;
    run.trickEnded = null;
    rs.trick = [];
    return holders().length <= 1 ? flow.endRound() : flow.turnTo(lead);
  }
  if (rs.trick.length >= rs.trickSize) {
    const w = trickWinner(def, rs)!;
    if (rs.bids) rs.bids.won[w] = (rs.bids.won[w] ?? 0) + 1;
    flow.fire('trickComplete', { self: w, played: [] });
    const won = def.zones.find((z) => z.id === p.wonZone);
    moveCards(run, { zone: p.trickZone }, won?.owner === 'each' ? { zone: p.wonZone, seat: w } : { zone: p.wonZone }, 'all', false);
    rs.trick = [];
    rs.lastActor = w;
    if (rs.whist) whistTrick(run, w);
    if (flow.settleRound()) return;
    return holders().length <= 1 ? flow.endRound() : flow.turnTo(w);
  }
  let next = stepSeat(run.state, rs, seat, 1);
  while (next !== seat && !cardsAt(run.state, { zone: hand, seat: next }).length) next = stepSeat(run.state, rs, next, 1);
  flow.turnTo(next);
}
