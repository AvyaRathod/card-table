import { sameMatch, sameSymbols } from '@cardtable/rules';
import { sameSameDef } from '@cardtable/templates';
import type { RulesView } from '@cardtable/schema';
import { runInDurableObject } from 'cloudflare:test';
import { expect, it } from 'vitest';
import type { Room } from '../src/room';
import { type Client, act, alarm, started } from './helpers';

type Same = NonNullable<RulesView['same']>;
const sameWhere = async (c: Client, ok: (g: Same) => boolean): Promise<Same> => {
  for (;;) {
    const e = await c.until('rules');
    if (e.kind === 'rules' && e.view.same && ok(e.view.same)) return e.view.same;
  }
};

it('Same Same through the room: a race, a stale tap, a real 2-second wait, and no phone is told a coming card', async () => {
  const r = await started(1, { def: sameSameDef() });
  const [gm, p] = [r.gm, ...r.players] as [Client, Client];
  const g = await sameWhere(p, (v) => v.n === 1);
  await sameWhere(gm, (v) => v.n === 1);
  expect(await alarm(r.stub)).toBeGreaterThan(Date.now() + 25_000);
  const hit = (v: Same, seat: string) => ({ type: 'same' as const, card: v.centre!, symbol: sameMatch(v.centre!, v.tops[seat]!) });
  p.send(act('p1', hit(g, 's2')));
  const next = await sameWhere(gm, (v) => v.n === 2);
  expect(next).toMatchObject({ last: { seat: 's2', card: g.centre }, won: { s1: 1, s2: 2 } });

  gm.send(act('late', hit(g, 's1')));
  const bad = sameSymbols(next.centre!).find((s) => s !== sameMatch(next.centre!, next.tops.s1!))!;
  gm.send(act('bad', { type: 'same', card: next.centre!, symbol: bad }));
  expect(await sameWhere(gm, (v) => v.misses.s1 === 1)).toMatchObject({ n: 2 });
  gm.send(act('soon', hit(next, 's1')));
  await new Promise((ok) => setTimeout(ok, 2100));
  expect(await runInDurableObject(r.stub, (room: Room) => room.rs!.same!.n)).toBe(2);
  gm.send(act('g2', hit(next, 's1')));
  expect(await sameWhere(p, (v) => v.n === 3)).toMatchObject({ won: { s1: 2, s2: 2 } });

  p.send({ type: 'resync', fromSeq: 0 });
  await p.next('snapshot');
  const pile = await runInDurableObject(r.stub, (room: Room) => room.rs!.same!.pile);
  expect(pile).toHaveLength(17);
  for (const c of [gm, p]) {
    const seen = JSON.stringify(c.all);
    expect(seen).not.toContain('"pile"');
    expect(seen).not.toContain('"until"');
    expect(pile.filter((n) => seen.includes(`"S${n}#0"`))).toEqual([]);
  }
});
