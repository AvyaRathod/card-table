import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { RulesView, perSeat, perSeatKeys, redactRulesView } from '../src';

/** The schema under optional/nullable wrappers. */
const unwrap = (s: z.core.$ZodType): z.core.$ZodType => (s instanceof z.ZodOptional || s instanceof z.ZodNullable ? unwrap(s.unwrap()) : s);

describe('RulesView visibility', () => {
  it('declares Mafia secrets, Housie tickets and Cabo cards per seat', () => {
    expect(perSeatKeys(RulesView.shape).sort()).toEqual(['ballots', 'boards', 'caboMine', 'choices', 'drafts', 'fleets', 'hands', 'imposterMine', 'kriegMine', 'lies', 'received', 'secret', 'sides', 'slots', 'tickets', 'words']);
  });

  it('every top-level seat-keyed record is declared per seat (a new one cannot be forgotten)', () => {
    const records = Object.entries(RulesView.shape)
      .filter(([, s]) => unwrap(s) instanceof z.ZodRecord)
      .map(([k]) => k);
    expect(records.filter((k) => !perSeatKeys(RulesView.shape).includes(k))).toEqual([]);
  });

  it('keeps only the viewer’s own entry of each per-seat record', () => {
    const view = { phase: 'play', tickets: { s1: 'T1', s2: 'T2' }, secret: { s1: 'mafia', s2: 'doctor' } };
    expect(redactRulesView(view, 's2')).toEqual({ phase: 'play', tickets: { s2: 'T2' }, secret: { s2: 'doctor' } });
    expect(redactRulesView(view, 's9')).toEqual({ phase: 'play', tickets: {}, secret: {} });
    expect(redactRulesView(null, 's1')).toBeNull();
  });

  it('protects a newly declared private field with no other change', () => {
    const Extended = z.strictObject({ ...RulesView.shape, peeks: perSeat(z.record(z.string(), z.array(z.string())).optional()) });
    const keys = perSeatKeys(Extended.shape);
    expect(keys).toContain('peeks');
    const out = redactRulesView({ peeks: { s1: ['AS'], s2: ['KD'] }, round: 1 }, 's1', keys);
    expect(out).toEqual({ peeks: { s1: ['AS'] }, round: 1 });
  });
});
