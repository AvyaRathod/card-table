import { describe, expect, it } from 'vitest';
import { buildDeck } from '@cardtable/engine';
import { parseCardId } from '@cardtable/schema';
import { lastCardDef } from '../../templates/src';
import { viewOf } from '../src';
import { id, room } from './harness';

// Colour codes: t = Teal (S), r = Rose (H), o = Saffron (D), p = Plum (C); S/R/D = Skip / Reverse / Draw Two; W, W4 = wilds.
// Draw piles are rigged bottom → top: the last code is drawn first.
describe('colour deck', () => {
  it('has 112 cards: two of each coloured card, 4 Wild, 4 Wild Draw Four', () => {
    const ids = buildDeck({ base: 'colour' });
    expect(ids).toHaveLength(112);
    expect(new Set(ids).size).toBe(112);
    expect(parseCardId('o7#1')).toEqual({ id: 'o7#1', rank: '7', suit: 'D' });
    expect(parseCardId('tS#0')).toMatchObject({ rank: 'skip', suit: 'S' });
    expect(parseCardId('W4#3')).toMatchObject({ rank: 'wild4', suit: null });
    expect(() => parseCardId('x7#0')).toThrow();
  });
});

describe('Last Card: Classic (colour deck)', () => {
  it('deals 7 each and blocks a card that matches neither colour nor symbol; a Wild names the colour', () => {
    const r = room(lastCardDef('classic'), 2);
    expect(r.hand('s1')).toHaveLength(7);
    r.rig({ 'hand@s1': ['t5', 'W', 'r1'], 'hand@s2': ['o9', 'p9', 'o2'], discard: ['r3'], draw: ['p1', 'p2'] });
    expect(r.play('s1', 't5').verdict).toBe('block');
    r.play('s1', 'W');
    expect(r.rs.prompt).toEqual({ kind: 'chooseSuit', seat: 's1' });
    r.rule('s1', { type: 'chooseSuit', suit: 'C' });
    expect(r.play('s2', 'o9').verdict).toBe('block');
    expect(r.play('s2', 'p9').verdict).toBe('ok');
  });

  it('Draw Two: next draws 2 and misses the turn; Skip and Reverse work like the playing-card game', () => {
    const r = room(lastCardDef('classic'), 3);
    r.rig({ 'hand@s1': ['rD', 'r4'], 'hand@s2': ['o1', 'r2'], 'hand@s3': ['rS', 'p7'], discard: ['r3'], draw: ['p1', 'p2', 'p3'] });
    r.play('s1', 'rD');
    expect(r.hand('s2')).toHaveLength(4);
    expect(r.state.turn).toBe('s3');
    r.play('s3', 'rS');
    expect(r.state.turn).toBe('s2');
  });

  it('a Wild turned up at the start takes any card', () => {
    const r = room(lastCardDef('classic'), 2);
    r.rig({ 'hand@s1': ['t5', 'r1'], 'hand@s2': ['o9'], discard: ['W'] });
    expect(r.play('s1', 't5').verdict).toBe('ok');
  });

  it('Wild Draw Four, challenged and caught: the bluffer draws 4 and the challenger plays on', () => {
    const r = room(lastCardDef('classic'), 3);
    // s1 still holds a Rose card: playing +4 on Rose is a bluff.
    r.rig({ 'hand@s1': ['W4', 'r8'], 'hand@s2': ['o1', 'p5'], 'hand@s3': ['t2'], discard: ['r3'], draw: ['p1', 'p2', 'p3', 'p4', 'p6', 'p7'] });
    r.play('s1', 'W4');
    r.rule('s1', { type: 'chooseSuit', suit: 'C' });
    expect(r.state.turn).toBe('s2');
    expect(viewOf(r.rs)).toMatchObject({ drawStack: 4, stackChallenge: true });
    expect(r.check('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } }).verdict).toBe('block');
    r.rule('s2', { type: 'challenge' });
    expect(r.hand('s1')).toHaveLength(5);
    expect(r.hand('s2')).toHaveLength(2);
    expect(r.state.turn).toBe('s2');
    expect(viewOf(r.rs).called).toMatchObject({ caller: 's2', claimer: 's1', lied: true, drew: 4 });
    expect(r.play('s2', 'p5').verdict).toBe('ok');
  });

  it('Wild Draw Four played fairly: a challenger draws 6 and misses the turn', () => {
    const r = room(lastCardDef('classic'), 3);
    // s1 holds no Rose card: the +4 on Rose is fair (a Teal card doesn't count).
    r.rig({ 'hand@s1': ['W4', 't8'], 'hand@s2': ['o1'], 'hand@s3': ['t2', 'o5'], discard: ['r3'], draw: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'] });
    r.play('s1', 'W4');
    r.rule('s1', { type: 'chooseSuit', suit: 'S' });
    r.rule('s2', { type: 'challenge' });
    expect(r.hand('s2')).toHaveLength(7);
    expect(viewOf(r.rs).called).toMatchObject({ lied: false, drew: 6 });
    expect(r.state.turn).toBe('s3');
    expect(r.play('s3', 'o5').verdict).toBe('block'); // Teal was named
  });

  it('accepting a Wild Draw Four (pass) draws 4 and loses the turn', () => {
    const r = room(lastCardDef('classic'), 3);
    r.rig({ 'hand@s1': ['W4', 't8'], 'hand@s2': ['o1'], 'hand@s3': ['t2'], discard: ['r3'], draw: ['p1', 'p2', 'p3', 'p4', 'p5'] });
    r.play('s1', 'W4');
    r.rule('s1', { type: 'chooseSuit', suit: 'S' });
    r.rule('s2', { type: 'pass' });
    expect(r.hand('s2')).toHaveLength(5);
    expect(r.state.turn).toBe('s3');
  });
});

describe('Last Card: Stacking', () => {
  it('a Draw Two answers a Draw Two; whoever cannot stack draws the total', () => {
    const r = room(lastCardDef('stack'), 3);
    r.rig({ 'hand@s1': ['rD', 'o7'], 'hand@s2': ['oD', 'o5'], 'hand@s3': ['p1', 'p2'], discard: ['r3'], draw: ['t1', 't2', 't3', 't4', 't5'] });
    r.play('s1', 'rD');
    expect(r.play('s2', 'o5').verdict).toBe('block');
    r.play('s2', 'oD');
    expect(r.hand('s3')).toHaveLength(6);
    expect(r.state.turn).toBe('s1');
  });
});

describe('Last Card: Draw till you play', () => {
  it('a stuck player draws until a card fits and keeps the turn', () => {
    const r = room(lastCardDef('draw'), 2);
    r.rig({ 'hand@s1': ['r5', 'r6'], 'hand@s2': ['t9'], discard: ['r3'], draw: ['p1', 'o5', 'p2', 'p3'] });
    r.play('s1', 'r5');
    expect(r.hand('s2')).toEqual([id('t9'), id('p3'), id('p2'), id('o5')]);
    expect(r.state.turn).toBe('s2');
  });
});

describe('Last Card: Seven-Zero', () => {
  it('a 7 swaps hands with the player you pick', () => {
    const r = room(lastCardDef('seven-zero'), 3);
    r.rig({ 'hand@s1': ['r7', 't1'], 'hand@s2': ['o7'], 'hand@s3': ['p1', 'p2', 'p3'], discard: ['r3'] });
    r.play('s1', 'r7');
    expect(r.rs.prompt).toEqual({ kind: 'swapHands', seat: 's1' });
    expect(r.rule('s1', { type: 'swapHands', seat: 's1' }).ok).toBe(false);
    r.rule('s1', { type: 'swapHands', seat: 's3' });
    expect(r.hand('s1')).toEqual([id('p1'), id('p2'), id('p3')]);
    expect(r.hand('s3')).toEqual([id('t1')]);
    expect(r.state.turn).toBe('s2');
  });

  it('a 0 passes every hand one seat on in the direction of play', () => {
    const r = room(lastCardDef('seven-zero'), 3);
    r.rig({ 'hand@s1': ['r0', 'r1'], 'hand@s2': ['o1'], 'hand@s3': ['p1', 'p2'], discard: ['r3'] });
    r.play('s1', 'r0');
    expect(r.hand('s2')).toEqual([id('r1')]);
    expect(r.hand('s3')).toEqual([id('o1')]);
    expect(r.hand('s1')).toEqual([id('p1'), id('p2')]);
  });

  it('a 7 as your last card just wins', () => {
    const r = room(lastCardDef('seven-zero'), 2);
    r.rig({ 'hand@s1': ['r7'], 'hand@s2': ['o1'], discard: ['r3'] });
    r.play('s1', 'r7');
    expect(r.rs.winners).toEqual(['s1']);
  });
});

describe('Last Card: Liar’s', () => {
  const face = (r: ReturnType<typeof room>) => r.state.zones.discard!.cards.at(-1)!;

  it('cards go down face down (hidden in the view); uncalled, they turn up and count', () => {
    const r = room(lastCardDef('liar'), 3);
    r.rig({ 'hand@s1': ['t5', 'r1'], 'hand@s2': ['o1', 'o2'], 'hand@s3': ['p1'], discard: ['r3'] });
    // A plain play is refused: cards go down with a claim.
    expect(r.play('s1', 'r1').verdict).toBe('block');
    r.rule('s1', { type: 'claim', cards: [id('t5')] });
    expect(face(r)).toEqual({ id: id('t5'), faceUp: false });
    expect(viewOf(r.rs).claim).toEqual({ seat: 's1', rank: null, count: 1 });
    expect(r.rule('s1', { type: 'challenge' }).ok).toBe(false);
    r.rule('s2', { type: 'pass' });
    r.rule('s3', { type: 'pass' });
    expect(face(r)).toEqual({ id: id('t5'), faceUp: true });
    expect(r.state.turn).toBe('s2');
  });

  it('caught lying: the card comes back and the liar draws 2', () => {
    const r = room(lastCardDef('liar'), 3);
    r.rig({ 'hand@s1': ['t5', 'r1'], 'hand@s2': ['o1'], 'hand@s3': ['p1'], discard: ['r3'], draw: ['p8', 'p9'] });
    r.rule('s1', { type: 'claim', cards: [id('t5')] });
    r.rule('s3', { type: 'challenge' });
    expect(r.hand('s1')).toHaveLength(4);
    expect(face(r).id).toBe(id('r3'));
    expect(viewOf(r.rs).called).toMatchObject({ caller: 's3', claimer: 's1', lied: true, card: id('t5') });
    expect(r.state.turn).toBe('s2');
  });

  it('a wrong call: the caller draws 2 and the card is played (with its effect)', () => {
    const r = room(lastCardDef('liar'), 3);
    r.rig({ 'hand@s1': ['rS', 'r1'], 'hand@s2': ['o1'], 'hand@s3': ['p1'], discard: ['r3'], draw: ['p8', 'p9'] });
    r.rule('s1', { type: 'claim', cards: [id('rS')] });
    r.rule('s2', { type: 'challenge' });
    expect(r.hand('s2')).toHaveLength(3);
    expect(face(r)).toEqual({ id: id('rS'), faceUp: true });
    expect(r.state.turn).toBe('s3'); // the Skip skipped s2
  });

  it('time running out lets the card stand; an uncalled last card wins', () => {
    const r = room(lastCardDef('liar'), 2);
    r.rig({ 'hand@s1': ['t5'], 'hand@s2': ['o1'], discard: ['r3'] });
    r.rule('s1', { type: 'claim', cards: [id('t5')] });
    r.rule('s2', { type: 'pass' });
    expect(r.rs.winners).toEqual(['s1']);
  });
});
