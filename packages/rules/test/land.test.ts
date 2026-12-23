import { describe, expect, it } from 'vitest';
import { LAND_DECKS, type LandColour, type LandEdition, type RulesIntent, landFace, redactRulesView } from '@cardtable/schema';
import { buildDeck, seededRng } from '@cardtable/engine';
import { deadline, landPayment, landValue, skipTurn, viewOf } from '../src';
import { room } from './harness';

/** packages/templates landDef (rules can't import templates). */
const def = (edition: LandEdition) => ({
  schema: 1, id: 'land', name: 'Land', players: { min: 2, max: 5 }, deck: { base: 'land', edition },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [], turns: { order: 'clockwise', enforce: true }, turn: { pattern: 'land' }, counters: [],
});
type Room = ReturnType<typeof room>;
type Land = Extract<RulesIntent, { type: 'land' }>;
type Setup = { hand?: string[]; bank?: string[]; streets?: [string, LandColour][]; builds?: [string, LandColour][] };
const g = (r: Room) => r.rs.land!;
const go = (r: Room, seat: string, ri: Omit<Land, 'type'>) => r.rule(seat, { type: 'land', ...ri });
const ok = (r: Room, seat: string, ri: Omit<Land, 'type'>) => expect(go(r, seat, ri)).toMatchObject({ ok: true });
const no = (r: Room, seat: string, ri: Omit<Land, 'type'>) => expect(go(r, seat, ri).ok).toBe(false);
const late = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};
const c = (code: string) => (code.includes('#') ? code : `${code}#0`);
const cards = (r: Room, s: string) => [...g(r).streets[s]!, ...g(r).builds[s]!].map((x) => x.card);

/** A game with these cards in front of (and held by) the players; everything else stays in the stock. */
function start(edition: LandEdition, setup: Record<string, Setup>) {
  const r = room(def(edition), Object.keys(setup).length);
  const all = r.rs.land!;
  const used = new Set<string>();
  const take = (code: string) => (used.add(c(code)), c(code));
  for (const [s, x] of Object.entries(setup)) {
    all.hands[s] = (x.hand ?? []).map(take);
    all.banks[s] = (x.bank ?? []).map(take);
    all.streets[s] = (x.streets ?? []).map(([card, colour]) => ({ card: take(card), colour }));
    all.builds[s] = (x.builds ?? []).map(([card, colour]) => ({ card: take(card), colour }));
  }
  all.draw = buildDeck(r.def.deck).filter((id) => !used.has(id));
  all.pile = [];
  return r;
}
const RED: [string, LandColour][] = [['Lred1', 'red'], ['Lred2', 'red'], ['Lred3', 'red']];

describe('land decks', () => {
  it('have 106 and 115 different cards, each with a face', () => {
    for (const [edition, n] of [['classic', 106], ['cutthroat', 115]] as const) {
      const deck = buildDeck({ base: 'land', edition });
      expect(deck).toHaveLength(n);
      expect(new Set(deck).size).toBe(n);
      const count = (kind: string) => deck.filter((id) => landFace(id).kind === kind).length;
      expect([count('money'), count('street'), count('wild'), count('rent'), count('action')]).toEqual(edition === 'classic' ? [20, 28, 11, 13, 34] : [18, 28, 11, 16, 42]);
    }
    expect(LAND_DECKS.classic.find(([code]) => code === 'Lfresh')![1]).toBe(10);
  });

  it('pays with the smallest total that covers it, the bank first', () => {
    const table = { bank: ['Lm5#0', 'Lm3#0', 'Lm2#0', 'Lm2#1'], sets: [{ colour: 'red' as const, cards: ['Lred1#0', 'Lwany#0'], builds: [], full: false }] };
    const total = (due: number) => landPayment(table, due).reduce((n, id) => n + landValue(id), 0);
    expect([1, 4, 5, 6, 12].map(total)).toEqual([2, 4, 5, 7, 12]);
    expect(landPayment(table, 13)).toEqual([...table.bank, 'Lred1#0']);
    expect(landPayment(table, 99)).not.toContain('Lwany#0');
  });
});

describe('land turns', () => {
  it('deals 5, draws 2 on your turn, and shows each hand only to its owner', () => {
    const r = room(def('classic'), 3);
    expect(Object.values(g(r).hands).map((h) => h.length)).toEqual([7, 5, 5]);
    expect(g(r)).toMatchObject({ step: 'play', turn: 's1', plays: 3 });
    const seen = redactRulesView(viewOf(r.rs), 's2');
    expect(Object.keys(seen.hands!)).toEqual(['s2']);
    for (const id of [...g(r).hands.s1!, ...g(r).hands.s3!, ...g(r).draw]) expect(JSON.stringify(seen)).not.toContain(`"${id}"`);
  });

  it('three plays, then end; a hand over 7 is discarded down; an empty hand draws 5', () => {
    const r = start('classic', { s1: { hand: ['Lm1', 'Lm1#1', 'Lred1', 'Lm2', 'Lm2#1', 'Lm3', 'Lm3#1', 'Lm4', 'Lm4#1', 'Lm5', 'Lm5#1'] }, s2: {} });
    no(r, 's1', { act: 'bank', card: c('Lred1') });
    no(r, 's1', { act: 'bank', card: c('Lblue1') });
    ok(r, 's1', { act: 'bank', card: c('Lm1') });
    ok(r, 's1', { act: 'bank', card: 'Lm1#1' });
    ok(r, 's1', { act: 'play', card: c('Lred1') });
    no(r, 's1', { act: 'bank', card: c('Lm2') });
    ok(r, 's1', { act: 'end' });
    expect(g(r).step).toBe('discard');
    no(r, 's1', { act: 'discard', cards: [] });
    ok(r, 's1', { act: 'discard', cards: [c('Lm2')] });
    expect(g(r)).toMatchObject({ step: 'play', turn: 's2' });
    expect(g(r).hands.s2).toHaveLength(5);
  });

  it('a wild moves for free on your own turn; one that breaks a set sends its buildings to the bank', () => {
    const r = start('classic', { s1: { streets: [['Lred1', 'red'], ['Lred2', 'red'], ['Lwredyellow', 'red']], builds: [['Lfloor', 'red'], ['Ltower', 'red']] }, s2: { streets: [['Lwredyellow#1', 'red']] } });
    expect(viewOf(r.rs).land!.tables.s1!.sets[0]).toMatchObject({ full: true, builds: ['Lfloor#0', 'Ltower#0'] });
    no(r, 's1', { act: 'move', card: c('Lwredyellow'), colour: 'green' });
    no(r, 's2', { act: 'move', card: 'Lwredyellow#1', colour: 'yellow' });
    ok(r, 's1', { act: 'move', card: c('Lwredyellow'), colour: 'yellow' });
    expect(g(r).plays).toBe(3);
    expect(g(r).banks.s1).toEqual(['Lfloor#0', 'Ltower#0']);
  });

  it('three full sets of different colours win; two of one colour, or only any-colour wilds, do not count', () => {
    const r = start('classic', {
      s1: { hand: ['Lworks2'], streets: [['Lclay1', 'clay'], ['Lclay2', 'clay'], ['Lwany', 'blue'], ['Lwany#1', 'blue'], ['Lworks1', 'works'], ...RED] },
      s2: {},
    });
    ok(r, 's1', { act: 'play', card: c('Lworks2') });
    expect(r.rs.winners).toEqual(['s1']);
    const two = start('classic', { s1: { hand: ['Lworks2'], streets: [['Lwany', 'blue'], ['Lwany#1', 'blue'], ['Lworks1', 'works'], ...RED] }, s2: {} });
    ok(two, 's1', { act: 'play', card: c('Lworks2') });
    expect(g(two).step).toBe('play');
  });
});

describe('land actions', () => {
  it('rent: everyone pays from the table, in parallel; Double Up doubles and uses a play; change is not given', () => {
    const r = start('classic', {
      s1: { hand: ['Lrredyellow', 'Ldouble'], streets: RED, builds: [['Lfloor', 'red']] },
      s2: { bank: ['Lm10', 'Lm10#0', 'Lm5', 'Lm4'], streets: [['Lgreen1', 'green']] },
      s3: { streets: [['Lwany', 'sky']] },
    });
    g(r).banks.s2 = ['Lm10#0', 'Lm5#0', 'Lm4#0'];
    ok(r, 's1', { act: 'play', card: c('Lrredyellow'), colour: 'red', cards: [c('Ldouble')] });
    expect(g(r)).toMatchObject({ step: 'respond', plays: 1 });
    expect(g(r).asks).toMatchObject([{ seat: 's2', due: 18, kind: 'pay' }]); // s3's any-colour wild can't pay
    no(r, 's2', { act: 'pay', cards: [c('Lm10')] });
    no(r, 's2', { act: 'ok' });
    ok(r, 's2', { act: 'pay', cards: [c('Lm10'), c('Lm5'), c('Lgreen1')] });
    expect(g(r).banks.s1).toEqual(['Lm10#0', 'Lm5#0']);
    expect(cards(r, 's1')).toContain('Lgreen1#0');
    expect(g(r)).toMatchObject({ step: 'play', asks: [] });
  });

  it('No Way! cancels for that player only, and can itself be cancelled', () => {
    const r = start('classic', {
      s1: { hand: ['Ltreat', 'Lno'] },
      s2: { hand: ['Lno#1', 'Lno#2'], bank: ['Lm2'] },
      s3: { bank: ['Lm2#1'] },
    });
    ok(r, 's1', { act: 'play', card: c('Ltreat') });
    ok(r, 's2', { act: 'no' });
    no(r, 's2', { act: 'pay', cards: [c('Lm2')] });
    ok(r, 's3', { act: 'pay', cards: ['Lm2#1'] });
    ok(r, 's1', { act: 'no', seat: 's2' });
    ok(r, 's2', { act: 'no' });
    ok(r, 's1', { act: 'ok', seat: 's2' });
    expect(g(r).banks).toEqual({ s1: ['Lm2#1'], s2: ['Lm2#0'], s3: [] });
    expect(g(r)).toMatchObject({ step: 'play', plays: 2 });
  });

  it('Snatch and Swap leave full sets alone; Takeover takes one with its buildings', () => {
    const r = start('classic', {
      s1: { hand: ['Lsnatch', 'Lswap', 'Ltakeover'], streets: [['Lsky1', 'sky']] },
      s2: { streets: [...RED, ['Lblue1', 'blue'], ['Lpink1', 'pink']], builds: [['Lfloor', 'red']] },
    });
    no(r, 's1', { act: 'play', card: c('Lsnatch'), take: c('Lred1') });
    ok(r, 's1', { act: 'play', card: c('Lsnatch'), take: c('Lblue1') });
    ok(r, 's2', { act: 'ok' });
    ok(r, 's1', { act: 'play', card: c('Lswap'), take: c('Lpink1'), give: c('Lsky1') });
    ok(r, 's2', { act: 'ok' });
    no(r, 's1', { act: 'play', card: c('Ltakeover'), take: c('Lsky1') });
    ok(r, 's1', { act: 'play', card: c('Ltakeover'), take: c('Lred2') });
    ok(r, 's2', { act: 'ok' });
    expect(cards(r, 's2')).toEqual(['Lsky1#0']);
    expect(cards(r, 's1').sort()).toEqual(['Lblue1#0', 'Lfloor#0', 'Lpink1#0', 'Lred1#0', 'Lred2#0', 'Lred3#0']);
    expect(viewOf(r.rs).land!.tables.s1!.sets.find((s) => s.colour === 'red')).toMatchObject({ full: true, builds: ['Lfloor#0'] });
  });

  it('a Tower needs a Floor, a Floor a full set that is not trams or works', () => {
    const r = start('classic', { s1: { hand: ['Ltower', 'Lfloor'], streets: [...RED, ['Lworks1', 'works'], ['Lworks2', 'works'], ['Lsky1', 'sky']] }, s2: {} });
    no(r, 's1', { act: 'play', card: c('Ltower'), colour: 'red' });
    no(r, 's1', { act: 'play', card: c('Lfloor'), colour: 'works' });
    no(r, 's1', { act: 'play', card: c('Lfloor'), colour: 'sky' });
    ok(r, 's1', { act: 'play', card: c('Lfloor'), colour: 'red' });
    ok(r, 's1', { act: 'play', card: c('Ltower'), colour: 'red' });
  });
});

describe('land, Cut Throat', () => {
  it('short of the money: everything goes, plus an IOU settled from the hand next turn, each a play', () => {
    const r = start('cutthroat', { s1: { hand: ['Lbigbill'] }, s2: { hand: ['Lbankraid', 'Lm1'], bank: ['Lm3'], streets: [['Lwany', 'red']] } });
    ok(r, 's1', { act: 'play', card: c('Lbigbill'), seat: 's2' });
    no(r, 's2', { act: 'pay', cards: [] });
    ok(r, 's2', { act: 'pay', cards: [c('Lm3')] });
    expect(g(r).owes).toEqual([{ from: 's2', to: 's1' }]);
    expect(cards(r, 's2')).toEqual(['Lwany#0']);
    ok(r, 's1', { act: 'end' });
    expect(g(r).step).toBe('settle');
    no(r, 's2', { act: 'bank', card: c('Lm1') });
    ok(r, 's2', { act: 'give', card: c('Lbankraid') });
    expect(g(r)).toMatchObject({ step: 'gift', plays: 2, owes: [], gift: { seat: 's1' } });
    no(r, 's2', { act: 'bank', card: c('Lm1') });
    ok(r, 's1', { act: 'bank' });
    expect(g(r).banks.s1).toEqual(['Lm3#0', 'Lbankraid#0']);
    expect(g(r)).toMatchObject({ step: 'play', turn: 's2' });
  });

  it('a gift can be played at once, on someone else’s turn', () => {
    const r = start('cutthroat', { s1: { hand: ['Lbigbill#1', 'Lm3'] }, s2: { bank: ['Lm1'], hand: ['Lm2'] } });
    g(r).owes = [{ from: 's1', to: 's2' }];
    g(r).step = 'settle';
    ok(r, 's1', { act: 'give', card: 'Lbigbill#1' });
    ok(r, 's2', { act: 'play', seat: 's1' });
    ok(r, 's1', { act: 'pay', cards: [] });
    expect(g(r)).toMatchObject({ step: 'settle', turn: 's1', owes: [{ from: 's1', to: 's2' }] });
  });

  it('Clean Sweep takes the colour, wilds that fit it too, and the Kiosk with the last street', () => {
    const r = start('cutthroat', {
      s1: { hand: ['Lsweep'] },
      s2: { streets: [['Lgreen1', 'green'], ['Lsky1', 'sky']], builds: [['Lkiosk', 'green']] },
      s3: { streets: [['Lwgreenblue', 'blue'], ['Lwany', 'red']] },
    });
    ok(r, 's1', { act: 'play', card: c('Lsweep'), colour: 'green' });
    ok(r, 's2', { act: 'ok' });
    ok(r, 's3', { act: 'ok' });
    expect(cards(r, 's1').sort()).toEqual(['Lgreen1#0', 'Lkiosk#0', 'Lwany#0', 'Lwgreenblue#0']);
    expect(cards(r, 's2')).toEqual(['Lsky1#0']);
  });

  it('Eviction: keep one, give the rest away; Audit does it to the bank', () => {
    const r = start('cutthroat', {
      s1: { hand: ['Leviction', 'Laudit'] },
      s2: { bank: ['Lm1', 'Lm10'], streets: [['Lred1', 'red'], ['Lred2', 'red'], ['Lblue1', 'blue']], builds: [['Lkiosk', 'red']] },
      s3: {},
    });
    ok(r, 's1', { act: 'play', card: c('Leviction'), seat: 's2' });
    no(r, 's2', { act: 'share', card: c('Lblue1'), picks: { 'Lred1#0': 's3' } });
    no(r, 's2', { act: 'share', card: c('Lblue1'), picks: { 'Lred1#0': 's3', 'Lred2#0': 's2' } });
    ok(r, 's2', { act: 'share', card: c('Lblue1'), picks: { 'Lred1#0': 's3', 'Lred2#0': 's1' } });
    expect([cards(r, 's1'), cards(r, 's2'), cards(r, 's3')]).toEqual([['Lred2#0'], ['Lblue1#0'], ['Lred1#0', 'Lkiosk#0']]);
    ok(r, 's1', { act: 'play', card: c('Laudit'), seat: 's2' });
    ok(r, 's2', { act: 'share', card: c('Lm10'), picks: { 'Lm1#0': 's3' } });
    expect(g(r).banks).toEqual({ s1: [], s2: ['Lm10#0'], s3: ['Lm1#0'] });
  });

  it('raids, Shakedown, Bank Swap, Call It In, Full Hand and Encore', () => {
    const r = start('cutthroat', {
      s1: { hand: ['Lbankraid', 'Lstreetraid', 'Lshakedown'] },
      s2: { hand: ['Lm3', 'Lred1', 'Lno'], bank: ['Lm5', 'Lm1'], streets: RED.slice(1).map((x) => x) },
      s3: { bank: ['Lm4'] },
    });
    no(r, 's1', { act: 'play', card: c('Lbankraid'), picks: { s2: c('Lm5') } });
    ok(r, 's1', { act: 'play', card: c('Lbankraid'), picks: { s2: c('Lm5'), s3: c('Lm4') } });
    ok(r, 's2', { act: 'ok' });
    ok(r, 's3', { act: 'ok' });
    expect(g(r).banks.s1).toEqual(['Lm5#0', 'Lm4#0']);
    ok(r, 's1', { act: 'play', card: c('Lstreetraid'), picks: { s2: c('Lred2') } });
    ok(r, 's2', { act: 'ok' });
    ok(r, 's1', { act: 'play', card: c('Lshakedown'), seat: 's2', want: 'streets' });
    ok(r, 's2', { act: 'ok' });
    expect(g(r).hands).toMatchObject({ s1: ['Lred1#0'], s2: ['Lm3#0', 'Lno#0'] });

    const q = start('cutthroat', { s1: { hand: ['Lbankswap', 'Lcallin', 'Lencore', 'Lm1'], bank: ['Lm2'] }, s2: { bank: ['Lm15'] } });
    ok(q, 's1', { act: 'play', card: c('Lbankswap'), seat: 's2' });
    ok(q, 's2', { act: 'ok' });
    expect(g(q).banks).toEqual({ s1: ['Lm15#0'], s2: ['Lm2#0'] });
    ok(q, 's1', { act: 'play', card: c('Lcallin'), seat: 's2' });
    ok(q, 's2', { act: 'ok' });
    expect(g(q).owes).toEqual([{ from: 's2', to: 's1' }]);
    ok(q, 's1', { act: 'play', card: c('Lencore') });
    expect(g(q)).toMatchObject({ turn: 's1', plays: 3, step: 'play' });
    expect(g(q).hands.s1).toHaveLength(3);
    g(q).hands.s1!.push('Lfullhand#0');
    ok(q, 's1', { act: 'play', card: c('Lfullhand') });
    expect(g(q).hands.s1).toHaveLength(7);
  });

  it('No Way! on your own turn costs a play', () => {
    const r = start('cutthroat', { s1: { hand: ['Lbigbill', 'Lno'] }, s2: { hand: ['Lno#1'], bank: ['Lm10'] } });
    ok(r, 's1', { act: 'play', card: c('Lbigbill'), seat: 's2' });
    ok(r, 's2', { act: 'no' });
    ok(r, 's1', { act: 'no' });
    expect(g(r).plays).toBe(1);
    ok(r, 's2', { act: 'pay', cards: [c('Lm10')] });
  });

  it('a third set wins at once on someone else’s turn', () => {
    const r = start('cutthroat', {
      s1: { hand: ['Lm1'], streets: [['Lblue2', 'blue']] },
      s2: { streets: [...RED, ['Lclay1', 'clay'], ['Lclay2', 'clay'], ['Lblue1', 'blue']] },
    });
    g(r).asks = [{ seat: 's1', by: 's2', wait: 's1', blocked: false, card: 'Lbigbill#0', kind: 'pay', due: 10 }];
    g(r).step = 'respond';
    ok(r, 's1', { act: 'pay', cards: [c('Lblue2')] });
    expect(r.rs.winners).toEqual(['s2']);
  });
});

describe('land, the clock and leaving', () => {
  it('a late answer pays or gives way, a late turn ends, a late discard drops the cheapest', () => {
    const r = start('classic', { s1: { hand: ['Lpayup', 'Lm1', 'Lm1#1', 'Lm1#2', 'Lm2', 'Lm3', 'Lm4', 'Lm5', 'Lm5#1'] }, s2: { bank: ['Lm3#1', 'Lm4#1'] } });
    const key = deadline(r.rs, 60).key;
    ok(r, 's1', { act: 'play', card: c('Lpayup'), seat: 's2' });
    expect(deadline(r.rs, 60)).not.toEqual({ key, seconds: 60 });
    late(r);
    expect(g(r)).toMatchObject({ step: 'play', banks: { s1: ['Lm3#1', 'Lm4#1'], s2: [] } });
    late(r);
    expect(g(r).step).toBe('discard');
    late(r);
    expect(g(r).turn).toBe('s2');
    expect(g(r).hands.s1).not.toContain('Lm1#0');
    expect(deadline(r.rs, null).seconds).toBeNull();
  });

  it('a player leaving mid-action frees everyone; their cards go back; the last one left wins', () => {
    const r = room(def('cutthroat'), 3);
    g(r).hands.s1 = ['Lbigbill#0'];
    g(r).banks.s2 = ['Lm1#0'];
    ok(r, 's1', { act: 'play', card: c('Lbigbill'), seat: 's2' });
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(g(r)).toMatchObject({ step: 'play', turn: 's1', order: ['s1', 's3'] });
    expect(g(r).pile).toContain('Lm1#0');
    expect(JSON.stringify(viewOf(r.rs).land)).not.toContain('"s2"');
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(r.rs.winners).toEqual(['s1']);
  });

  it('never loses or copies a card, and replays the same, through whole games of random moves', () => {
    for (const edition of ['classic', 'cutthroat'] as const)
      for (let seed = 1; seed <= 4; seed++) {
        const play = () => {
          const rng = seededRng(seed * 77);
          const pick = <T>(xs: readonly T[]) => xs[rng.nextUint32() % xs.length]!;
          const r = room(def(edition), 2 + (seed % 3), seed);
          const full = buildDeck(r.def.deck).sort().join();
          for (let i = 0; i < 1200 && g(r).step !== 'over'; i++) {
            const x = g(r);
            const v = viewOf(r.rs).land!;
            if (x.step === 'play' && x.plays && x.hands[x.turn!]!.length && rng.nextUint32() % 8) {
              const seat = x.turn!;
              const foe = pick(x.order.filter((s) => s !== seat));
              const card = pick(x.hands[seat]!);
              const f = landFace(card);
              const colour = 'colours' in f ? pick(f.colours) : pick(v.tables[seat]!.sets.map((s) => s.colour).concat('red'));
              const theirs = v.tables[foe]!.sets.flatMap((s) => s.cards);
              const picks = Object.fromEntries(x.order.filter((s) => s !== seat).map((s) => [s, pick([...(f.kind === 'action' && f.act === 'bankraid' ? x.banks[s]! : x.streets[s]!.map((y) => y.card)), ''])]));
              const mine = v.tables[seat]!.sets.flatMap((s) => s.cards);
              const done = go(r, seat, { act: 'play', card, colour, seat: foe, want: 'money', picks, ...(theirs.length ? { take: pick(theirs) } : {}), ...(mine.length ? { give: pick(mine) } : {}) });
              if (!done.ok) go(r, seat, { act: 'bank', card });
            } else if (x.step === 'respond' && rng.nextUint32() % 2) {
              if (!go(r, x.asks[0]!.wait, { act: 'no' }).ok) late(r);
            } else late(r);
            const y = g(r);
            const all = [...Object.values(y.hands), ...Object.values(y.banks), y.draw, y.pile, y.gift ? [y.gift.card] : []].flat();
            for (const o of [y.streets, y.builds]) for (const list of Object.values(o)) all.push(...list.map((z) => z.card));
            expect(all.sort().join()).toBe(full);
          }
          return { rs: r.rs, log: r.log, turns: g(r).turns };
        };
        const a = play();
        expect(a.turns).toBeGreaterThan(5);
        expect(play()).toEqual(a);
      }
  });
});
