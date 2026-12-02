import { describe, expect, it } from 'vitest';
import { allowedIntents, deadline, skipTurn } from '../src';
import kt from './fixtures/16-kaali-teeri.json';
import { room } from './harness';

type Room = ReturnType<typeof room>;
const counter = (r: Room, id: string, seat: string) => r.state.counters[`${id}@${seat}`] ?? 0;
/** Score-sheet total and last round's points of a seat. */
const total = (r: Room, s: string) => (r.rs.history ?? []).reduce((n, h) => n + (h.results.find((x) => x.seat === s)?.points ?? 0), 0);
const last = (r: Room, s: string) => r.rs.history!.at(-1)!.results.find((x) => x.seat === s)!.points;
const seatsOf = (n: number) => Array.from({ length: n }, (_, i) => `s${i + 1}`);
/** Two decks, as kalinitidi.com's 6- and 8-player tables: 500 points, opening 250. */
const twoDecks = { ...kt, players: { min: 6, max: 8 }, deck: { ...kt.deck, copies: 2 }, turn: { ...kt.turn, auction: { opening: 250, step: 5 } } };

/** Play a card by its full id (two decks: "AH#1" is the second ace of hearts). */
const playId = (r: Room, seat: string, cardId: string) => r.act(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [cardId] } });
/** Replace zone contents with these exact card ids (test setup only). */
function rigIds(r: Room, zones: Record<string, string[]>) {
  const used = new Set(Object.values(zones).flat());
  const all = Object.fromEntries(Object.entries(r.state.zones).map(([k, z]) => [k, { cards: z.cards.filter((c) => !used.has(c.id)) }]));
  for (const [k, ids] of Object.entries(zones)) all[k] = { cards: ids.map((id) => ({ id, faceUp: false })) };
  r.state = { ...r.state, zones: all };
}

/** The first bidder takes it at the opening, everyone else passes, the pick times out (auto trump + partners), then every trick is played. */
function playRound(r: Room) {
  const a = r.rs.auction!;
  expect(r.rule(r.state.turn!, { type: 'bid', amount: a.opening }).ok).toBe(true);
  while (r.rs.phase === 'bid') expect(r.rule(r.state.turn!, { type: 'pass' }).ok).toBe(true);
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
  for (let guard = 0; r.rs.phase === 'play'; guard++) {
    if (guard > 200) throw new Error('round did not end');
    const seat = r.state.turn!;
    const card = r.hand(seat).find((c) => r.check(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }).verdict === 'ok')!;
    expect(playId(r, seat, card).verdict).toBe('ok');
  }
}

describe('Kaali Teeri: several rounds', () => {
  it('totals add up, the dealer rotates, and after N rounds only the GM may continue or end', () => {
    const r = room({ ...kt, rounds: 2 }, 4, 21);
    const seats = seatsOf(4);
    expect(r.rs).toMatchObject({ rounds: 2, history: [] });
    expect(r.rs.dealer).toBe('s4');
    expect(r.state.turn).toBe('s1');

    playRound(r);
    expect(r.rs.phase).toBe('summary');
    expect(r.state.phase).toBe('playing'); // not over: the scores show, then the next deal
    const round1 = Object.fromEntries(seats.map((s) => [s, last(r, s)]));
    for (const s of seats) expect(total(r, s)).toBe(counter(r, 'score', s));
    expect(Object.values(round1).some((d) => d !== 0)).toBe(true);
    expect(r.rs.history![0]!.trump).toBe(r.rs.trump);
    // Between rounds: nobody plays; only the GM may deal early; the pause runs out by itself.
    expect(allowedIntents(r.def, r.state, r.rs, 's2')).toEqual([]);
    expect(r.rule('s2', { type: 'nextRound' })).toEqual({ ok: false, reason: 'only the host can do that' });
    expect(deadline(r.rs, null)).toEqual({ key: 'summary', seconds: 15 });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();

    // Round 2: the dealer moved one seat on, so s2 bids first; this round's points start at 0, the score carries on.
    expect(r.rs).toMatchObject({ round: 2, dealer: 's1', phase: 'bid' });
    expect(r.state.turn).toBe('s2');
    expect(seats.map((s) => counter(r, 'points', s))).toEqual([0, 0, 0, 0]);
    expect(seats.reduce((n, s) => n + r.hand(s).length, 0)).toBe(52);
    playRound(r);
    expect(r.rs.phase).toBe('summary');
    for (const s of seats) {
      expect(total(r, s)).toBe(round1[s]! + last(r, s));
      expect(total(r, s)).toBe(counter(r, 'score', s));
    }

    // All rounds played: the GM decides; the clock does not deal on.
    expect(deadline(r.rs, 30)).toEqual({ key: 'summary', seconds: null });
    r.take(skipTurn(r.def, r.state, r.rs));
    expect(r.rs.phase).toBe('summary');
    expect(allowedIntents(r.def, r.state, r.rs, 's1')).toEqual([{ type: 'continueGame' }, { type: 'endGame' }]);
    expect(r.rule('s3', { type: 'continueGame', extraRounds: 1 })).toMatchObject({ ok: false });
    expect(r.rule('s3', { type: 'endGame' })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'nextRound' })).toMatchObject({ ok: false });
    expect(r.rule('s1', { type: 'continueGame', extraRounds: 1 }).ok).toBe(true);
    expect(r.rs).toMatchObject({ round: 3, dealer: 's2', rounds: 3 });

    playRound(r);
    expect(r.rs.phase).toBe('summary');
    expect(r.rule('s1', { type: 'endGame' }).ok).toBe(true);
    expect(r.rs.phase).toBe('over');
    expect(r.state.phase).toBe('ended');
    const best = Math.max(...seats.map((s) => total(r, s)));
    expect(r.rs.winners).toEqual(seats.filter((s) => total(r, s) === best));
  });

  it('a one-round game without `rounds` still ends at once', () => {
    const r = room(kt, 4, 4);
    playRound(r);
    expect(r.rs.phase).toBe('over');
    expect(r.rs.rounds).toBeUndefined();
  });
});

describe('Kaali Teeri: the bid winner has PICK_SECONDS', () => {
  it('on timeout: trump = the suit they hold most of; partners = the best cards they hold no copy of', () => {
    const r = room(kt, 4, 3);
    r.rule('s1', { type: 'bid', amount: 125 });
    for (const s of ['s2', 's3', 's4']) r.rule(s, { type: 'pass' });
    expect(deadline(r.rs, null)).toEqual({ key: 'pick', seconds: 60 });
    r.rig({ 'hand@s1': ['AS', '3S', '2H', '4H', '6H', 'KD'], 'hand@s2': ['AH', 'KS'], 'hand@s3': ['AD', 'AC'], 'hand@s4': ['KH', 'QS'] });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.trump).toBe('H');
    // Worth 10 each and not held: the aces rank first, trump first (A♥); one partner card at 4 players.
    expect(r.rs.auction!.partnerCards).toEqual(['AH']);
    expect(r.rs.prompt).toBeNull();
    expect(r.state.turn).toBe('s1');
    expect(r.rs.phase).toBe('play');
  });

  it('trump already picked: the timeout keeps it and only calls the partners', () => {
    const r = room(kt, 5, 3);
    r.rule('s1', { type: 'bid', amount: 125 });
    for (const s of ['s2', 's3', 's4', 's5']) r.rule(s, { type: 'pass' });
    r.rule('s1', { type: 'chooseTrump', suit: 'C' });
    expect(deadline(r.rs, null).key).toBe('pick'); // the same 60 seconds cover both steps
    r.rig({ 'hand@s1': ['3S', 'AS', 'AH'] });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.trump).toBe('C');
    expect(r.rs.auction!.partnerCards).toEqual(['AC', 'AD']); // trump first // 3♠ and the aces it holds are skipped
  });
});

describe('Kaali Teeri: two decks', () => {
  it('6 players: 102 cards, 17 each, 2 partners, opening 250, and a full round totals 500', () => {
    const r = room(twoDecks, 6, 5);
    const seats = seatsOf(6);
    expect(seats.map((s) => r.hand(s).length)).toEqual([17, 17, 17, 17, 17, 17]);
    const all = seats.flatMap((s) => r.hand(s));
    expect(new Set(all).size).toBe(102); // every copy has its own id
    expect(all.filter((c) => c.startsWith('2C#') || c.startsWith('2D#'))).toHaveLength(2);
    expect(r.rs.auction).toMatchObject({ opening: 250, max: 500, partnerCount: 2 });
    playRound(r);
    expect(seats.reduce((n, s) => n + counter(r, 'points', s), 0)).toBe(500);
  });

  it('8 players: 104 cards, 13 each, 3 partners', () => {
    const r = room(twoDecks, 8, 6);
    expect(seatsOf(8).map((s) => r.hand(s).length)).toEqual(Array(8).fill(13));
    expect(r.rs.auction).toMatchObject({ max: 500, partnerCount: 3 });
  });

  it('two identical cards in a trick: the second played wins; only the first copy of a called card reveals a partner', () => {
    const r = room(twoDecks, 6, 8);
    r.rule('s1', { type: 'bid', amount: 250 }); // the opening…
    for (const s of ['s2', 's3', 's4', 's5', 's6']) r.rule(s, { type: 'pass' });
    r.rule('s1', { type: 'chooseTrump', suit: 'S' });
    rigIds(r, {
      'hand@s1': ['AH#0', '4C#0'],
      'hand@s2': ['AH#1', '5C#0'],
      'hand@s3': ['KD#1', '6H#0'],
      'hand@s4': ['KD#0', '7H#0'],
      'hand@s5': ['8H#0', '9C#0', 'QS#0'],
      'hand@s6': ['9H#0', '10C#0'],
    });
    expect(r.rule('s1', { type: 'callPartners', cards: ['KD', 'QS'] })).toMatchObject({ ok: true });
    // Trick 1: A♥ then the other A♥: the second one takes the hand.
    for (const [s, c] of [['s1', 'AH#0'], ['s2', 'AH#1'], ['s3', '6H#0'], ['s4', '7H#0'], ['s5', '8H#0'], ['s6', '9H#0']] as const) expect(playId(r, s, c).verdict).toBe('ok');
    expect(counter(r, 'points', 's2')).toBe(20);
    expect(r.state.turn).toBe('s2');
    // Trick 2: s3 plays the first K♦ played: partner. s4 plays the other copy: not a partner.
    for (const [s, c] of [['s2', '5C#0'], ['s3', 'KD#1'], ['s4', 'KD#0']] as const) expect(playId(r, s, c).verdict).toBe('ok');
    expect(r.rs.auction!.partners).toEqual(['s3']);
    expect(r.rs.auction!.spent).toEqual(['KD']);
  });

  it('you cannot call a card you hold even one copy of', () => {
    const r = room(twoDecks, 6, 8);
    r.rule('s1', { type: 'bid', amount: 250 });
    for (const s of ['s2', 's3', 's4', 's5', 's6']) r.rule(s, { type: 'pass' });
    r.rule('s1', { type: 'chooseTrump', suit: 'S' });
    rigIds(r, { 'hand@s1': ['AH#1', '4C#0'] });
    expect(r.rule('s1', { type: 'callPartners', cards: ['AH', 'KH'] })).toMatchObject({ ok: false, reason: 'call cards you do not hold' });
  });
});
