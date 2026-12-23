import { LAND_DECKS, type LandEdition, type RulesIntent, landFace } from '@cardtable/schema';
import { skipTurn, viewOf } from '@cardtable/rules';
import { landGrab, landGrabCutThroat } from '@cardtable/templates';
import { expect, it } from 'vitest';
import { room } from '../../../../packages/rules/test/harness';
import { type Draft, nextStep } from './landPlays';

it.each([['classic', landGrab], ['cutthroat', landGrabCutThroat]] as const)('%s: every play the picker offers, the rules accept; every card gets played', (edition: LandEdition, def) => {
  const played = new Set<string>();
  let n = 7;
  const rand = (k: number) => (n = (n * 48271) % 2147483647) % k;
  for (let seed = 1; seed <= 60; seed++) {
    const r = room(def, 3, seed);
    const late = () => (r.take(skipTurn(r.def, r.state, r.rs)), r.drain());
    for (let i = 0; i < 300 && r.rs.land!.step !== 'over'; i++) {
      const g = viewOf(r.rs).land!;
      const seat = g.gift?.seat ?? g.turn!;
      const hand = r.rs.land!.hands[seat]!;
      if (!(g.step === 'gift' || (g.step === 'play' && g.plays && hand.length))) {
        late();
        continue;
      }
      const card = g.gift?.card ?? hand[rand(hand.length)]!;
      let draft: Draft = {};
      let s = nextStep(g, seat, hand, card, draft, String);
      for (; 'options' in s; s = nextStep(g, seat, hand, card, draft, String)) draft = s.options[rand(s.options.length)]!.draft;
      if ('ready' in s) {
        const ri: RulesIntent = { type: 'land', act: 'play', card, ...draft };
        expect(r.rule(seat, ri), JSON.stringify([ri, g.step])).toMatchObject({ ok: true });
        played.add(card.split('#')[0]!);
        for (const d of draft.cards ?? []) played.add(d.split('#')[0]!);
      } else {
        expect(r.rule(seat, { type: 'land', act: 'play', card, colour: 'red', seat: g.order.find((x) => x !== seat)! }).ok, `${card}: ${s.why}`).toBe(false);
        late();
      }
    }
  }
  expect(LAND_DECKS[edition].map(([c]) => c).filter((c) => !played.has(c) && landFace(`${c}#0`).name !== 'No Way!')).toEqual([]);
});
