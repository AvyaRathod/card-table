import { describe, expect, it } from 'vitest';
import crazy from './fixtures/08-crazy-eights.json';
import { id, room } from './harness';

/** The PRD's 4-block Crazy Eights with rule 1 in the given mode. */
const withMode = (mode?: 'block' | 'warn' | 'note') => {
  const def = JSON.parse(JSON.stringify(crazy));
  if (mode) def.rules[0].mode = mode;
  return def;
};

describe('Crazy Eights (PRD 4 blocks) over the real engine', () => {
  it('deals 5 each, one face-up discard, s1 to play', () => {
    const r = room(crazy, 3);
    for (const s of ['s1', 's2', 's3']) expect(r.hand(s)).toHaveLength(5);
    expect(r.state.zones.discard!.cards).toEqual([expect.objectContaining({ faceUp: true })]);
    expect(r.state.turn).toBe('s1');
    expect(r.rs.phase).toBe('play');
  });

  it.each([
    [undefined, 'warn'],
    ['warn', 'warn'],
    ['block', 'block'],
    ['note', 'ok'],
  ] as const)('an illegal play with rule mode %s → %s; legal plays are ok', (mode, verdict) => {
    const r = room(withMode(mode), 2);
    // s1 is the GM (never blocked), so check s2's plays after s1 leads 5H.
    r.rig({ 'hand@s1': ['5H', 'KH'], 'hand@s2': ['5D', '8C', 'KS'], discard: ['3H'] });
    r.play('s1', '5H');
    const mv = (code: string) => ({ type: 'move' as const, from: { zone: 'hand', seat: 's2' }, to: { zone: 'discard' }, cards: { ids: [id(code)] } });
    const illegal = r.check('s2', mv('KS'));
    expect(illegal.verdict).toBe(verdict);
    if (verdict !== 'ok') expect(illegal.ruleIds).toEqual(['rule 1']);
    for (const ok of ['5D', '8C']) expect(r.check('s2', mv(ok)).verdict).toBe('ok');
    // Warn never blocks: the illegal play goes through and the turn moves on.
    if (verdict === 'warn') {
      r.act('s2', mv('KS'));
      expect(r.state.turn).toBe('s1');
    }
  });

  it('the GM plays their own hand by the rules, but moving other cards only warns', () => {
    const r = room(withMode('block'), 2);
    r.rig({ 'hand@s1': ['KS'], 'hand@s2': ['QS'], discard: ['3H'] });
    expect(r.check('s1', { type: 'move', from: { zone: 'hand', seat: 's1' }, to: { zone: 'discard' }, cards: { ids: [id('KS')] } }).verdict).toBe('block');
    expect(r.check('s1', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'discard' }, cards: { ids: [id('QS')] } }).verdict).toBe('warn');
  });

  it('plays a full game: match, 8 → choose suit, no legal play → draw 1, empty hand → win', () => {
    const r = room(withMode('block'), 2);
    r.rig({ 'hand@s1': ['5H', '8C', 'KD'], 'hand@s2': ['5D', '9S', '4S'], discard: ['3H'], draw: ['2D', '6C', '7C'] });

    expect(r.play('s1', '5H').verdict).toBe('ok');
    expect(r.state.turn).toBe('s2');
    expect(r.play('s2', '5D').verdict).toBe('ok');
    expect(r.state.turn).toBe('s1');

    // 8 → s1 must pick a suit before play goes on.
    r.play('s1', '8C');
    expect(r.rs.prompt).toEqual({ kind: 'chooseSuit', seat: 's1' });
    expect(r.state.turn).toBe('s1');
    expect(r.check('s2', { type: 'move', from: { zone: 'hand', seat: 's2' }, to: { zone: 'discard' }, cards: { ids: [id('9S')] } }).verdict).toBe('block');
    expect(r.rule('s2', { type: 'chooseSuit', suit: 'S' }).ok).toBe(false);
    expect(r.rule('s1', { type: 'chooseSuit', suit: 'S' }).ok).toBe(true);
    expect(r.state.turn).toBe('s2');

    // Chosen suit replaces the 8's clubs: 9S is legal, nothing else in hand matches.
    expect(r.play('s2', '9S').verdict).toBe('ok');
    expect(r.rs.chosenSuit).toBeNull();

    // s1 holds only KD on 9S: no legal play → draws 1 (7C, top of draw) and the turn passes.
    expect(r.state.turn).toBe('s2');
    expect(r.hand('s1')).toEqual([id('KD'), id('7C')]);

    // s2 plays the last card and wins; the game ends.
    expect(r.play('s2', '4S').verdict).toBe('ok');
    expect(r.rs.winners).toEqual(['s2']);
    expect(r.rs.phase).toBe('over');
    expect(r.state.phase).toBe('ended');
    expect(r.log).toContain('winner: s2');
  });

  it('the pattern blocks out-of-turn and second plays when turns are enforced', () => {
    const r = room(crazy, 2);
    r.rig({ 'hand@s1': ['5H', '5C'], 'hand@s2': ['5D', '5S'], discard: ['3H'] });
    const mv = (code: string) => ({ type: 'move' as const, from: { zone: 'hand', seat: 's2' }, to: { zone: 'discard' }, cards: { ids: [id(code)] } });
    expect(r.check('s2', mv('5D'))).toMatchObject({ verdict: 'block', ruleIds: expect.arrayContaining(['turn']) });
    expect(r.check('s2', { type: 'endTurn' }).verdict).toBe('block');
    r.play('s1', '5H');
    r.play('s2', '5D');
    expect(r.check('s2', mv('5S')).verdict).toBe('block');
  });

  it('a manual draw ends the turn', () => {
    const r = room(crazy, 2);
    r.rig({ 'hand@s1': ['5H'], 'hand@s2': ['3D'], discard: ['3H'], draw: ['2D', '6C'] });
    r.act('s1', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's1' }, cards: { top: 1 } });
    expect(r.hand('s1')).toContain(id('6C'));
    expect(r.state.turn).toBe('s2');
  });
});
