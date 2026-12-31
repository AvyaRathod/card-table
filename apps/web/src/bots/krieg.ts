import { KRIEG_CELLS, KRIEG_COLS, KRIEG_MISSIONS, KRIEG_ORDERS, KRIEG_REACH, KRIEG_TURNS, KRIEG_UNITS, kriegDistance, kriegGoals, kriegGround, kriegReach, kriegRoute } from '@cardtable/rules';
import type { KriegOrder, RulesView } from '@cardtable/schema';
import type { BotLevel } from '.';

type Mine = NonNullable<RulesView['kriegMine']>[string];
const GENERAL = 8;
const ALL = Array.from({ length: KRIEG_CELLS }, (_, c) => c);
const any = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
const open = (c: number) => ['open', 'bridge', 'ford'].includes(kriegGround(c));

/**
 * Orders for the computer's army, from its own side of the view only (`mine`: what its phone would be sent). Easy often
 * wanders; medium marches on its mission; hard also keeps its General close, sets up its guns and charges when it pays.
 */
export function kriegOrders(level: BotLevel, mine: Mine, red: boolean, turn: number): KriegOrder[] {
  const units = mine.units.flatMap((u, i) => (u ? [{ ...u, i, kind: KRIEG_UNITS[i]!.kind }] : []));
  const army = units.filter((u) => u.i !== GENERAL);
  const turns = (u: (typeof units)[number], to: number) => kriegRoute(u.kind, u.at, to)?.turns ?? 99;
  const goals = kriegGoals(mine.mission, red);
  const wanted: { unit: number; to: number; worth: number }[] = [];
  const want = (unit: number, to: number, worth: number) => wanted.push({ unit, to, worth });

  if (level === 'easy')
    for (const u of [...units].sort(() => Math.random() - 0.5).slice(0, 2)) want(u.i, Math.random() < 0.55 ? any(goals) : any([...kriegReach(u.kind, u.at).keys(), u.at]), Math.random());
  else {
    // The squares to hold, nearest first, and two units for each (one will do for "break through").
    const near = (c: number) => army.reduce((n, u) => n + turns(u, c), 0);
    const picked = [...goals].sort((a, b) => near(a) - near(b)).slice(0, KRIEG_MISSIONS[mine.mission]!.need + (mine.mission === 3 ? 2 : 0));
    const free = new Set(army.filter((u) => u.kind !== 'guns'));
    for (const each of mine.mission === 3 ? [1] : [1, 2])
      for (const to of picked) {
        const u = [...free].sort((a, b) => turns(a, to) - turns(b, to))[0];
        if (!u) continue;
        free.delete(u);
        want(u.i, to, each === 1 ? 6 : 4);
      }
    if (level === 'hard') {
      const middle = picked[0]!;
      const seen = mine.foes.filter((f) => !f.age);
      for (const u of army) {
        if (u.kind === 'guns') {
          // Guns fire from where they stand: stay while there is something to fire at, else find a spot two squares off.
          const target = seen.some((f) => kriegDistance(f.at, u.at) <= 3);
          const spot = ALL.filter((c) => kriegDistance(c, middle) === 2 && kriegGround(c) !== 'river' && !goals.includes(c) && turns(u, c) < 99).sort((a, b) => turns(u, a) + (open(a) ? 1 : 0) - turns(u, b) - (open(b) ? 1 : 0))[0];
          want(u.i, target || spot === undefined ? u.at : spot, 3);
        } else if (u.strength > 1 && !goals.includes(u.at)) {
          const prey = seen.find((f) => kriegReach(u.kind, u.at).has(f.at) && f.kind !== 'general' && (goals.includes(f.at) || (u.kind === 'cavalry' && open(f.at)) || f.kind === 'guns'));
          if (prey) want(u.i, prey.at, 8);
        }
      }
      // The General follows, a little behind and out of reach.
      const g = units.find((u) => u.i === GENERAL);
      if (g && army.some((u) => kriegDistance(u.at, g.at) > KRIEG_REACH - 1)) {
        const score = (c: number) => army.filter((u) => kriegDistance(u.at, c) > KRIEG_REACH - 1).length * 3 + seen.filter((f) => kriegDistance(f.at, c) < 4).length * 6 + (red ? 1 : -1) * Math.floor(c / KRIEG_COLS) * 0.1;
        want(GENERAL, [g.at, ...kriegReach('general', g.at).keys()].sort((a, b) => score(a) - score(b))[0]!, 5);
      }
    }
  }
  // Only what would change a unit's plan, best first; nothing that can no longer arrive.
  const orders = new Map<number, number>();
  for (const w of wanted.sort((a, b) => b.worth - a.worth)) {
    const u = units.find((x) => x.i === w.unit)!;
    if (orders.has(w.unit) || orders.size >= KRIEG_ORDERS) continue;
    if ((u.next ?? u.to) === w.to || turns(u, w.to) > KRIEG_TURNS + 1 - turn) continue;
    orders.set(w.unit, w.to);
  }
  return [...orders].map(([unit, to]) => ({ unit, to }));
}
