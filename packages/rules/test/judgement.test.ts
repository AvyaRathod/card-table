import { describe, expect, it } from 'vitest';
import { parseCardId } from '@cardtable/schema';
import { allowedIntents, bidPoints, hookBan, skipTurn, viewOf } from '../src';
import jd from './fixtures/17-judgement.json';
import { room } from './harness';

const code = (cardId: string) => {
  const c = parseCardId(cardId);
  return `${c.rank}${c.suit}`;
};
const score = (r: ReturnType<typeof room>, seat: string) => r.state.counters[`score@${seat}`] ?? 0;
const SEATS = ['s1', 's2', 's3', 's4'];
/** The fixture with another deal list / scoring. */
const variant = (byRound: number[], scoring = 'taash') => ({
  ...jd,
  setup: [jd.setup[0], { deal: { from: 'draw', to: 'hand', count: { byRound } } }],
  turn: { ...jd.turn, bids: { scoring, blindLast: false } },
});

/** Everyone bids (the first allowed number from `want`), in turn. */
function bidAll(r: ReturnType<typeof room>, want = 1) {
  while (r.rs.phase === 'bid') {
    const seat = r.state.turn!;
    const ban = hookBan(r.rs.bids!, r.rs.dealer, seat);
    const amount = Math.min(want, r.rs.bids!.cards) === ban ? (ban === 0 ? 1 : 0) : Math.min(want, r.rs.bids!.cards);
    expect(r.rule(seat, { type: 'bid', amount }).ok).toBe(true);
  }
}
/** Play the round out: every turn, the first card the rules accept. */
function playRound(r: ReturnType<typeof room>) {
  const round = r.rs.round;
  for (let guard = 0; r.rs.round === round && r.rs.phase !== 'over'; guard++) {
    if (guard > 60) throw new Error('round did not end');
    const seat = r.state.turn!;
    const card = r.hand(seat).find((c) => r.check(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }).verdict === 'ok')!;
    expect(r.play(seat, code(card), 'trick').verdict).toBe('ok');
  }
}

describe('Judgement (exact bids, many rounds)', () => {
  it('full game, 4 players: 7 → 1 + blind 1, trump ♠ ♦ ♣ ♥, dealer rotates, scores add up, top score wins', () => {
    const r = room(jd, 4, 21);
    const sizes: number[] = [];
    const trumps: (string | null)[] = [];
    const firstBidders: string[] = [];
    for (let round = 1; round <= 8; round++) {
      expect(r.rs.round).toBe(round);
      expect(r.rs.phase).toBe('bid');
      sizes.push(r.hand('s1').length);
      expect(SEATS.map((s) => r.hand(s).length)).toEqual(SEATS.map(() => sizes.at(-1)));
      expect(r.rs.rounds).toBe(8);
      expect(r.rs.bids).toMatchObject({ cards: sizes.at(-1), bids: {}, won: {}, blind: round === 8 });
      trumps.push(r.rs.trump);
      firstBidders.push(r.state.turn!);
      bidAll(r, round % 3);
      // The seat after the dealer leads.
      expect(r.state.turn).toBe(firstBidders.at(-1));
      const before = Object.fromEntries(SEATS.map((s) => [s, score(r, s)]));
      const bids = { ...r.rs.bids!.bids };
      playRound(r);
      const sheet = r.rs.history!.at(-1)!;
      expect(sheet.round).toBe(round);
      expect(sheet.results.reduce((n, x) => n + (x.won ?? 0), 0)).toBe(sizes.at(-1));
      for (const x of sheet.results) {
        expect(x.bid).toBe(bids[x.seat]);
        expect(x.points).toBe(bidPoints('taash', x.bid!, x.won!));
        expect(score(r, x.seat)).toBe(before[x.seat]! + x.points);
      }
    }
    expect(sizes).toEqual([7, 6, 5, 4, 3, 2, 1, 1]);
    expect(trumps).toEqual(['S', 'D', 'C', 'H', 'S', 'D', 'C', 'H']);
    // Dealer s4 first, then s1, s2…: the first bidder is the seat after the dealer.
    expect(firstBidders).toEqual(['s1', 's2', 's3', 's4', 's1', 's2', 's3', 's4']);
    expect(r.rs.phase).toBe('over');
    expect(r.state.phase).toBe('ended');
    const best = Math.max(...SEATS.map((s) => score(r, s)));
    expect(r.rs.winners).toEqual(SEATS.filter((s) => score(r, s) === best));
    expect(viewOf(r.rs).history).toHaveLength(8);
  });

  it('hook rule: the dealer may not make the bids add up to the cards; bids stay 0…cards; no passing', () => {
    const r = room(jd, 4, 3);
    expect(allowedIntents(r.def, r.state, r.rs, 's1')).toEqual([{ type: 'bid' }]);
    expect(r.rule('s1', { type: 'pass' })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'bid', amount: 8 })).toMatchObject({ ok: false, reason: 'bid 0 to 7' });
    expect(r.rule('s2', { type: 'bid', amount: 1 })).toMatchObject({ ok: false }); // not s2's turn
    expect(r.check('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'trick' }, cards: { ids: [r.hand('s2')[0]!] } })).toMatchObject({ verdict: 'block', messages: ['bidding comes first'] });
    for (const s of ['s1', 's2', 's3']) expect(r.rule(s, { type: 'bid', amount: 2 }).ok).toBe(true);
    expect(r.rs.dealer).toBe('s4');
    expect(hookBan(r.rs.bids!, 's4', 's4')).toBe(1);
    expect(hookBan(r.rs.bids!, 's4', 's3')).toBeNull();
    expect(r.rule('s4', { type: 'bid', amount: 1 })).toMatchObject({ ok: false, reason: "the dealer can't bid 1: the bids would add up to 7" });
    expect(r.rule('s4', { type: 'bid', amount: 0 }).ok).toBe(true);
    expect(r.rs.phase).toBe('play');
    expect(r.state.turn).toBe('s1');
    // Bids already over the cards: nothing is banned.
    expect(hookBan({ cards: 3, bids: { a: 2, b: 2 } }, 'c', 'c')).toBeNull();
  });

  it('scoring: made 0 / 1 = 10, made 2+ = 10 × bid, missed = -5 / -10 / -10 × bid (taash); 10 + bid (variant)', () => {
    expect([bidPoints('taash', 0, 0), bidPoints('taash', 1, 1), bidPoints('taash', 4, 4), bidPoints('taash', 2, 1), bidPoints('taash', 0, 1), bidPoints('taash', 1, 0), bidPoints('taash', 3, 5)]).toEqual([10, 10, 40, -20, -5, -10, -30]);
    expect([bidPoints('tenPlusBid', 0, 0), bidPoints('tenPlusBid', 3, 3), bidPoints('tenPlusBid', 3, 2)]).toEqual([10, 13, 0]);

    // A rigged 2-card round, trump ♠: s1 takes both tricks.
    const r = room(variant([2, 1]), 4, 5);
    r.rig({ 'hand@s1': ['AS', 'AH'], 'hand@s2': ['2H', '3D'], 'hand@s3': ['4H', '5C'], 'hand@s4': ['6H', '7D'] });
    expect(r.rs.trump).toBe('S');
    for (const [s, n] of [['s1', 2], ['s2', 0], ['s3', 1], ['s4', 0]] as const) expect(r.rule(s, { type: 'bid', amount: n }).ok).toBe(true);
    expect(r.rs.bids!.bids).toEqual({ s1: 2, s2: 0, s3: 1, s4: 0 });
    for (const [s, c] of [['s1', 'AH'], ['s2', '2H'], ['s3', '4H'], ['s4', '6H']] as const) r.play(s, c, 'trick');
    expect(r.rs.bids!.won).toEqual({ s1: 1 });
    expect(r.state.turn).toBe('s1'); // the winner leads
    for (const [s, c] of [['s1', 'AS'], ['s2', '3D'], ['s3', '5C'], ['s4', '7D']] as const) r.play(s, c, 'trick');
    expect(r.rs.history![0]!.results).toEqual([
      { seat: 's1', bid: 2, won: 2, points: 20 },
      { seat: 's2', bid: 0, won: 0, points: 10 },
      { seat: 's3', bid: 1, won: 0, points: -10 },
      { seat: 's4', bid: 0, won: 0, points: 10 },
    ]);
    expect(SEATS.map((s) => score(r, s))).toEqual([20, 10, -10, 10]);
    // Round 2: 1 card, trump ♦, s1 deals, s2 bids first; this round's bids/won are fresh.
    expect(r.rs).toMatchObject({ round: 2, phase: 'bid', trump: 'D', dealer: 's1', bids: { cards: 1, bids: {}, won: {} } });
    expect(r.state.turn).toBe('s2');
    expect(SEATS.map((s) => r.hand(s).length)).toEqual([1, 1, 1, 1]);

    const t = room(variant([1], 'tenPlusBid'), 3, 2);
    t.rig({ 'hand@s1': ['AS'], 'hand@s2': ['2S'], 'hand@s3': ['3S'] });
    for (const [s, n] of [['s1', 1], ['s2', 1], ['s3', 0]] as const) t.rule(s, { type: 'bid', amount: n });
    for (const [s, c] of [['s1', 'AS'], ['s2', '2S'], ['s3', '3S']] as const) t.play(s, c, 'trick');
    expect(['s1', 's2', 's3'].map((s) => score(t, s))).toEqual([11, 0, 10]);
    expect(t.rs.phase).toBe('over');
    expect(t.rs.winners).toEqual(['s1']);
  });

  it('ties share the win; a timed-out bidder bids 0, or 1 when 0 is the dealer’s banned number', () => {
    const r = room(variant([1]), 3, 4);
    r.rig({ 'hand@s1': ['2C'], 'hand@s2': ['3C'], 'hand@s3': ['AH'] });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.bids!.bids).toEqual({ s1: 0 });
    r.rule('s2', { type: 'bid', amount: 1 });
    // Dealer s3: 0 would make 0 + 1 + 0 = 1 card: banned, so the timeout bids 1.
    expect(hookBan(r.rs.bids!, 's3', 's3')).toBe(0);
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.bids!.bids).toEqual({ s1: 0, s2: 1, s3: 1 });
    for (const [s, c] of [['s1', '2C'], ['s2', '3C'], ['s3', 'AH']] as const) r.play(s, c, 'trick');
    // s2 won the clubs trick (AH is off-suit): s1 made 0, s2 made 1, s3 missed a bid of 1.
    expect(['s1', 's2', 's3'].map((s) => score(r, s))).toEqual([10, 10, -10]);
    expect(r.rs.winners).toEqual(['s1', 's2']);
  });
});
