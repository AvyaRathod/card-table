import { describe, expect, it } from 'vitest';
import { GameIntent, ROOM_INTENT_TYPES, RULES_ACTIONS, RULES_INTENT_TYPES, RulesAction, actionOf } from '../src';

describe('intent routing and action visibility', () => {
  it('routes every rules intent: the routing set and the action table both cover the whole union', () => {
    expect([...RULES_INTENT_TYPES].sort()).toEqual(Object.keys(RULES_ACTIONS).sort());
  });

  it('game, room and rules intents never share a type name', () => {
    const game = GameIntent.options.map((o) => o.shape.type.value);
    const all = [...game, ...ROOM_INTENT_TYPES, ...RULES_INTENT_TYPES];
    expect(new Set(all).size).toBe(all.length);
  });

  it('secret intents have no public action; reduced ones never carry card ids or votes', () => {
    expect(actionOf({ type: 'target', seat: 's2' })).toBeUndefined();
    expect(actionOf({ type: 'mark', n: 7 })).toBeUndefined();
    expect(actionOf({ type: 'claim', cards: ['AS#0', 'KS#0'], rank: 'A' })).toEqual({ type: 'claim', rank: 'A', count: 2 });
    expect(actionOf({ type: 'submit', cards: ['A1#0'] })).toEqual({ type: 'submit', count: 1 });
    expect(actionOf({ type: 'pick', group: 3 })).toEqual({ type: 'pick' });
    expect(actionOf({ type: 'answer', yes: true })).toEqual({ type: 'answer' });
  });

  it('every public action is a valid RulesAction', () => {
    const samples = { bid: { type: 'bid', amount: 130 }, pass: { type: 'pass' }, check: { type: 'check', seat: 's2', prize: 'line1' } } as const;
    for (const ri of Object.values(samples)) expect(RulesAction.parse(actionOf(ri))).toEqual(ri);
  });
});
