import type { GameState, RedactedEvent, ServerMsg } from '@cardtable/schema';
import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Room } from '../src/room';
import crazyJson from '../../../packages/rules/test/fixtures/08-crazy-eights.json';
import bluff from '../../../packages/rules/test/fixtures/05-bluff.json';
import { CHALLENGE_SECONDS } from '@cardtable/rules';
import { type Client, act, alarm, connect, expireTurn, started } from './helpers';

const id = (code: string) => `${code}#0`;
const crazy = (mode?: 'block' | 'warn') => {
  const def = JSON.parse(JSON.stringify(crazyJson));
  if (mode) def.rules[0].mode = mode;
  return def;
};
type Stub = DurableObjectStub<Room>;

/**
 * Test setup only: put these cards (codes like "8C") in these zones, give s1 the turn in the play phase, and persist
 * it as the seq-0 snapshot slot (valid while head < 50) so a cold restart rebuilds the rigged table.
 */
const rig = (stub: Stub, zones: Record<string, string[]>) =>
  runInDurableObject(stub, async (room: Room, ctx) => {
    const s = room.state!;
    const used = new Set(Object.values(zones).flat().map(id));
    const all = Object.fromEntries(Object.entries(s.zones).map(([k, z]) => [k, { cards: z.cards.filter((c) => !used.has(c.id)) }]));
    for (const [k, codes] of Object.entries(zones)) all[k] = { cards: codes.map((c) => ({ id: id(c), faceUp: k === 'discard' })) };
    room.state = { ...s, zones: all, turn: 's1' };
    room.rs = { ...room.rs!, phase: 'play', prompt: null, turnTarget: null, autoPasses: 0, chosenSuit: null };
    await ctx.storage.put({ 'snap:0000000000': room.state, rules: room.rs });
  });
/** Started game with rules: also drains each client's startup `rules` event, so later `until('rules')` sees new ones. */
async function begin(n: number, opts: Record<string, unknown>) {
  const r = await started(n, opts);
  for (const c of [r.gm, ...r.players]) await c.until('rules');
  return r;
}
const play = (code: string, seat: string, reqId: string) => act(reqId, { type: 'move', from: { zone: 'hand', seat }, to: { zone: 'discard' }, cards: { ids: [id(code)] } });
const roomState = (stub: Stub) => runInDurableObject(stub, (room: Room) => ({ state: room.state as GameState, rs: room.rs }));
/** Answer to `reqId`, which must be events. */
async function events(c: Client, reqId: string): Promise<RedactedEvent> {
  const m = await c.answer(reqId);
  if (m.type !== 'event') throw new Error(`rejected: ${m.type === 'reject' ? m.reason : m.type}`);
  return m.event;
}

describe('Crazy Eights through the room', () => {
  it('Warn (default): an illegal play goes through and every seat gets a ruleFlag', async () => {
    const { gm, p, stub } = await begin(1, { def: crazy() });
    await rig(stub, { 'hand@s1': ['5H', 'KH'], 'hand@s2': ['5D', 'KS', '9C'], discard: ['3H'] });
    gm.send(play('5H', 's1', 'a'));
    expect(await events(gm, 'a')).toMatchObject({ kind: 'moved', actor: 's1' });
    expect(await p.until('turn')).toMatchObject({ seat: 's2', actor: null });

    p.send(play('KS', 's2', 'b'));
    const mv = await events(p, 'b');
    expect(mv).toMatchObject({ kind: 'moved', actor: 's2' });
    for (const c of [gm, p]) expect(await c.until('ruleFlag')).toMatchObject({ verdict: 'warn', ruleIds: ['rule 1'], target: mv.seq, actor: null });
    expect(await gm.until('turn')).toMatchObject({ seat: 's1' });
  });

  it('Block: an illegal play is refused to the sender only', async () => {
    const { gm, p, stub } = await begin(1, { def: crazy('block') });
    await rig(stub, { 'hand@s1': ['5H', 'KH'], 'hand@s2': ['5D', 'KS', '9C'], discard: ['3H'] });
    gm.send(play('5H', 's1', 'a'));
    await events(gm, 'a');
    await p.until('turn');
    const before = (await roomState(stub)).state.seq;
    p.send(play('KS', 's2', 'b'));
    expect(await p.answer('b')).toMatchObject({ type: 'reject', reason: 'rule 1: not a legal play' });
    p.send(play('5D', 's2', 'c'));
    expect(await events(p, 'c')).toMatchObject({ kind: 'moved', seq: before + 1 });
    // The refusal committed nothing and never reached the GM.
    expect(await gm.until('moved')).toMatchObject({ seq: before + 1, actor: 's2' });
    expect(gm.all.some((m) => m.type === 'reject')).toBe(false);
  });

  it('8 → chooseSuit → the next play must match the chosen suit; no legal play → the rules draw for you', async () => {
    const { gm, p, stub } = await begin(1, { def: crazy('block') });
    await rig(stub, { 'hand@s1': ['8C', 'KD'], 'hand@s2': ['9S', '4S', '5D'], discard: ['3H'], draw: ['2D', '6C', '7C'] });
    gm.send(play('8C', 's1', 'a'));
    for (const c of [gm, p]) expect(await c.until('rules')).toMatchObject({ view: { prompt: { kind: 'chooseSuit', seat: 's1' } } });
    p.send(act('x', { type: 'chooseSuit', suit: 'H' }));
    expect(await p.answer('x')).toMatchObject({ type: 'reject', reason: "you can't chooseSuit now" });

    gm.send(act('s', { type: 'chooseSuit', suit: 'S' }));
    await events(gm, 's');
    const r = await p.until('rules');
    expect(r).toMatchObject({ actor: 's1', action: { type: 'chooseSuit', suit: 'S' }, view: { chosenSuit: 'S', prompt: null } });
    expect((await roomState(stub)).state.turn).toBe('s2');

    p.send(play('5D', 's2', 'b'));
    expect(await p.answer('b')).toMatchObject({ type: 'reject' });
    p.send(play('9S', 's2', 'c'));
    await events(p, 'c');
    // s1 holds only KD on 9S: no legal play → the rules draw one for s1 (system move) and pass the turn back.
    const drawn = await p.until('moved');
    expect(drawn).toMatchObject({ actor: null, from: { zone: 'draw' }, to: { zone: 'hand', seat: 's1' }, cards: [{ hidden: true }] });
    expect(await p.until('turn')).toMatchObject({ seat: 's2' });
    expect((await roomState(stub)).state.zones['hand@s1']!.cards.map((c) => c.id)).toEqual([id('KD'), id('7C')]);
  });

  it('empty hand → win → ended for everyone', async () => {
    const { gm, p, stub } = await begin(1, { def: crazy('block') });
    await rig(stub, { 'hand@s1': ['5H', 'KH'], 'hand@s2': ['5D'], discard: ['3H'] });
    gm.send(play('5H', 's1', 'a'));
    await p.until('turn');
    p.send(play('5D', 's2', 'b'));
    for (const c of [gm, p]) {
      expect(await c.until('ruleFlag')).toMatchObject({ verdict: 'note', messages: ['winner: s2'] });
      expect(await c.until('ended')).toMatchObject({ actor: null });
      expect(await c.until('rules')).toMatchObject({ view: { phase: 'over', winners: ['s2'] } });
    }
    expect((await roomState(stub)).state.phase).toBe('ended');
  });

  it('a cold restart mid-game keeps the rules state (pending suit choice) and play goes on', async () => {
    const { code, gm, p, gmWelcome, pWelcome, stub } = await begin(1, { def: crazy('block') });
    await rig(stub, { 'hand@s1': ['8C', 'KD'], 'hand@s2': ['9S', '4S', '5D'], discard: ['3H'] });
    gm.send(play('8C', 's1', 'a'));
    await p.until('rules');
    const before = await roomState(stub);
    expect(before.rs?.prompt).toEqual({ kind: 'chooseSuit', seat: 's1' });
    await evictDurableObject(stub);
    expect(await roomState(stub)).toEqual(before);

    const g2 = await connect(code, '10.0.0.1');
    g2.send({ type: 'hello', roomCode: code, seatToken: gmWelcome.seatToken, lastSeq: 0 });
    expect((await g2.next('welcome')).snapshot?.rules?.prompt).toEqual({ kind: 'chooseSuit', seat: 's1' });
    const p2 = await connect(code, '10.0.0.2');
    p2.send({ type: 'hello', roomCode: code, seatToken: pWelcome.seatToken, lastSeq: 0 });
    await p2.next('welcome');
    g2.send(act('s', { type: 'chooseSuit', suit: 'S' }));
    await events(g2, 's');
    p2.send(play('5D', 's2', 'b'));
    expect(await p2.answer('b')).toMatchObject({ type: 'reject', reason: 'rule 1: not a legal play' });
    p2.send(play('9S', 's2', 'c'));
    expect(await events(p2, 'c')).toMatchObject({ kind: 'moved' });
  });

  it('the turn timer advances through the pattern: an open suit prompt is dropped and the next seat plays', async () => {
    const { gm, p, stub } = await begin(1, { def: crazy('block'), turnSeconds: 30 });
    await rig(stub, { 'hand@s1': ['8C', 'KD'], 'hand@s2': ['9S', '4S', '5D'], discard: ['3H'] });
    gm.send(play('8C', 's1', 'a'));
    await p.until('rules');
    await expireTurn(stub);
    await runDurableObjectAlarm(stub);
    expect(await p.until('ruleFlag')).toMatchObject({ verdict: 'note', messages: ['time ran out for s1'] });
    expect(await p.until('turn')).toMatchObject({ seat: 's2', actor: null });
    const { rs } = await roomState(stub);
    expect(rs).toMatchObject({ prompt: null, phase: 'play', turnTarget: null });
    p.send(play('5D', 's2', 'b')); // nothing chosen: 5D on 8C is still illegal, 9S/4S aren't either, but the turn is s2's
    expect(await p.answer('b')).toMatchObject({ type: 'reject', reason: 'rule 1: not a legal play' });
  });

  it('caps rule-triggered intents per user intent: logs, stops, and the GM can carry on', async () => {
    const { gm, p, stub } = await begin(1, { def: crazy() });
    await rig(stub, { 'hand@s1': ['5H', 'KH'], 'hand@s2': ['5D'], discard: ['3H'] });
    await runInDurableObject(stub, (room) => void (room.maxRuleIntents = 0));
    gm.send(play('5H', 's1', 'a'));
    expect(await gm.until('ruleFlag')).toMatchObject({ verdict: 'note', messages: ['rules stopped after 0 automatic moves; the GM takes over'] });
    expect((await roomState(stub)).state.turn).toBe('s1');
    gm.send(act('t', { type: 'setTurn', seat: 's2' }));
    expect(await events(gm, 't')).toMatchObject({ kind: 'turn', seat: 's2', actor: 's1' });
    p.send(play('5D', 's2', 'b'));
    expect(await events(p, 'b')).toMatchObject({ kind: 'moved' });
  });
});

describe('Bluff through the room', () => {
  it('a claim stays hidden from everyone until a challenge flips it; the liar takes the stack', async () => {
    const { gm, players, stub } = await begin(2, { def: bluff });
    const [p2, p3] = players as [Client, Client];
    const card = (await roomState(stub)).state.zones['hand@s1']!.cards[0]!.id;
    const rank = card.startsWith('A') ? 'K' : 'A'; // always a lie
    gm.send(act('c', { type: 'claim', cards: [card], rank }));
    expect(await events(gm, 'c')).toMatchObject({ kind: 'moved', actor: 's1', to: { zone: 'centre' }, cards: [{ hidden: true }] });
    for (const c of [p2, p3]) {
      expect(await c.until('moved')).toMatchObject({ actor: 's1', cards: [{ hidden: true }] });
      expect(await c.until('rules')).toMatchObject({ actor: 's1', action: { type: 'claim', rank, count: 1 }, view: { phase: 'window', claim: { seat: 's1', rank, count: 1 } } });
      expect(JSON.stringify(c.all).includes(card)).toBe(false);
    }

    p2.send(act('x', { type: 'challenge' }));
    const shown = { kind: 'flipped', actor: null, zone: { zone: 'centre' }, cards: [{ id: card, faceUp: true }] };
    expect(await events(p2, 'x')).toMatchObject(shown);
    for (const c of [gm, p3]) expect(await c.until('flipped')).toMatchObject(shown);
    for (const c of [gm, p2, p3]) {
      expect(await c.until('flipped')).toMatchObject({ cards: [{ hidden: true }] });
      expect(await c.until('moved')).toMatchObject({ actor: null, from: { zone: 'centre' }, to: { zone: 'hand', seat: 's1' } });
    }
    const { state, rs } = await roomState(stub);
    expect(state.zones['hand@s1']!.cards.some((c) => c.id === card)).toBe(true);
    expect(state.zones.centre!.cards).toEqual([]);
    expect(state.turn).toBe('s2');
    expect(rs).toMatchObject({ phase: 'play', claim: null });
  });

  it('the challenge window has its own 20s deadline (no turn timer set); on expiry the claim stands and the next seat plays', async () => {
    const { gm, players, stub } = await begin(2, { def: bluff });
    const [p2] = players as [Client, Client];
    expect(await alarm(stub)).toBeNull(); // turnSeconds null: nothing ticks before the claim
    const card = (await roomState(stub)).state.zones['hand@s1']!.cards[0]!.id;
    const before = Date.now();
    gm.send(act('c', { type: 'claim', cards: [card], rank: 'K' }));
    await events(gm, 'c');
    await p2.until('rules');
    const at = (await alarm(stub))!;
    expect(at).toBeGreaterThanOrEqual(before + CHALLENGE_SECONDS * 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + CHALLENGE_SECONDS * 1000);
    p2.send(act('p', { type: 'pass' })); // one pass does not close the window or move the deadline
    await events(p2, 'p');
    expect(await alarm(stub)).toBe(at);

    await expireTurn(stub);
    await runDurableObjectAlarm(stub);
    expect(await p2.until('ruleFlag')).toMatchObject({ verdict: 'note', messages: ['nobody called bluff in time: the claim stands'] });
    expect(await p2.until('turn')).toMatchObject({ seat: 's2', actor: null });
    const { state, rs } = await roomState(stub);
    expect(state.zones.centre!.cards.map((c) => c.id)).toEqual([card]);
    expect(rs).toMatchObject({ phase: 'play', claim: { seat: 's1', rank: 'K' } });
    expect(await alarm(stub)).toBeNull(); // window closed, no turn timer: the room may sleep
  });

  it('a turn timer still runs between claims; the window deadline replaces it while open', async () => {
    const { gm, players, stub } = await begin(2, { def: bluff, turnSeconds: 60 });
    const [p2, p3] = players as [Client, Client];
    const turnAt = (await alarm(stub))!;
    expect(turnAt).toBeGreaterThan(Date.now() + 50_000);
    const card = (await roomState(stub)).state.zones['hand@s1']!.cards[0]!.id;
    gm.send(act('c', { type: 'claim', cards: [card], rank: 'K' }));
    await events(gm, 'c');
    expect(await alarm(stub)).toBeLessThanOrEqual(Date.now() + CHALLENGE_SECONDS * 1000);
    p2.send(act('p', { type: 'pass' }));
    await events(p2, 'p');
    p3.send(act('q', { type: 'pass' }));
    expect(await events(p3, 'q')).toMatchObject({ kind: 'turn', seat: 's2' }); // the last pass closes the window
    expect(await alarm(stub)).toBeGreaterThan(Date.now() + 50_000); // back to the 60s turn timer
  });
});
