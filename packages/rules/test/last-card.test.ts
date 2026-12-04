import { describe, expect, it } from 'vitest';
import { lastCard, lastCardDrawUntil, lastCardStack } from '../../templates/src';
import { viewOf } from '../src';
import { id, room } from './harness';

// Draw piles are rigged bottom → top: the last code is drawn first.
describe('Last Card (classic)', () => {
  it('deals 7 each from two decks, one face-up card to play on', () => {
    const r = room(lastCard, 4);
    for (const s of ['s1', 's2', 's3', 's4']) expect(r.hand(s)).toHaveLength(7);
    expect(r.state.zones.draw!.cards).toHaveLength(104 - 28 - 1);
    expect(r.state.turn).toBe('s1');
  });

  it('blocks a card that matches neither suit nor rank; an 8 is always legal and names the suit', () => {
    const r = room(lastCard, 2);
    r.rig({ 'hand@s1': ['KS', '8C', '4H'], 'hand@s2': ['9S', '9H'], discard: ['3H'], draw: ['5C', '6C'] });
    expect(r.play('s1', 'KS').verdict).toBe('block');
    r.play('s1', '8C');
    expect(r.rs.prompt).toEqual({ kind: 'chooseSuit', seat: 's1' });
    r.rule('s1', { type: 'chooseSuit', suit: 'S' });
    expect(r.play('s2', '9H').verdict).toBe('block');
    expect(r.play('s2', '9S').verdict).toBe('ok');
  });

  it('2 → next draws 2 and misses the turn', () => {
    const r = room(lastCard, 3);
    r.rig({ 'hand@s1': ['2H', '4C'], 'hand@s2': ['KD', '5S'], 'hand@s3': ['9H', '7C'], discard: ['3H'], draw: ['AC', 'AD', '6S', '6D'] });
    r.play('s1', '2H');
    expect(r.hand('s2')).toEqual([id('KD'), id('5S'), id('6D'), id('6S')]);
    expect(r.state.turn).toBe('s3');
  });

  it('J skips the next player', () => {
    const r = room(lastCard, 3);
    r.rig({ 'hand@s1': ['JH', '4C'], 'hand@s2': ['KD'], 'hand@s3': ['9H'], discard: ['3H'] });
    r.play('s1', 'JH');
    expect(r.state.turn).toBe('s3');
  });

  it('Q reverses play with 3 players', () => {
    const r = room(lastCard, 3);
    r.rig({ 'hand@s1': ['QH', '4C'], 'hand@s2': ['KD'], 'hand@s3': ['5H', '9C'], discard: ['3H'] });
    r.play('s1', 'QH');
    expect(r.state.turn).toBe('s3');
  });

  it('an empty draw pile is refilled from the play pile (its top card stays)', () => {
    const r = room(lastCard, 2);
    r.rig({ 'hand@s1': ['3C', '9C'], 'hand@s2': ['KS', '4D'], discard: ['5H', '6H', '3H'], draw: [] });
    r.play('s1', '3C');
    // s2 cannot play on 3C and the pile is empty: 5H 6H 3H are shuffled back and s2 draws one.
    expect(r.hand('s2')).toHaveLength(3);
    expect(r.state.zones.discard!.cards.map((c) => c.id)).toEqual([id('3C')]);
    expect(r.state.zones.draw!.cards).toHaveLength(2);
    expect(r.state.turn).toBe('s1');
  });

  it('the first empty hand wins and ends the game', () => {
    const r = room(lastCard, 3);
    r.rig({ 'hand@s1': ['5H'], 'hand@s2': ['KD'], 'hand@s3': ['9C'], discard: ['3H'] });
    r.play('s1', '5H');
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.phase).toBe('ended');
  });
});

describe('Last Card: Stack 2s', () => {
  it('a 2 answers a 2; the next player who cannot stack draws the total and misses the turn', () => {
    const r = room(lastCardStack, 3);
    r.rig({ 'hand@s1': ['2H', '7S'], 'hand@s2': ['2S', '5S', '9S'], 'hand@s3': ['KD', '7D'], discard: ['3H'], draw: ['AC', 'AD', 'AS', '6S', '6D', '6C'] });
    r.play('s1', '2H');
    expect(r.state.turn).toBe('s2');
    expect(viewOf(r.rs).drawStack).toBe(2);
    expect(r.play('s2', '5S').verdict).toBe('block'); // matching the suit is not enough: stack or draw
    r.play('s2', '2S');
    // s3 has no 2: draws 4 and the turn passes to s1.
    expect(r.hand('s3')).toHaveLength(6);
    expect(r.rs.drawStack).toBeNull();
    expect(r.state.turn).toBe('s1');
  });

  it('drawing by hand instead of stacking takes the whole stack', () => {
    const r = room(lastCardStack, 2);
    r.rig({ 'hand@s1': ['2H', '5H'], 'hand@s2': ['2S', '9S'], discard: ['3H'], draw: ['AC', 'AD', 'AS'] });
    r.play('s1', '2H');
    r.act('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } });
    expect(r.hand('s2')).toHaveLength(4);
    expect(r.rs.drawStack).toBeNull();
    expect(r.state.turn).toBe('s1');
  });
});

describe('Last Card: Draw till you play', () => {
  it('a stuck player draws until a card fits and keeps the turn to play it', () => {
    const r = room(lastCardDrawUntil, 2);
    r.rig({ 'hand@s1': ['5D', '6H'], 'hand@s2': ['KS'], discard: ['3D'], draw: ['AC', '5H', 'QC', 'JC'] });
    r.play('s1', '5D');
    // JC and QC don't fit on 5D; 5H does.
    expect(r.hand('s2')).toEqual([id('KS'), id('JC'), id('QC'), id('5H')]);
    expect(r.state.turn).toBe('s2');
    expect(r.play('s2', '5H').verdict).toBe('ok');
    expect(r.state.turn).toBe('s1');
  });
});
