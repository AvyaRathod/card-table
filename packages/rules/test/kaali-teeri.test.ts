import { describe, expect, it } from 'vitest';
import { parseCardId } from '@cardtable/schema';
import { allowedIntents, skipTurn, viewOf } from '../src';
import kt from './fixtures/16-kaali-teeri.json';
import { id, room } from './harness';

const code = (cardId: string) => {
  const c = parseCardId(cardId);
  return `${c.rank}${c.suit}`;
};
const points = (r: ReturnType<typeof room>, seat: string) => r.state.counters[`points@${seat}`] ?? 0;
const score = (r: ReturnType<typeof room>, seat: string) => r.state.counters[`score@${seat}`] ?? 0;

/** Play the whole round: every turn, the first card the rules accept. */
function playOut(r: ReturnType<typeof room>) {
  for (let guard = 0; r.rs.phase !== 'over'; guard++) {
    if (guard > 100) throw new Error('round did not end');
    const seat = r.state.turn!;
    const card = r.hand(seat).find((c) => r.check(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }).verdict === 'ok')!;
    expect(r.play(seat, code(card), 'trick').verdict).toBe('ok');
  }
}

describe('Kaali Teeri (auction trick game)', () => {
  it('the host picks how many partners the bid winner calls; at least 2 players stay off the bid team', () => {
    const withPartners = (n: number) => ({ ...kt, turn: { ...kt.turn, auction: { ...kt.turn.auction, partners: n } } });
    expect(room(withPartners(2), 6, 7).rs.auction).toMatchObject({ partnerCount: 2 });
    expect(room(withPartners(3), 4, 7).rs.auction).toMatchObject({ partnerCount: 1 });
  });

  it('full round: bid → trump → partner → tricks → 250 points → score', () => {
    const r = room(kt, 4, 7);
    expect([1, 2, 3, 4].map((i) => r.hand(`s${i}`).length)).toEqual([13, 13, 13, 13]);
    expect(r.rs.phase).toBe('bid');
    expect(r.state.turn).toBe('s1');
    expect(r.rs.auction).toMatchObject({ opening: 125, step: 5, max: 250, high: null, partnerCount: 1 });
    expect(allowedIntents(r.def, r.state, r.rs, 's2')).toEqual([]);

    expect(r.rule('s1', { type: 'bid', amount: 120 })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'bid', amount: 127 })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'bid', amount: 125 }).ok).toBe(true);
    expect(r.state.turn).toBe('s2');
    // Card plays wait for the auction (s1 is the GM, whose blocks only warn).
    expect(r.check('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'trick' }, cards: { ids: [r.hand('s2')[0]!] } })).toMatchObject({ verdict: 'block', messages: ['bidding comes first'] });
    expect(r.rule('s2', { type: 'bid', amount: 125 })).toMatchObject({ ok: false, reason: 'bid at least 130' });
    expect(r.rule('s2', { type: 'bid', amount: 140 }).ok).toBe(true);
    expect(r.rule('s3', { type: 'pass' }).ok).toBe(true);
    expect(r.rule('s4', { type: 'pass' }).ok).toBe(true);
    expect(r.state.turn).toBe('s1');
    expect(r.rule('s1', { type: 'pass' }).ok).toBe(true);

    // s2 won at 140: trump, then the partner card.
    expect(r.rs.auction).toMatchObject({ high: 140, bidder: 's2', passed: ['s3', 's4', 's1'] });
    expect(r.rs.prompt).toEqual({ kind: 'chooseTrump', seat: 's2' });
    expect(r.state.turn).toBe('s2');
    expect(r.rule('s2', { type: 'chooseTrump', suit: 'H' }).ok).toBe(true);
    expect(r.rs.prompt).toEqual({ kind: 'callPartners', seat: 's2' });
    const mine = r.hand('s2').map(code);
    const called = ['AS', 'AH', 'AD', 'AC', 'KS', 'KH'].find((c) => !mine.includes(c))!;
    expect(r.rule('s2', { type: 'callPartners', cards: [mine[0]!] })).toMatchObject({ ok: false, reason: 'call cards you do not hold' });
    expect(r.rule('s2', { type: 'callPartners', cards: [called, called === 'AS' ? 'KD' : 'AS'] })).toMatchObject({ ok: false });
    expect(r.rule('s2', { type: 'callPartners', cards: [called] }).ok).toBe(true);
    expect(r.rs.phase).toBe('play');
    expect(r.state.turn).toBe('s2'); // the bid winner leads
    expect(r.rs.trump).toBe('H');

    // Partner stays secret until the called card is played.
    const holder = ['s1', 's3', 's4'].find((s) => r.hand(s).includes(id(called)))!;
    expect(viewOf(r.rs).auction!.partners).toEqual([]);
    let revealedAt = -1;
    for (let guard = 0; r.rs.phase !== 'over'; guard++) {
      const seat = r.state.turn!;
      const card = r.hand(seat).find((c) => r.check(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }).verdict === 'ok')!;
      const before = r.rs.auction!.partners.length;
      r.play(seat, code(card), 'trick');
      if (r.rs.auction!.partners.length > before) {
        expect(card).toBe(id(called));
        revealedAt = guard;
      } else expect(r.rs.auction!.partners).toEqual(revealedAt < 0 ? [] : [holder]);
    }
    expect(revealedAt).toBeGreaterThanOrEqual(0);
    expect(r.rs.auction!.partners).toEqual([holder]);

    // Every point taken, 250 in all; the score follows the made/missed rule.
    const seats = ['s1', 's2', 's3', 's4'];
    expect(seats.reduce((n, s) => n + points(r, s), 0)).toBe(250);
    const team = points(r, 's2') + points(r, holder);
    const made = team > 140;
    expect(r.rs.winners.sort()).toEqual((made ? ['s2', holder] : seats.filter((s) => s !== 's2' && s !== holder)).sort());
    expect(score(r, 's2')).toBe(made ? 280 : -140);
    expect(score(r, holder)).toBe(made ? 140 : 0);
    for (const s of seats.filter((s) => s !== 's2' && s !== holder)) expect(score(r, s)).toBe(made ? 0 : 140);
    expect(r.state.phase).toBe('ended');
  });

  it('follow suit is enforced; trump wins; the winner takes the points and leads', () => {
    const r = room(kt, 4, 3);
    r.rule('s1', { type: 'bid', amount: 125 });
    for (const s of ['s2', 's3', 's4']) r.rule(s, { type: 'pass' });
    r.rule('s1', { type: 'chooseTrump', suit: 'S' });
    r.rig({ 'hand@s1': ['AH', '2C'], 'hand@s2': ['3H', '3S', '4C'], 'hand@s3': ['5H', '4D'], 'hand@s4': ['6D', 'KH'] });
    expect(r.rule('s1', { type: 'callPartners', cards: ['5H'] }).ok).toBe(true);
    r.play('s1', 'AH', 'trick');
    expect(r.play('s2', '3S', 'trick')).toMatchObject({ verdict: 'block', ruleIds: ['follow suit'] });
    r.play('s2', '3H', 'trick');
    r.play('s3', '5H', 'trick'); // the called card: s3 is revealed
    expect(r.rs.auction!.partners).toEqual(['s3']);
    r.play('s4', 'KH', 'trick'); // s4 must follow too
    expect(points(r, 's1')).toBe(10 + 5 + 10); // AH + 5H + KH (3H is worth nothing)
    expect(r.state.turn).toBe('s1');

    // An off-suit card that is not trump can't win, whatever its rank.
    r.rig({ 'hand@s1': ['2C'], 'hand@s2': ['4C'], 'hand@s3': ['4D'], 'hand@s4': ['10D'] });
    for (const [s, c] of [['s1', '2C'], ['s2', '4C'], ['s3', '4D'], ['s4', '10D']] as const) r.play(s, c, 'trick');
    expect(points(r, 's2')).toBe(10); // 4C beat 2C and took the 10♦
    expect(r.rs.phase).toBe('over');
  });

  it('the host (GM) must follow suit too when playing their own cards', () => {
    const r = room(kt, 4, 3);
    r.rule('s1', { type: 'pass' });
    r.rule('s2', { type: 'bid', amount: 125 });
    for (const s of ['s3', 's4']) r.rule(s, { type: 'pass' });
    r.rule('s2', { type: 'chooseTrump', suit: 'S' });
    r.rig({ 'hand@s1': ['2C', '9H', 'AS'], 'hand@s2': ['AH', '3D'], 'hand@s3': ['5H', '4D'], 'hand@s4': ['6H', 'KD'] });
    expect(r.rule('s2', { type: 'callPartners', cards: ['5H'] }).ok).toBe(true);
    r.play('s2', 'AH', 'trick');
    r.play('s3', '5H', 'trick');
    r.play('s4', '6H', 'trick');
    // s1 holds 9H: neither a club nor a trump may be played.
    expect(r.play('s1', '2C', 'trick')).toMatchObject({ verdict: 'block', ruleIds: ['follow suit'] });
    expect(r.play('s1', 'AS', 'trick')).toMatchObject({ verdict: 'block', ruleIds: ['follow suit'] });
    r.play('s1', '9H', 'trick');
    expect(r.state.turn).toBe('s2');
  });

  it('trump beats the led suit, and a timed-out bidder passes', () => {
    const r = room(kt, 4, 5);
    r.rule('s1', { type: 'bid', amount: 125 });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.auction!.passed).toEqual(['s2']);
    r.rule('s3', { type: 'pass' });
    r.rule('s4', { type: 'pass' });
    r.rule('s1', { type: 'chooseTrump', suit: 'D' });
    r.rig({ 'hand@s1': ['KC'], 'hand@s2': ['2D'], 'hand@s3': ['AC'], 'hand@s4': ['3S'] });
    r.rule('s1', { type: 'callPartners', cards: ['AC'] });
    for (const [s, c] of [['s1', 'KC'], ['s2', '2D'], ['s3', 'AC'], ['s4', '3S']] as const) r.play(s, c, 'trick');
    expect(points(r, 's2')).toBe(10 + 10 + 30); // the 2♦ trump takes KC, AC and the 3♠
    expect(r.rs.phase).toBe('over');
    expect(r.rs.winners.sort()).toEqual(['s2', 's4']); // 20 is not more than 125
  });

  it('5 players: 2♣ and 2♦ out, 10 cards each, 2 partner cards; nobody bids → opening drops', () => {
    const r = room(kt, 5, 2);
    expect([1, 2, 3, 4, 5].map((i) => r.hand(`s${i}`).length)).toEqual([10, 10, 10, 10, 10]);
    const all = [1, 2, 3, 4, 5].flatMap((i) => r.hand(`s${i}`));
    expect(all).not.toContain(id('2C'));
    expect(all).not.toContain(id('2D'));
    expect(r.rs.auction).toMatchObject({ partnerCount: 2, max: 250 });
    for (const s of ['s1', 's2', 's3', 's4', 's5']) r.rule(s, { type: 'pass' });
    expect(r.rs.auction).toMatchObject({ opening: 120, passed: [], high: null });
    expect(r.state.turn).toBe('s1');
    expect(r.rule('s1', { type: 'bid', amount: 120 }).ok).toBe(true);
  });

  it('two partner cards held by two players: both are revealed, team of 3', () => {
    const r = room(kt, 5, 9);
    r.rule('s1', { type: 'bid', amount: 125 });
    for (const s of ['s2', 's3', 's4', 's5']) r.rule(s, { type: 'pass' });
    r.rule('s1', { type: 'chooseTrump', suit: 'S' });
    const holderOf = (c: string) => ['s2', 's3', 's4', 's5'].find((s) => r.hand(s).includes(id(c)));
    const cands = ['AS', 'AH', 'AD', 'AC', 'KS', 'KH', 'KD', 'KC', 'QS', 'QH'].filter((c) => holderOf(c));
    const a = cands[0]!;
    const b = cands.find((c) => holderOf(c) !== holderOf(a))!;
    const team = [holderOf(a)!, holderOf(b)!].sort();
    expect(r.rule('s1', { type: 'callPartners', cards: [a, b] }).ok).toBe(true);
    playOut(r);
    expect(r.rs.auction!.partners.sort()).toEqual(team);
  });

  it('6 players: all four 2s out, 8 each; a full round still totals 250', () => {
    const r = room(kt, 6, 11);
    expect(r.hand('s6')).toHaveLength(8);
    r.rule('s1', { type: 'bid', amount: 250 }); // the maximum wins at once
    expect(r.rs.prompt).toEqual({ kind: 'chooseTrump', seat: 's1' });
    r.rule('s1', { type: 'chooseTrump', suit: 'C' });
    const mine = r.hand('s1').map(code);
    const two = ['AS', 'AH', 'AD', 'AC', 'KS', 'KH', 'KD', 'KC'].filter((c) => !mine.includes(c)).slice(0, 2);
    expect(r.rule('s1', { type: 'callPartners', cards: two }).ok).toBe(true);
    playOut(r);
    expect([1, 2, 3, 4, 5, 6].reduce((n, i) => n + points(r, `s${i}`), 0)).toBe(250);
    expect(r.rs.auction!.partners.length).toBeGreaterThanOrEqual(1);
  });
});
