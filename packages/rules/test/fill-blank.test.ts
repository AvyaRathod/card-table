import { describe, expect, it } from 'vitest';
import { engine } from '@cardtable/engine';
import { allowedIntents, skipTurn, viewOf } from '../src';
import { room } from './harness';

/** Fill the Blank as packages/templates builds it, with a small made-up pack: `prompts[i]` = blanks on prompt i. */
const def = (turn: Record<string, unknown> = {}, prompts = [1, 1, 1, 1, 1, 1], answers = 80) => {
  const pile = (id: string) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} });
  return {
    schema: 1,
    id: 'fill-blank',
    name: 'Fill the Blank',
    players: { min: 3, max: 10 },
    deck: { base: 'text', pack: 'test', prompts, answers },
    zones: [
      pile('answers'),
      pile('prompts'),
      { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
      pile('submitted'),
      pile('usedAnswers'),
      pile('usedPrompts'),
      { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: {} },
    ],
    setup: [
      { move: { from: 'answers', to: 'prompts', count: prompts.length } },
      { shuffle: 'answers' },
      { shuffle: 'prompts' },
      { deal: { from: 'answers', to: 'hand', count: 7 } },
      { move: { from: 'prompts', to: 'prompt', count: 1, faceUp: true } },
    ],
    turns: { order: 'clockwise', enforce: true },
    turn: { pattern: 'judge', target: 3, ...turn },
    counters: [],
  };
};

type R = ReturnType<typeof room>;
const j = (r: R) => r.rs.judge!;
const zone = (r: R, key: string) => r.state.zones[key]!.cards;
/** Everyone who must submits their top card(s). */
const submitAll = (r: R) => {
  for (const s of ['s1', 's2', 's3', 's4'].filter((s) => r.state.zones[`hand@${s}`] && allowedIntents(r.def, r.state, r.rs, s).length))
    expect(r.rule(s, { type: 'submit', cards: r.hand(s).slice(-j(r).blanks) }).ok).toBe(true);
};

describe('Fill the Blank (judge pattern)', () => {
  it('full round: secret submissions, anonymous reveal, judge picks, owner scores, hands refill, judge rotates', () => {
    const r = room(def(), 4, 3);
    expect(r.rs.phase).toBe('play');
    expect(j(r).judge).toBe('s1');
    expect(r.state.turn).toBe('s1');
    expect(['s1', 's2', 's3', 's4'].map((s) => r.hand(s).length)).toEqual([7, 7, 7, 7]);
    const prompt = j(r).prompt!;
    expect(zone(r, 'prompt')).toEqual([{ id: prompt, faceUp: true }]);

    // The judge plays no card; everyone else does.
    expect(allowedIntents(r.def, r.state, r.rs, 's1')).toEqual([]);
    const card2 = r.hand('s2')[0]!;
    expect(r.rule('s2', { type: 'submit', cards: [card2] }).ok).toBe(true);
    expect(r.rule('s2', { type: 'submit', cards: [r.hand('s2')[0]!] })).toMatchObject({ ok: false });
    expect(viewOf(r.rs).judge).toMatchObject({ submitted: ['s2'], groups: null });
    expect(r.rule('s3', { type: 'submit', cards: [r.hand('s3')[0]!] }).ok).toBe(true);
    expect(r.rs.phase).toBe('play');
    expect(r.rule('s4', { type: 'submit', cards: [r.hand('s4')[0]!] }).ok).toBe(true);

    // All in: shuffled, then turned face up for everyone.
    expect(r.rs.phase).toBe('window');
    const kinds = r.events.slice(-3).map((e) => e.kind);
    expect(kinds).toEqual(['moved', 'shuffled', 'flipped']);
    expect(zone(r, 'submitted').every((c) => c.faceUp)).toBe(true);
    const groups = j(r).groups!;
    expect(groups).toHaveLength(3);
    expect(groups.flat().sort()).toEqual(zone(r, 'submitted').map((c) => c.id).sort());

    // Only the judge picks.
    expect(r.rule('s2', { type: 'pick', group: 0 })).toMatchObject({ ok: false });
    const g = groups.findIndex((x) => x[0] === card2);
    expect(r.rule('s1', { type: 'pick', group: g }).ok).toBe(true);
    expect(j(r).scores).toEqual({ s1: 0, s2: 1, s3: 0, s4: 0 });
    expect(j(r).last).toEqual({ prompt, winners: [{ seat: 's2', cards: [card2] }] });

    // Next round: table cleared, hands back to 7, new prompt, next judge.
    expect(r.rs.round).toBe(2);
    expect(r.rs.phase).toBe('play');
    expect(j(r).judge).toBe('s2');
    expect(r.state.turn).toBe('s2');
    expect(j(r).prompt).not.toBe(prompt);
    expect(zone(r, 'submitted')).toEqual([]);
    expect(zone(r, 'usedPrompts').map((c) => c.id)).toEqual([prompt]);
    expect(['s1', 's2', 's3', 's4'].map((s) => r.hand(s).length)).toEqual([7, 7, 7, 7]);
    expect(allowedIntents(r.def, r.state, r.rs, 's1')).toEqual([{ type: 'submit' }]);
  });

  it('keeps hands and who-played-what secret until the pick', () => {
    const r = room(def(), 3, 5);
    const card = r.hand('s2')[0]!;
    r.rule('s2', { type: 'submit', cards: [card] });
    const move = r.events.at(-1)!;
    expect(move.kind).toBe('moved');
    // s3 and the judge see a face-down card leave s2's hand, never which.
    for (const viewer of ['s1', 's3']) {
      const snap = engine.redactState(r.state, viewer);
      expect(JSON.stringify(snap)).not.toContain(card);
      expect(JSON.stringify(engine.redactEvent(move, viewer, r.state))).not.toContain(card);
      expect(JSON.stringify(snap.zones['hand@s2'])).not.toMatch(/A\d+#/);
    }
    // The public view says who is done, not with what.
    const v = JSON.stringify(viewOf(r.rs));
    expect(v).not.toContain(card);
    expect(v).not.toContain('subs');
    // Generic moves can't touch the game's piles.
    expect(r.check('s3', { type: 'move', from: { zone: 'hand', seat: 's3' }, to: { zone: 'submitted' }, cards: { ids: [r.hand('s3')[0]!] } }).verdict).toBe('block');

    r.rule('s3', { type: 'submit', cards: [r.hand('s3')[0]!] });
    // Revealed: the groups carry no owners.
    const view = viewOf(r.rs).judge!;
    expect(view.groups!.flat()).toContain(card);
    expect(JSON.stringify(view)).not.toMatch(/"s[23]"[^\]]*#/);
    expect(view.last).toBeNull();
  });

  it('two-blank prompts take two cards, in order', () => {
    const r = room(def({}, [2, 2, 2]), 3, 1);
    expect(j(r).blanks).toBe(2);
    const [a, b] = r.hand('s2');
    expect(r.rule('s2', { type: 'submit', cards: [a!] })).toMatchObject({ ok: false, reason: 'pick 2 cards' });
    expect(r.rule('s2', { type: 'submit', cards: [a!, a!] })).toMatchObject({ ok: false });
    expect(r.rule('s2', { type: 'submit', cards: [b!, a!] }).ok).toBe(true);
    r.rule('s3', { type: 'submit', cards: r.hand('s3').slice(0, 2) });
    expect(j(r).groups).toContainEqual([b, a]);
    expect(r.hand('s2')).toHaveLength(5);
    const g = j(r).groups!.findIndex((x) => x[0] === b);
    r.rule('s1', { type: 'pick', group: g });
    expect(j(r).last!.winners).toEqual([{ seat: 's2', cards: [b, a] }]);
    expect(r.hand('s2')).toHaveLength(7);
  });

  it('judge rotates every round and the game ends at the target score', () => {
    const r = room(def({ target: 2 }), 3, 9);
    const judges: string[] = [];
    for (let guard = 0; r.rs.phase !== 'over'; guard++) {
      expect(guard).toBeLessThan(10);
      judges.push(j(r).judge!);
      submitAll(r);
      // The judge always picks s2's card (when s2 isn't judging), else s3's.
      const fav = j(r).judge === 's2' ? 's3' : 's2';
      const favGroup = j(r).groups!.findIndex((g) => r.events.some((e) => e.kind === 'moved' && e.from.seat === fav && e.cards.some((c) => c.id === g[0])));
      expect(favGroup).toBeGreaterThanOrEqual(0);
      r.rule(j(r).judge!, { type: 'pick', group: favGroup });
    }
    expect(judges).toEqual(['s1', 's2', 's3']);
    expect(j(r).scores).toEqual({ s1: 0, s2: 2, s3: 1 });
    expect(r.rs.winners).toEqual(['s2']);
    expect(r.state.phase).toBe('ended');
  });

  it('Rando plays a random card each round and can win it', () => {
    const r = room(def({ rando: true }), 3, 2);
    expect(j(r).scores).toEqual({ s1: 0, s2: 0, s3: 0, rando: 0 });
    expect(zone(r, 'submitted')).toHaveLength(1);
    expect(viewOf(r.rs).judge!.submitted).toEqual(['rando']);
    submitAll(r);
    expect(j(r).groups).toHaveLength(3);
    const randoGroup = j(r).groups!.findIndex((g) => !r.events.some((e) => e.kind === 'moved' && e.from.zone === 'hand' && e.cards.some((c) => c.id === g[0])));
    r.rule('s1', { type: 'pick', group: randoGroup });
    expect(j(r).scores.rando).toBe(1);
    expect(j(r).last!.winners[0]!.seat).toBe('rando');
    expect(zone(r, 'submitted')).toHaveLength(1); // Rando's card for round 2
  });

  it('vote mode: everyone plays and votes, never for their own card; most votes scores', () => {
    const r = room(def({ vote: true }), 3, 4);
    expect(allowedIntents(r.def, r.state, r.rs, 's1')).toEqual([{ type: 'submit' }]);
    const mine = Object.fromEntries(['s1', 's2', 's3'].map((s) => [s, r.hand(s)[0]!]));
    for (const s of ['s1', 's2', 's3']) r.rule(s, { type: 'submit', cards: [mine[s]!] });
    expect(r.rs.phase).toBe('window');
    const groupOf = (s: string) => j(r).groups!.findIndex((g) => g[0] === mine[s]);
    expect(r.rule('s1', { type: 'pick', group: groupOf('s1') })).toMatchObject({ ok: false });
    r.rule('s1', { type: 'pick', group: groupOf('s3') });
    r.rule('s2', { type: 'pick', group: groupOf('s3') });
    expect(JSON.stringify(viewOf(r.rs))).not.toContain('votes');
    expect(viewOf(r.rs).judge!.voted).toEqual(['s1', 's2']);
    r.rule('s3', { type: 'pick', group: groupOf('s1') });
    expect(j(r).scores).toEqual({ s1: 0, s2: 0, s3: 1 });
    expect(r.rs.round).toBe(2);
  });

  it('time out: late players get a card played for them, then the first card wins', () => {
    const r = room(def(), 3, 6);
    r.rule('s2', { type: 'submit', cards: [r.hand('s2')[0]!] });
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.phase).toBe('window');
    expect(r.hand('s3')).toHaveLength(6);
    expect(j(r).groups).toHaveLength(2);
    r.take(skipTurn(r.def, r.state, r.rs));
    r.drain();
    expect(r.rs.round).toBe(2);
    expect(Object.values(j(r).scores).reduce((a, b) => a + b)).toBe(1);
  });

  it('reshuffles used answers when the deck runs low', () => {
    const r = room(def({ target: 50 }, [1, 1], 24), 3, 8);
    for (let round = 1; round <= 6; round++) {
      submitAll(r);
      r.rule(j(r).judge!, { type: 'pick', group: 0 });
      expect(['s1', 's2', 's3'].map((s) => r.hand(s).length)).toEqual([7, 7, 7]);
      expect(j(r).prompt).toBeTruthy();
    }
  });

  it('custom answers only, smallest deck (28): rounds keep refilling 7-card hands from the custom cards', () => {
    const custom = Array.from({ length: 28 }, (_, i) => `Custom ${i}`);
    const r = room({ ...def({ rando: true, target: 50 }, [1, 2, 1], 28), deck: { base: 'text', pack: 'test', prompts: [1, 2, 1], answers: 28, customAnswers: custom } }, 3, 4);
    for (let round = 1; round <= 12; round++) {
      submitAll(r);
      expect(r.rule(j(r).judge!, { type: 'pick', group: 0 }).ok).toBe(true);
      expect(['s1', 's2', 's3'].map((s) => r.hand(s).length)).toEqual([7, 7, 7]);
      // Every answer id points into the 28 custom cards.
      for (const s of ['s1', 's2', 's3']) for (const id of r.hand(s)) expect(Number(/^A(\d+)#0$/.exec(id)![1])).toBeLessThan(28);
    }
    expect(r.rs.round).toBe(13);
  });
});
