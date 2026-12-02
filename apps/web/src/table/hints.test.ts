import type { RedactedEvent, Snapshot } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { fixtures } from './fixtures';
import { hint, lastChallenge, secondsLeft, windowDeadline } from './hints';
import { cardActions, describe as sentence, pileActions, plainReason } from './model';

const [rummy, teenPatti, bluff, solitaire, bluffClaim] = fixtures.map((f) => f.snapshot) as [Snapshot, Snapshot, Snapshot, Snapshot, Snapshot];
const ev = (e: object, seq = 10) => ({ seq, at: 0, actor: 's1', ...e }) as RedactedEvent;
const mine = (s: Snapshot) => ({ ...s, turn: 's1' });

describe('hint: what to do now', () => {
  it('Rummy: waiting → draw → discard → end turn, from hand size and what you did this turn', () => {
    expect(hint(rummy, 's1')).toMatchObject({ turn: "Dev's turn", endTurn: false });
    expect(hint(rummy, 's1').text).toMatch(/Waiting for Dev/);
    const turn = [ev({ kind: 'turn', seat: 's1' }, 5)];
    expect(hint(mine(rummy), 's1', turn)).toMatchObject({ turn: 'Your turn', glow: ['draw', 'discard'], endTurn: true });
    const drew = { ...mine(rummy), zones: { ...rummy.zones, 'hand@s1': { cards: [...rummy.zones['hand@s1']!.cards, { hidden: true as const }] } } };
    expect(hint(drew, 's1', turn).text).toMatch(/Now discard 1 card/);
    const discarded = [...turn, ev({ kind: 'moved', from: { zone: 'hand', seat: 's1' }, to: { zone: 'discard' }, positions: [0], cards: [{ id: 'AS#0', faceUp: true }] }, 6)];
    expect(hint(mine(rummy), 's1', discarded).text).toMatch(/Tap End turn/);
  });

  it('Teen Patti: bet or fold, then End turn', () => {
    expect(hint(teenPatti, 's1').text).toMatch(/Say your bet out loud and tap Bet, or tap Fold my cards/);
    const bet = [ev({ kind: 'turn', seat: 's1' }, 1), ev({ kind: 'counter', counter: { counter: 'pot' }, delta: 5, value: 5 }, 2)];
    expect(hint(teenPatti, 's1', bet).text).toBe('Done. Tap End turn.');
  });

  it('Bluff: driven by the rules view — your call, your turn with a fixed rank, a new round', () => {
    expect(hint(bluffClaim, 's1')).toMatchObject({ turn: 'Your call', text: 'Do you believe Kabir? Call bluff or Pass.' });
    expect(hint(bluffClaim, 's5').text).toMatch(/Waiting for Ravi, Meera, Dev to pass or call bluff/);
    expect(hint(bluff, 's1')).toMatchObject({ endTurn: false, glow: ['hand@s1'] });
    expect(hint(bluff, 's1').text).toMatch(/drag them onto the pile as Kings \(you may lie\), or Pass/);
    expect(hint({ ...bluff, rules: { ...bluff.rules!, claim: null } }, 's1').text).toMatch(/New round.*any rank/);
    // Play to the last player: someone else finishing doesn't stop you; finishing yourself means watching.
    expect(hint({ ...bluff, rules: { ...bluff.rules!, winners: ['s3'] } }, 's1').text).toMatch(/drag them onto the pile as Kings/);
    expect(hint({ ...bluff, rules: { ...bluff.rules!, winners: ['s3', 's1'] } }, 's1')).toMatchObject({ turn: 'Watching', text: 'You finished 2nd! Watching…' });
    const over = { ...bluff, phase: 'ended' as const, rules: { ...bluff.rules!, phase: 'over' as const, winners: ['s3', 's1', 's5', 's2'] } };
    expect(hint(over, 's1').text).toBe('Game over. You finished 2nd.');
    expect(hint(over, 's4').text).toBe('Game over. You are last.');
    expect(hint({ ...bluffClaim, rules: { ...bluffClaim.rules!, winners: ['s3'] } }, 's5').text).toMatch(/Waiting for Ravi, Dev to pass/);
  });

  it('Solitaire: no turns; points at the Stock', () => {
    expect(hint(solitaire, 's1')).toMatchObject({ turn: null, glow: ['stock'] });
  });

  it('falls back to a general hint for unknown games', () => {
    const other = { ...mine(rummy), def: { ...rummy.def, id: 'custom' } };
    expect(hint(other, 's1').text).toBe('Make your move, then tap End turn.');
  });
});

describe('lastChallenge', () => {
  const claim = ev({ kind: 'rules', actor: 's1', view: { ...bluff.rules!, phase: 'window', claim: { seat: 's1', rank: 'K', count: 2 } }, action: { type: 'claim', count: 2, rank: 'K' } }, 1);
  const shown = ev({ kind: 'flipped', actor: null, zone: { zone: 'centre' }, positions: [3, 4], cards: [{ id: 'KS#0', faceUp: true }, { id: '4D#0', faceUp: true }] }, 2);
  const hide = ev({ kind: 'flipped', actor: null, zone: { zone: 'centre' }, positions: [3, 4], cards: [{ hidden: true }, { hidden: true }] }, 3);
  const call = (taker: string, seq = 5) => [
    ev({ kind: 'moved', actor: null, from: { zone: 'centre' }, to: { zone: 'hand', seat: taker }, positions: [0, 1, 2, 3, 4], cards: Array(5).fill({ hidden: true }) }, seq - 1),
    ev({ kind: 'rules', actor: 's2', view: { ...bluff.rules!, claim: null }, action: { type: 'challenge' } }, seq),
  ];

  it('a lie: the claimer picks up the pile; the flipped cards are shown', () => {
    expect(lastChallenge([claim, shown, hide, ...call('s1')])).toEqual({ seq: expect.any(Number), caller: 's2', claimer: 's1', claim: '2 Kings', cards: ['KS#0', '4D#0'], lied: true, taker: 's1', takerCount: 5 });
  });
  it('the truth: the caller picks it up; old news once a new claim is made', () => {
    expect(lastChallenge([claim, shown, hide, ...call('s2')])).toMatchObject({ lied: false, taker: 's2' });
    expect(lastChallenge([claim, shown, hide, ...call('s2'), { ...claim, seq: 9 }])).toBeNull();
  });
});

describe('challenge countdown', () => {
  const claimAt = (at: number, seq = 1) => ({ ...ev({ kind: 'rules', view: bluff.rules!, action: { type: 'claim', count: 1, rank: 'K' } }, seq), at }) as RedactedEvent;
  it('deadline = the latest claim event’s `at` + 20s; none without a claim', () => {
    expect(windowDeadline([])).toBeNull();
    expect(windowDeadline([claimAt(1_000, 1), ev({ kind: 'turn', seat: 's2' }, 2), claimAt(50_000, 3)])).toBe(70_000);
  });
  it('seconds left rounds up and is clamped to 0…20', () => {
    expect(secondsLeft(70_000, 50_000)).toBe(20);
    expect(secondsLeft(70_000, 50_001)).toBe(20);
    expect(secondsLeft(70_000, 55_500)).toBe(15);
    expect(secondsLeft(70_000, 69_999)).toBe(1);
    expect(secondsLeft(70_000, 71_000)).toBe(0);
    expect(secondsLeft(70_000, 40_000)).toBe(20); // phone clock behind the server
  });
});

describe('actions from permissions', () => {
  it('a player gets their legal destinations only; pile taps offer draw / take top', () => {
    expect(cardActions(rummy, 's1', { ref: { zone: 'hand', seat: 's1' }, positions: [0] }).map((a) => a.label)).toEqual(['Discard', 'Put in melds']);
    expect(pileActions(rummy, 's1', { zone: 'draw' }).map((a) => a.label)).toEqual(['Draw a card']);
    expect(pileActions(rummy, 's1', { zone: 'discard' }).map((a) => a.label)).toEqual(['Take the top card (7♠)']);
    // Taking from the discard pile is top-only, so a buried card offers nothing.
    expect(cardActions(rummy, 's1', { ref: { zone: 'discard' }, positions: [0] })).toEqual([]);
  });
  it('the GM sees the same card destinations as players, plus Shuffle on piles', () => {
    expect(cardActions(rummy, 's2', { ref: { zone: 'hand', seat: 's2' }, positions: [0] }).map((a) => a.label)).toEqual(['Discard', 'Put in melds']);
    expect(pileActions(rummy, 's2', { zone: 'draw' }).map((a) => a.label)).toContain('Shuffle (host)');
  });
  it('Bluff: hand cards are played only through a claim, and only on your turn', () => {
    const sel = { ref: { zone: 'hand', seat: 's1' }, positions: [0, 1] };
    expect(cardActions(bluff, 's1', sel).map((a) => a.label)).toEqual(['Play face down']);
    expect(cardActions(bluffClaim, 's1', sel)).toEqual([]);
    expect(cardActions(bluff, 's1', { ...sel, positions: [0, 1, 2, 3, 4] })).toEqual([]); // max 4
    expect(pileActions(bluff, 's1', { zone: 'centre' })).toEqual([]);
  });
  it('Solitaire: an empty Stock is refilled by turning the Waste back over', () => {
    // In /play the only seat is the GM, who may take the whole Waste.
    const empty = { ...solitaire, seats: [{ ...solitaire.seats[0]!, role: 'gm' as const }], zones: { ...solitaire.zones, stock: { cards: [] } } };
    const a = pileActions(empty, 's1', { zone: 'waste' });
    expect(a.map((x) => x.label)).toEqual(['Turn the Waste back over', 'Shuffle (host)']);
    expect(a[0]!.intent).toMatchObject({ type: 'move', from: { zone: 'waste' }, to: { zone: 'stock' }, faceUp: false });
  });
});

describe('plain language', () => {
  it('refusals', () => {
    expect(plainReason('no put permission on draw', rummy, 's1')).toBe("You can't put cards on Draw pile.");
    expect(plainReason('no take permission on hand@s3', rummy, 's1')).toBe("You can't take cards from Meera's hand.");
    expect(plainReason('not your turn', rummy, 's1')).toBe("It's not your turn yet. It's Dev's turn.");
    expect(plainReason('the claim must stay K', bluff, 's1')).toBe('This round is Kings: you must claim Kings (or pass).');
    expect(plainReason("you can't challenge now", rummy, 's1')).toMatch(/^You can't do that right now/);
    expect(plainReason('something odd', null, null)).toBe('Something odd');
  });
  it('rules events in the log', () => {
    expect(sentence(ev({ kind: 'rules', actor: 's5', view: bluffClaim.rules!, action: { type: 'claim', count: 2, rank: 'K' } }), bluff, 's1')).toBe('Kabir played 2 cards face down and says: 2 Kings');
    expect(sentence(ev({ kind: 'rules', actor: 's2', view: bluff.rules!, action: { type: 'challenge' } }), bluff, 's1')).toBe('Asha called bluff!');
    expect(sentence(ev({ kind: 'rules', actor: null, view: bluff.rules! }), bluff, 's1')).toBe('');
    expect(sentence(ev({ kind: 'ruleFlag', actor: null, verdict: 'warn', ruleIds: ['r1'], messages: ['play must match s2'] }), bluff, 's1')).toBe(
      '⚠ Not allowed by the rules: play must match Asha. The host can undo it.',
    );
  });
});
