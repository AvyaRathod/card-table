import { describe, expect, it } from 'vitest';
import { allowedIntents } from '../src';
import andar from './fixtures/02-andar-bahar.json';
import rummy from './fixtures/03-rummy-13.json';
import bluff from './fixtures/05-bluff.json';
import klondike from './fixtures/06-klondike.json';
import uno from './fixtures/09-uno-style.json';
import hearts from './fixtures/10-hearts.json';
import mendikot from './fixtures/11-mendikot.json';
import court from './fixtures/12-court-piece.json';
import kachuful from './fixtures/14-kachuful.json';
import gadha from './fixtures/15-gadha.json';
import { id, room } from './harness';

const mv = (seat: string, code: string, to: string, from = 'hand') => ({
  type: 'move' as const,
  from: { zone: from, seat },
  to: { zone: to },
  cards: { ids: [id(code)] },
});

describe('free', () => {
  it('no phases; legal rules on explicit zones still check (Klondike copies, Andar Bahar cmp)', () => {
    const k = room(klondike, 1);
    expect(k.def.zones.map((z) => z.id)).toContain('tableau7');
    expect(allowedIntents(k.def, k.state, k.rs, 's1')).toEqual([{ type: 'any' }]);
    k.rig({ waste: ['2H', 'AH'], foundation1: [] });
    const fromWaste = (code: string, to: string) => ({ type: 'move' as const, from: { zone: 'waste' }, to: { zone: to }, cards: { ids: [id(code)] } });
    expect(k.check('s1', fromWaste('2H', 'foundation1')).verdict).toBe('warn');
    k.state.zones.waste!.cards.forEach((c) => (c.faceUp = true));
    const top = (to: string) => k.act('s1', { type: 'move', from: { zone: 'waste' }, to: { zone: to }, cards: { top: 1 } }).verdict;
    expect(top('foundation1')).toBe('ok'); // AH on empty
    expect(top('foundation1')).toBe('ok'); // 2H on AH

    const a = room(andar, 2);
    a.rig({ draw: ['5C', '6C'], andar: [], bahar: [] });
    // Bahar only when it has fewer cards than Andar.
    expect(a.check('s1', { type: 'move', from: { zone: 'draw' }, to: { zone: 'bahar' }, cards: { top: 1 } }).verdict).toBe('warn');
    expect(a.check('s1', { type: 'move', from: { zone: 'draw' }, to: { zone: 'andar' }, cards: { top: 1 } }).verdict).toBe('ok');
  });
});

describe('draw-discard (13-card Rummy)', () => {
  it('draw, then discard, then the next player; show is checked by forms', () => {
    const r = room(rummy, 2);
    r.rig({ cutJoker: ['QH'], discard: ['7D'], draw: ['2D', '3D'] });
    expect(r.rs.phase).toBe('draw');
    expect(allowedIntents(r.def, r.state, r.rs, 's2')).toEqual([]);
    // s2 isn't the GM, so check the pattern from s2's turn: first play s1's turn through.
    r.act('s1', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's1' }, cards: { top: 1 } });
    expect(r.rs.phase).toBe('discard');
    r.act('s1', mv('s1', '3D', 'discard'));
    expect(r.state.turn).toBe('s2');
    expect(r.check('s2', mv('s2', 'AS', 'discard'))).toMatchObject({ verdict: 'block', messages: ['draw first'] });

    // A valid declaration: pure run, run, set, set + a card to show.
    const good = ['3H', '4H', '5H', '6S', '7S', '8S', '9S', '9C', '9D', '9H', 'KC', 'KD', 'KS', '2C'];
    r.rig({ 'hand@s2': good, discard: ['7D'], draw: ['10C', 'JC'] });
    r.act('s2', { type: 'move', from: { zone: 'draw' }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } });
    // Showing 3H leaves no pure run of 3+ in hearts: blocked (rule mode block).
    expect(r.check('s2', mv('s2', '3H', 'show')).verdict).toBe('block');
    // Showing JC leaves 2C as deadwood: blocked.
    expect(r.check('s2', mv('s2', 'JC', 'show')).verdict).toBe('block');
    r.rig({ 'hand@s2': [...good.slice(0, 13), 'JC'] });
    expect(r.check('s2', mv('s2', 'JC', 'show')).verdict).toBe('ok');
    r.act('s2', mv('s2', 'JC', 'show'));
    expect(r.rs.winners).toEqual(['s2']);
    expect(r.state.phase).toBe('ended');
    // roundEnd each: deadwood points (s2 = 0; s1 capped at 80).
    expect(r.state.counters['points@s2']).toBe(0);
    expect(r.state.counters['points@s1']).toBeGreaterThan(0);
    expect(r.state.counters['points@s1']).toBeLessThanOrEqual(80);
  });
});

describe('play-or-draw (Uno-style)', () => {
  it('2 = next draws 2 and is skipped; J skips; Q reverses', () => {
    const r = room(uno, 3);
    r.rig({ 'hand@s1': ['2H', '9H', '9D'], 'hand@s2': ['QH', 'KC', 'KD'], 'hand@s3': ['JH', '5C', '5D'], discard: ['3H'], draw: ['4C', '4D', '4S'] });
    r.play('s1', '2H');
    expect(r.hand('s2')).toHaveLength(5);
    expect(r.state.turn).toBe('s3');
    r.play('s3', 'JH');
    expect(r.state.turn).toBe('s2');
    r.play('s2', 'QH');
    expect(r.rs.dir).toBe(-1);
    expect(r.state.turn).toBe('s1');
  });
});

describe('play-and-claim (Bluff)', () => {
  const start = () => {
    const r = room(bluff, 3);
    r.rig({ 'hand@s1': ['AS', 'AH'], 'hand@s2': ['KS', '2D'], 'hand@s3': ['3C', '4C'], centre: [] });
    return r;
  };

  it('plays only with a claim; the window blocks the next claim until everyone answers', () => {
    const r = start();
    expect(r.check('s1', mv('s1', 'AS', 'centre')).ruleIds).toContain('turn');
    expect(r.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'A' }).ok).toBe(true);
    expect(r.rs.phase).toBe('window');
    expect(r.rule('s2', { type: 'claim', cards: [id('KS')], rank: 'A' }).ok).toBe(false);
    expect(r.rule('s1', { type: 'pass' }).ok).toBe(false); // the claimer can't answer their own claim
  });

  it('bluff caught: the claimer takes the pile, the challenger leads a fresh round (any rank)', () => {
    const r = start();
    r.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'K' });
    r.rule('s3', { type: 'challenge' });
    expect(r.hand('s1')).toContain(id('AS'));
    expect(r.state.zones.centre!.cards).toEqual([]);
    expect(r.state.turn).toBe('s3');
    expect(r.rs).toMatchObject({ phase: 'play', claim: null });
    expect(r.rule('s3', { type: 'claim', cards: [id('3C')], rank: '7' }).ok).toBe(true);
  });

  it('wrong call: the challenger takes the pile, the claimer leads a fresh round (any rank)', () => {
    const r = start();
    r.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'A' });
    r.rule('s2', { type: 'challenge' });
    expect(r.hand('s2')).toContain(id('AS'));
    expect(r.state.turn).toBe('s1');
    expect(r.rs).toMatchObject({ phase: 'play', claim: null });
    expect(r.rule('s1', { type: 'claim', cards: [id('AH')], rank: 'Q' }).ok).toBe(true);
  });

  it('everyone passes their turn, the claimer too: the pile goes to `out` and the last player to play leads any rank', () => {
    const r = start();
    r.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'A' });
    r.rule('s2', { type: 'pass' });
    r.rule('s3', { type: 'pass' }); // window closed: the claim stands
    expect(r.state.turn).toBe('s2');
    expect(r.rule('s2', { type: 'claim', cards: [id('KS')], rank: 'K' })).toMatchObject({ ok: false, reason: 'the claim must stay A' });
    r.rule('s2', { type: 'pass' });
    r.rule('s3', { type: 'pass' });
    expect(r.state.zones.centre!.cards).toHaveLength(1); // not yet: the claimer may still play on
    expect(r.state.turn).toBe('s1');
    r.rule('s1', { type: 'pass' });
    expect(r.state.zones.centre!.cards).toEqual([]);
    expect(r.state.zones.out!.cards).toHaveLength(1);
    expect(r.state.turn).toBe('s1');
    expect(r.rs.claim).toBeNull();
  });

  it('last cards: unchallenged → finishes at the next turn start; truly claimed but called → still finishes; a caught lie → picks up', () => {
    const quiet = start();
    quiet.rig({ 'hand@s1': ['AS'], 'hand@s2': ['KS'], 'hand@s3': ['3C'], centre: [] });
    quiet.rule('s1', { type: 'claim', cards: [id('AS')], rank: '4' });
    quiet.rule('s2', { type: 'pass' });
    quiet.rule('s3', { type: 'pass' });
    expect(quiet.rs.winners).toEqual(['s1']);
    // Two still hold cards: play goes on, the claim stands.
    expect(quiet.state.phase).toBe('playing');
    expect(quiet.state.turn).toBe('s2');
    expect(quiet.rs.claim).toMatchObject({ seat: 's1', rank: '4' });

    const truth = start();
    truth.rig({ 'hand@s1': ['AS'], 'hand@s2': ['KS'], 'hand@s3': ['3C'], centre: [] });
    truth.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'A' });
    truth.rule('s2', { type: 'challenge' });
    expect(truth.hand('s2')).toContain(id('AS'));
    expect(truth.rs.winners).toEqual(['s1']);
    expect(truth.state.turn).toBe('s2'); // s1 would lead but has finished

    const lie = start();
    lie.rig({ 'hand@s1': ['AS'], 'hand@s2': ['KS'], 'hand@s3': ['3C'], centre: [] });
    lie.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'K' });
    lie.rule('s2', { type: 'challenge' });
    expect(lie.hand('s1')).toEqual([id('AS')]);
    expect(lie.rs.winners).toEqual([]);
    expect(lie.state.turn).toBe('s2');
  });

  it('plays to the last player: finished players drop out of turns and calls; the last one holding cards loses', () => {
    const r = room(bluff, 4);
    r.rig({ 'hand@s1': ['AS'], 'hand@s2': ['KS'], 'hand@s3': ['3C'], 'hand@s4': ['5D', '6D'], centre: [] });
    r.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'A' });
    for (const s of ['s2', 's3', 's4']) r.rule(s, { type: 'pass' });
    expect(r.rs.winners).toEqual(['s1']);
    expect(r.state.turn).toBe('s2');

    r.rule('s2', { type: 'claim', cards: [id('KS')], rank: 'A' }); // a lie, and nobody catches it
    expect(allowedIntents(r.def, r.state, r.rs, 's1')).toEqual([]); // finished: no bluff call
    expect(r.rule('s1', { type: 'challenge' }).ok).toBe(false);
    r.rule('s3', { type: 'pass' });
    r.rule('s4', { type: 'pass' }); // the window closes without s1
    expect(r.rs.winners).toEqual(['s1', 's2']);
    expect(r.state.turn).toBe('s3');
    expect(r.state.phase).toBe('playing');

    r.rule('s3', { type: 'claim', cards: [id('3C')], rank: 'A' });
    r.rule('s4', { type: 'pass' });
    expect(r.rs.winners).toEqual(['s1', 's2', 's3']);
    expect(r.state.phase).toBe('ended');
    expect(r.rs.phase).toBe('over');
    expect(r.hand('s4')).toHaveLength(2); // s4 is last
  });

  it('a finished player never leads: the next active player in turn order does', () => {
    // Everyone passes after a finish: the last player (finished) would lead, so the next one does.
    const r = room(bluff, 4);
    r.rig({ 'hand@s1': ['AS'], 'hand@s2': ['KS', 'KH'], 'hand@s3': ['3C'], 'hand@s4': ['5D'], centre: [] });
    r.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'A' });
    for (const s of ['s2', 's3', 's4']) r.rule(s, { type: 'pass' });
    expect(r.rs.winners).toEqual(['s1']);
    r.rule('s2', { type: 'pass' });
    r.rule('s3', { type: 'pass' });
    expect(r.state.zones.centre!.cards).toHaveLength(1); // s4 hasn't answered yet
    expect(r.state.turn).toBe('s4');
    r.rule('s4', { type: 'pass' });
    expect(r.state.zones.centre!.cards).toEqual([]);
    expect(r.state.turn).toBe('s2');
    expect(r.rs.claim).toBeNull();

    // Wrong call on the last cards: the claimer would lead but has finished, so the next active player leads.
    const w = room(bluff, 4);
    w.rig({ 'hand@s1': ['AS'], 'hand@s2': ['KS'], 'hand@s3': ['3C'], 'hand@s4': ['5D'], centre: [] });
    w.rule('s1', { type: 'claim', cards: [id('AS')], rank: 'A' });
    w.rule('s3', { type: 'challenge' });
    expect(w.hand('s3')).toContain(id('AS'));
    expect(w.rs.winners).toEqual(['s1']);
    expect(w.state.turn).toBe('s2');
    expect(w.rs.phase).toBe('play');
  });
});

describe('trick', () => {
  it('Hearts: 2C leads, follow suit, a full round scores 26 and deals round 2', () => {
    const r = room(hearts, 4, 7);
    const holder = ['s1', 's2', 's3', 's4'].find((s) => r.hand(s).includes(id('2C')));
    expect(r.state.turn).toBe(holder);
    for (let n = 0; n < 52; n++) {
      const seat = r.state.turn!;
      const cards = r.hand(seat).map((c) => ({ type: 'move' as const, from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }));
      const pick = cards.find((m) => r.check(seat, m).verdict === 'ok') ?? cards.find((m) => r.check(seat, m).verdict === 'warn')!;
      // Not following suit when able is blocked (fails open when void).
      expect(r.act(seat, pick).verdict).not.toBe('block');
    }
    const pts = ['s1', 's2', 's3', 's4'].map((s) => r.state.counters[`points@${s}`]!);
    expect([26, 78]).toContain(pts.reduce((a, b) => a + b, 0));
    expect(r.rs.round).toBe(2);
    for (const s of ['s1', 's2', 's3', 's4']) expect(r.hand(s)).toHaveLength(13);
    expect(r.hand(r.state.turn!)).toContain(id('2C'));
    expect(r.rs.phase).toBe('play');
  });

  it('Gadha: an off-suit card ends the trick and the winner picks it up', () => {
    const r = room(gadha, 3);
    // AS holder leads (firstLead holds AS); clockwise after that.
    const order = ['s1', 's2', 's3'];
    const a = r.state.turn!;
    expect(r.hand(a)).toContain(id('AS'));
    const b = order[(order.indexOf(a) + 1) % 3]!;
    const c = order[(order.indexOf(a) + 2) % 3]!;
    r.rig({ [`hand@${a}`]: ['AS', '5H'], [`hand@${b}`]: ['KS', '2D'], [`hand@${c}`]: ['QS', '3C'] });
    r.play(a, 'AS', 'trick');
    r.play(b, 'KS', 'trick');
    r.play(c, 'QS', 'trick');
    expect(r.state.zones.out!.cards).toHaveLength(3);
    expect(r.state.turn).toBe(a);
    r.play(a, '5H', 'trick');
    r.play(b, '2D', 'trick');
    expect(r.hand(a).sort()).toEqual([id('2D'), id('5H')].sort());
    expect(r.state.zones.trick!.cards).toHaveLength(0);
    expect(r.state.turn).toBe(a);
  });

  it('Mendikot: firstOffSuit trump, team counters, most with tie-break wins', () => {
    const r = room(mendikot, 4);
    // Engine change needed: team counter instances. Simulated here.
    Object.assign(r.state.counters, { 'tens@team1': 0, 'tens@team2': 0, 'tricks@team1': 0, 'tricks@team2': 0, 'score@team1': 0, 'score@team2': 0 });
    // Counterclockwise turn order: s4, s3, s2, s1 (dealer s1, so s4 leads). Teams: s1+s3, s2+s4.
    expect(r.state.turn).toBe('s4');
    r.rig({ 'hand@s4': ['10H'], 'hand@s3': ['2H'], 'hand@s2': ['5S'], 'hand@s1': ['3H'] });
    r.play('s4', '10H', 'trick');
    r.play('s3', '2H', 'trick');
    r.play('s2', '5S', 'trick');
    expect(r.rs.trump).toBe('S');
    r.play('s1', '3H', 'trick');
    expect(r.state.counters).toMatchObject({ 'tens@team2': 1, 'tricks@team2': 1, 'score@team2': 1, 'score@team1': 0 });
    expect(r.rs.winners).toEqual(['s4', 's2']);
    expect(r.state.phase).toBe('ended');
  });

  it('Court Piece: setup pauses for the chosen trump; Kachuful rotates trump by round', () => {
    const r = room(court, 4);
    // Counterclockwise: dealer s1, after dealer = s4.
    expect(r.rs.prompt).toEqual({ kind: 'chooseTrump', seat: 's4' });
    expect(r.check('s4', mv('s4', r.hand('s4')[0]!.split('#')[0]!, 'trick')).verdict).toBe('block');
    expect(r.check('s1', mv('s1', r.hand('s1')[0]!.split('#')[0]!, 'trick')).verdict).toBe('block'); // GM playing their own hand: blocked like anyone
    expect(r.rule('s2', { type: 'chooseTrump', suit: 'H' }).ok).toBe(false);
    r.rule('s4', { type: 'chooseTrump', suit: 'H' });
    expect(r.rs.trump).toBe('H');
    expect(r.state.turn).toBe('s4');
    expect(r.rs.phase).toBe('play');

    const k = room(kachuful, 4);
    expect(k.rs.trump).toBe('S');
    expect(k.hand('s1')).toHaveLength(7);
  });
});
