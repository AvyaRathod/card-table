import { type SeatId, parseCardId, redactRulesView } from '@cardtable/schema';
import { engine } from '@cardtable/engine';
import { describe, expect, it } from 'vitest';
import { deadline, skipTurn, viewOf } from '../src';
import { id, room } from './harness';

/** packages/templates germanWhist (rules can't import templates). */
const def = {
  schema: 1,
  id: 'german-whist',
  name: 'German Whist',
  players: { min: 2, max: 2 },
  deck: { base: 'standard52', copies: 1, jokers: 0 },
  zones: [
    { id: 'draw', owner: 'table', layout: 'stack', visibility: 'none', perms: {} },
    { id: 'up', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
    { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: { take: 'owner', put: 'owner', reorder: 'owner' } },
    { id: 'trick', owner: 'table', layout: 'spread', visibility: 'all', perms: { put: 'any' } },
    { id: 'won', owner: 'each', layout: 'stack', visibility: 'none', perms: {} },
  ],
  setup: [{ shuffle: 'draw' }, { deal: { from: 'draw', to: 'hand', count: 13 } }, { move: { from: 'draw', to: 'up', count: 1, faceUp: true } }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'trick', trickZone: 'trick', wonZone: 'won', whist: true },
  counters: [],
  cardOrder: { ace: 'high' },
  rules: [{ id: 'follow suit', mode: 'block', legal: { any: [{ cmp: [{ count: 'up' }, 'gt', 0] }, { followsSuit: true }] } }],
};
type Room = ReturnType<typeof room>;
const cards = (r: Room, zone: string) => r.state.zones[zone]!.cards.map((c) => c.id);
const timeUp = (r: Room) => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
/** The first card of the player to move that the rules let through. */
const playAny = (r: Room) => {
  const seat = r.state.turn!;
  const ok = r.hand(seat).some((c) => r.act(seat, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'trick' }, cards: { ids: [c] } }).verdict !== 'block');
  expect(ok).toBe(true);
};

describe('German Whist (trick + whist contract)', () => {
  it('the first card turned up names trump for the whole game', () => {
    const r = room(def, 2, 3);
    const up = parseCardId(cards(r, 'up')[0]!);
    expect(r.rs.trump).toBe(up.suit);
    expect(cards(r, 'draw')).toHaveLength(25);
    expect(r.state.zones['up']!.cards[0]!.faceUp).toBe(true);
    for (let i = 0; i < 10; i++) playAny(r);
    expect(r.rs.trump).toBe(up.suit);
  });

  it('first half: any card may be played; the winner takes the turned-up card, the loser the next one, unseen', () => {
    const r = room(def, 2, 1);
    r.rig({ 'hand@s1': ['9H', '3C'], 'hand@s2': ['2H', 'KS', '4D'], up: ['7D'], draw: ['5S', 'QC', '8C'] });
    r.rs = { ...r.rs, trump: 'D' };
    expect(r.play('s1', '9H', 'trick').verdict).toBe('ok');
    expect(r.play('s2', 'KS', 'trick').verdict).toBe('ok'); // holds 2H, needn't follow
    expect(r.hand('s1')).toEqual([id('3C'), id('7D')]);
    expect(r.hand('s2')).toEqual([id('2H'), id('4D'), id('8C')]);
    expect(cards(r, 'up')).toEqual([id('QC')]);
    expect(r.rs.whist).toEqual({ stage: 'collect', won: {} }); // doesn't count
    expect(r.state.turn).toBe('s1');
    // The other phone never learns the loser's card.
    expect(JSON.stringify(engine.redactState(r.state, 's1'))).not.toContain(id('8C'));
    // A trump beats the suit led.
    r.play('s1', '3C', 'trick');
    r.play('s2', '4D', 'trick');
    expect(r.state.turn).toBe('s2');
    expect(r.hand('s2')).toContain(id('QC'));
  });

  it('second half: suit must be followed, tricks count, and the winner of the last first-half trick leads', () => {
    const r = room(def, 2, 1);
    r.rig({ 'hand@s1': ['9H', '3C'], 'hand@s2': ['AH', '4C'], up: ['7D'], draw: ['5C'] });
    r.state = { ...r.state, zones: { ...r.state.zones, draw: { cards: r.state.zones.draw!.cards.slice(-1) }, 'hand@s1': { cards: r.state.zones['hand@s1']!.cards.slice(-2) } } };
    r.rs = { ...r.rs, trump: 'D' };
    r.play('s1', '9H', 'trick');
    r.play('s2', 'AH', 'trick');
    expect(r.rs.whist!.stage).toBe('final');
    expect(r.state.turn).toBe('s2');
    r.play('s2', '4C', 'trick');
    r.play('s1', '3C', 'trick');
    expect(r.rs.whist!.won).toEqual({ s2: 1 });
    r.play('s2', '7D', 'trick');
    r.play('s1', '5C', 'trick');
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s2']);

    const f = room(def, 2, 1);
    f.rig({ 'hand@s1': ['9H'], 'hand@s2': ['2H', 'KS'] });
    f.state = { ...f.state, zones: { ...f.state.zones, up: { cards: [] }, draw: { cards: [] } } };
    f.rs = { ...f.rs, whist: { stage: 'final', won: {} } };
    f.play('s1', '9H', 'trick');
    expect(f.play('s2', 'KS', 'trick').verdict).toBe('block');
    expect(f.play('s2', '2H', 'trick').verdict).toBe('ok');
  });

  it('whole games: 26 tricks, 13 count, no tie, no card lost; the clock alone can finish one too; replays are the same', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const r = room(def, 2, seed);
      for (let i = 0; i < 52; i++) {
        expect(r.hand('s1').length + (r.rs.trick.some((t) => t.seat === 's1') ? 1 : 0)).toBe(r.hand('s2').length + (r.rs.trick.some((t) => t.seat === 's2') ? 1 : 0));
        if (seed % 2) playAny(r);
        else timeUp(r);
      }
      expect(r.state.phase).toBe('ended');
      expect(Object.values(r.rs.whist!.won).reduce((a, b) => a + b, 0)).toBe(13);
      expect(r.rs.winners).toHaveLength(1);
      expect(cards(r, 'won@s1').length + cards(r, 'won@s2').length).toBe(52);
    }
    const play = () => {
      const r = room(def, 2, 7);
      for (let i = 0; i < 30; i++) timeUp(r);
      return { events: r.events, rs: r.rs, log: r.log };
    };
    expect(play()).toEqual(play());
  });

  it('nobody takes cards from the stock by hand; a player who leaves hands the game to the other', () => {
    const r = room(def, 2, 1);
    const take = (zone: string) => r.check('s2', { type: 'move', from: { zone }, to: { zone: 'hand', seat: 's2' }, cards: { top: 1 } }).verdict;
    expect([take('draw'), take('up')]).toEqual(['block', 'block']);
    playAny(r);
    r.act('s1', { type: 'remove', seat: 's2' as SeatId });
    expect(r.state.phase).toBe('ended');
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('the view is public and the turn timer is the room’s', () => {
    const r = room(def, 2, 1);
    expect(redactRulesView(viewOf(r.rs), 's2')).toEqual(viewOf(r.rs));
    expect(deadline(r.rs, 30)).toEqual({ key: 'turn', seconds: 30 });
  });
});
