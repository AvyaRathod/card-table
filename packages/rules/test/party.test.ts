import { describe, expect, it } from 'vitest';
import { engine } from '@cardtable/engine';
import { bingoCard, bingoLines, housieTicket, mafiaCounts, prizeNumbers, viewOf } from '../src';
import { room } from './harness';

/** Never Have I Ever as packages/templates builds it, with 20 made-up statements. */
const nhieDef = {
  schema: 1,
  id: 'never-have-i-ever',
  name: 'Never Have I Ever',
  players: { min: 2, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(20).fill(1), answers: 1 },
  zones: [
    ...['box', 'questions', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
    { id: 'prompt', owner: 'table', layout: 'stack', visibility: 'all', perms: {} },
    { id: 'hand', owner: 'each', layout: 'fan', visibility: 'owner', perms: {} },
  ],
  setup: [{ move: { from: 'box', to: 'questions', count: 20 } }, { shuffle: 'questions' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'nhie' },
  counters: [],
};

const mafiaDef = (mafia = 1, police = 1, doctor = 1) => ({
  schema: 1,
  id: 'mafia',
  name: 'Mafia',
  players: { min: 4, max: 20 },
  deck: { base: 'text', pack: 'mafia', prompts: [1], answers: 20 },
  zones: [{ id: 'deck', owner: 'table', layout: 'stack', visibility: 'none', perms: {} }],
  setup: [],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'mafia', mafia, police, doctor },
  counters: [],
});

describe('Never Have I Ever (nhie pattern)', () => {
  it('asker gets 5 options, asks one, answers stay secret until all are in, then the next player asks', () => {
    const r = room(nhieDef, 3, 3);
    const t = () => r.rs.nhie!;
    expect(t()).toMatchObject({ step: 'pick', asker: 's1' });
    expect(r.hand('s1')).toHaveLength(5);
    expect(r.rule('s2', { type: 'ask', card: r.hand('s1')[0]! })).toMatchObject({ ok: false });
    const q = r.hand('s1')[2]!;
    expect(r.rule('s1', { type: 'ask', card: q }).ok).toBe(true);
    expect(t()).toMatchObject({ step: 'answer', prompt: q });
    expect(r.hand('s1')).toHaveLength(0);

    r.rule('s1', { type: 'answer', yes: true });
    r.rule('s2', { type: 'answer', yes: false });
    expect(r.rule('s2', { type: 'answer', yes: false })).toMatchObject({ ok: true }); // can be changed until all are in
    // Who has answered is public, what is not.
    expect(viewOf(r.rs).nhie).toMatchObject({ answered: ['s1', 's2'], last: null });
    expect(JSON.stringify(viewOf(r.rs))).not.toContain('"s1":true');

    r.rule('s3', { type: 'answer', yes: true });
    expect(viewOf(r.rs).nhie).toMatchObject({ step: 'pick', asker: 's2', answered: [], last: { asker: 's1', prompt: q, answers: { s1: true, s2: false, s3: true } }, haves: { s1: 1, s3: 1 } });
    expect(r.hand('s2')).toHaveLength(5);
  });

  it('goes round the circle and refills the deck', () => {
    const r = room(nhieDef, 2, 5);
    for (let i = 0; i < 12; i++) {
      const asker = r.rs.nhie!.asker!;
      expect(asker).toBe(i % 2 ? 's2' : 's1');
      expect(r.rule(asker, { type: 'ask', card: r.hand(asker)[0]! }).ok).toBe(true);
      r.rule('s1', { type: 'answer', yes: false });
      r.rule('s2', { type: 'answer', yes: false });
    }
  });
});

describe('mafiaCounts', () => {
  it('keeps the mafia a minority and fills the rest with civilians', () => {
    expect(mafiaCounts(8, { mafia: 2, police: 1, doctor: 1 })).toEqual({ mafia: 2, police: 1, doctor: 1, civilian: 4 });
    expect(mafiaCounts(4, { mafia: 3, police: 1, doctor: 1 })).toEqual({ mafia: 1, police: 1, doctor: 1, civilian: 1 });
    expect(mafiaCounts(5, { mafia: 1, police: 3, doctor: 3 })).toEqual({ mafia: 1, police: 3, doctor: 1, civilian: 0 });
  });
});

describe('Mafia (mafia pattern)', () => {
  const setup = (n: number, seed: number, counts?: [number, number, number]) => {
    const r = room(mafiaDef(...(counts ?? [1, 1, 1])), n, seed);
    const m = () => r.rs.mafia!;
    const who = (role: string) => Object.keys(m().roles).filter((s) => m().roles[s] === role);
    return { r, m, who };
  };

  it('deals the asked-for roles at random, and each phone only sees its own', () => {
    const { r, m, who } = setup(6, 1, [2, 1, 1]);
    expect(Object.keys(m().roles)).toHaveLength(6);
    expect([who('mafia').length, who('police').length, who('doctor').length, who('civilian').length]).toEqual([2, 1, 1, 2]);
    // Different seeds, different seatings.
    const seatings = new Set(Array.from({ length: 8 }, (_, s) => JSON.stringify(setup(6, s + 2).m().roles)));
    expect(seatings.size).toBeGreaterThan(1);
    // Redaction: a civilian's snapshot holds only their own secret, and no roles in public.
    const civ = who('civilian')[0]!;
    const state = { ...r.state, rules: viewOf(r.rs) }; // the room's `rules` event (the harness has none)
    const snap = engine.redactState(state, civ);
    expect(Object.keys(snap.rules!.secret!)).toEqual([civ]);
    expect(snap.rules!.mafia!.roles).toBeNull();
    // Mafia know each other.
    const [m1, m2] = who('mafia');
    expect(engine.redactState(state, m1!).rules!.secret![m1!]).toMatchObject({ role: 'mafia', team: [m2] });
  });

  it('night: kill unless saved, police result public as right/wrong only; day: votes out the top pick', () => {
    const { r, m, who } = setup(5, 3);
    const [maf] = who('mafia');
    const [cop] = who('police');
    const [doc] = who('doctor');
    const [c1, c2] = who('civilian');
    // Civilians have nothing to do at night; mafia can't kill mafia.
    expect(r.rule(c1!, { type: 'target', seat: c2! })).toMatchObject({ ok: false });
    expect(r.rule(maf!, { type: 'target', seat: maf! })).toMatchObject({ ok: false });
    r.rule(maf!, { type: 'target', seat: c1! });
    r.rule(cop!, { type: 'target', seat: maf! });
    expect(m().step).toBe('night');
    r.rule(doc!, { type: 'target', seat: c1! });
    expect(m()).toMatchObject({ step: 'day', alive: expect.arrayContaining([c1]), lastNight: { attacked: c1, saved: true, policeRight: true } });
    expect(viewOf(r.rs).secret![cop!]!.checks).toEqual([{ seat: maf, mafia: true }]);

    // Day: everyone votes; a tied top sends nobody out and everyone votes again.
    const alive = m().alive;
    alive.forEach((s, i) => r.rule(s, { type: 'target', seat: alive[(i + 1) % alive.length]! }));
    expect(m()).toMatchObject({ step: 'day', night: 1, alive, lastVote: { out: null } });
    expect(viewOf(r.rs).mafia!.voted).toEqual([]);
    // Second round: the town mistakenly votes out the doctor (most votes, no tie).
    for (const s of alive) r.rule(s, { type: 'target', seat: s === doc ? c1! : doc! });
    expect(m()).toMatchObject({ step: 'night', night: 2, lastVote: { out: doc } });

    // Night 2: the doctor saves the wrong person.
    r.rule(maf!, { type: 'target', seat: c2! });
    r.rule(cop!, { type: 'target', seat: c1! });
    expect(m().lastNight).toEqual({ attacked: c2, saved: false, policeRight: false });
    expect(m().dead).toEqual([{ seat: doc, role: 'doctor', how: 'voted' }, { seat: c2, role: 'civilian', how: 'killed' }]);

    // Day 2: the town votes the mafia out and wins.
    for (const s of m().alive) r.rule(s, { type: 'target', seat: s === maf ? cop! : maf! });
    expect(m()).toMatchObject({ step: 'over', winner: 'town' });
    expect(r.rs.gameWinners!.sort()).toEqual(Object.keys(m().roles).filter((s) => s !== maf).sort());
    expect(r.state.phase).toBe('ended');
    expect(viewOf(r.rs).mafia!.roles).toEqual(m().roles);
  });

  it('mafia must agree: a tied kill vote is voted again', () => {
    const { r, m, who } = setup(7, 4, [2, 0, 0]);
    const [a, b] = who('mafia');
    const [x, y] = who('civilian');
    r.rule(a!, { type: 'target', seat: x! });
    // A mafia member sees their teammate's pick.
    expect(viewOf(r.rs).secret![b!]!.picks).toEqual({ [a!]: x });
    r.rule(b!, { type: 'target', seat: y! });
    expect(m()).toMatchObject({ step: 'night', revote: ['mafia'], picks: {} });
    expect(viewOf(r.rs).secret![a!]!.revote).toBe(true);
    r.rule(a!, { type: 'target', seat: y! });
    r.rule(b!, { type: 'target', seat: y! });
    expect(m()).toMatchObject({ step: 'day', lastNight: { attacked: y, saved: false } });
  });

  it('police and doctors must each agree on one player too', () => {
    const { r, m, who } = setup(9, 6, [1, 2, 2]);
    const [maf] = who('mafia');
    const [p1, p2] = who('police');
    const [d1, d2] = who('doctor');
    const [c1, c2] = who('civilian');
    r.rule(maf!, { type: 'target', seat: c1! });
    r.rule(p1!, { type: 'target', seat: maf! });
    r.rule(p2!, { type: 'target', seat: c2! });
    r.rule(d1!, { type: 'target', seat: c1! });
    r.rule(d2!, { type: 'target', seat: c2! });
    // Both teams split: they pick again; the mafia's pick stands.
    expect(m()).toMatchObject({ step: 'night', revote: ['police', 'doctor'], picks: { [maf!]: c1 } });
    expect(viewOf(r.rs).secret![p2!]!.revote).toBe(true);
    expect(viewOf(r.rs).secret![maf!]!.revote).toBe(false);
    for (const s of [p1, p2]) r.rule(s!, { type: 'target', seat: maf! });
    for (const s of [d1, d2]) r.rule(s!, { type: 'target', seat: c1! });
    expect(m()).toMatchObject({ step: 'day', lastNight: { attacked: c1, saved: true, policeRight: true } });
    expect(viewOf(r.rs).secret![p2!]!.checks).toEqual([{ seat: maf, mafia: true }]);
  });

  it('mafia win when only one other player is left', () => {
    const { r, m, who } = setup(4, 5, [1, 0, 0]);
    const [maf] = who('mafia');
    const civ = who('civilian');
    r.rule(maf!, { type: 'target', seat: civ[0]! });
    // Day: the town wrongly votes out a civilian, leaving the mafia and one other.
    for (const s of m().alive) r.rule(s, { type: 'target', seat: s === civ[1] ? civ[2]! : civ[1]! });
    expect(m()).toMatchObject({ step: 'over', winner: 'mafia' });
    expect(r.rs.gameWinners).toEqual([maf]);
  });
});

/** Housie as packages/templates builds it. */
const housieDef = {
  schema: 1,
  id: 'housie',
  name: 'Housie',
  players: { min: 1, max: 40 },
  deck: { base: 'text', pack: 'housie', prompts: [1], answers: 90 },
  zones: ['bag', 'called', 'spare'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
  setup: [{ move: { from: 'bag', to: 'spare', count: 1 } }, { shuffle: 'bag' }],
  turns: { order: 'clockwise', enforce: false },
  turn: { pattern: 'housie' },
  counters: [],
};

describe('housieTicket', () => {
  it('always makes a valid ticket', () => {
    for (let seed = 1; seed < 500; seed++) {
      let x = seed;
      const rand = () => ((x = (x * 1103515245 + 12345) % 2 ** 31), x / 2 ** 31);
      const t = housieTicket(rand);
      expect(t.map((r) => r.filter((n) => n).length)).toEqual([5, 5, 5]);
      for (let c = 0; c < 9; c++) {
        const col = t.map((r) => r[c]!).filter((n) => n);
        expect(col.length).toBeGreaterThanOrEqual(1);
        expect([...col].sort((a, b) => a - b)).toEqual(col); // ascending down the column
        for (const n of col) expect(c === 8 ? n >= 80 && n <= 90 : c === 0 ? n >= 1 && n <= 9 : Math.floor(n / 10) === c).toBe(true);
      }
      expect(new Set(t.flat().filter((n) => n)).size).toBe(15);
    }
  });
});

describe('Housie (housie pattern)', () => {
  it('host draws all 90 numbers once; only the host gets them; players mark their own ticket', () => {
    const r = room(housieDef, 3, 2);
    const h = () => r.rs.housie!;
    expect(Object.keys(h().tickets)).toEqual(['s1', 's2', 's3']);
    expect(h().tickets.s1).not.toEqual(h().tickets.s2);
    expect(r.rule('s2', { type: 'call' })).toMatchObject({ ok: false }); // only the host
    for (let i = 0; i < 90; i++) expect(r.rule('s1', { type: 'call' }).ok).toBe(true);
    expect([...h().called].sort((a, b) => a - b)).toEqual(Array.from({ length: 90 }, (_, i) => i + 1));
    expect(r.rule('s1', { type: 'call' })).toMatchObject({ ok: false });
    // Redaction: a player sees their ticket and marks, no called numbers; the host sees the numbers.
    const state = { ...r.state, rules: viewOf(r.rs) };
    const p2 = engine.redactState(state, 's2').rules!;
    expect(Object.keys(p2.tickets!)).toEqual(['s2']);
    expect(p2.tickets!.s2!.called).toBeUndefined();
    expect(p2.housie!.count).toBe(90);
    expect(engine.redactState(state, 's1').rules!.tickets!.s1!.called).toHaveLength(90);
    // Marking: only your own numbers, and it toggles.
    const mine = h().tickets.s2!.flat().find((n) => n)!;
    const notMine = Array.from({ length: 90 }, (_, i) => i + 1).find((n) => !h().tickets.s2!.flat().includes(n))!;
    expect(r.rule('s2', { type: 'mark', n: notMine })).toMatchObject({ ok: false });
    r.rule('s2', { type: 'mark', n: mine });
    expect(h().marks.s2).toEqual([mine]);
    r.rule('s2', { type: 'mark', n: mine });
    expect(h().marks.s2).toEqual([]);
  });

  it('checks claims against the numbers called, awards each prize once, full houses in order, ends after the third', () => {
    const r = room(housieDef, 3, 9);
    const h = () => r.rs.housie!;
    const t2 = h().tickets.s2!;
    // Draw until s2's top line is out, and check it one number early (a bogey).
    const need = prizeNumbers(t2, 'line1');
    while (need.filter((n) => !h().called.includes(n)).length > 1) r.rule('s1', { type: 'call' });
    r.rule('s1', { type: 'check', seat: 's2', prize: 'line1' });
    expect(h().check).toMatchObject({ seat: 's2', prize: 'line1', ok: false, need });
    expect(h().prizes[0]!.winner).toBeNull();
    while (!need.every((n) => h().called.includes(n))) r.rule('s1', { type: 'call' });
    r.rule('s1', { type: 'check', seat: 's2', prize: 'line1' });
    expect(h().check).toMatchObject({ ok: true, prize: 'line1' });
    expect(h().prizes[0]).toEqual({ prize: 'line1', winner: 's2' });
    expect(r.rule('s1', { type: 'check', seat: 's3', prize: 'line1' })).toMatchObject({ ok: false, reason: 'that prize is already won' });
    // Everything out: the rest go to whoever is checked, full houses 1, 2, 3 in turn.
    while (h().called.length < 90) r.rule('s1', { type: 'call' });
    for (const prize of ['line2', 'line3', 'corners'] as const) r.rule('s1', { type: 'check', seat: 's3', prize });
    for (const seat of ['s1', 's2', 's3']) r.rule('s1', { type: 'check', seat, prize: 'full' });
    expect(h().prizes.map((p) => p.winner)).toEqual(['s2', 's3', 's3', 's3', 's1', 's2', 's3']);
    expect(h().over).toBe(true);
    expect(r.state.phase).toBe('ended');
  });
});

describe('Bingo (housie pattern, bingo)', () => {
  const bingoDef = { ...housieDef, deck: { ...housieDef.deck, answers: 75 }, turn: { pattern: 'housie', bingo: true } };

  it('cards: 5×5, column c holds 15c+1…15c+15 ascending, a free centre, 12 lines', () => {
    for (let seed = 1; seed < 200; seed++) {
      let x = seed;
      const c = bingoCard(() => ((x = (x * 1103515245 + 12345) % 2 ** 31), x / 2 ** 31));
      expect(c[2]![2]).toBe(0);
      for (let col = 0; col < 5; col++) {
        const nums = c.map((r) => r[col]!).filter((n) => n);
        expect([...nums].sort((a, b) => a - b)).toEqual(nums);
        for (const n of nums) expect(n > 15 * col && n <= 15 * col + 15).toBe(true);
      }
      expect(new Set(c.flat().filter((n) => n)).size).toBe(24);
      const lines = bingoLines(c);
      expect(lines).toHaveLength(12);
      expect(lines.filter((l) => l.length === 4)).toHaveLength(4); // the lines through the centre
    }
  });

  it('75 numbers; Bingo needs any complete line; 1st and 2nd Bingo, then the full house ends it', () => {
    const r = room(bingoDef, 2, 3);
    const h = () => r.rs.housie!;
    expect(h().prizes.map((p) => p.prize)).toEqual(['bingo1', 'bingo2', 'full1']);
    expect(h().tickets.s1!).toHaveLength(5);
    expect(r.rule('s1', { type: 'check', seat: 's2', prize: 'bingo' }).ok).toBe(true);
    expect(h().check).toMatchObject({ ok: false, prize: 'bingo1' }); // nothing called yet: a bogey
    const done = () => bingoLines(h().tickets.s2!).some((l) => l.every((n) => h().called.includes(n)));
    while (!done()) r.rule('s1', { type: 'call' });
    r.rule('s1', { type: 'check', seat: 's2', prize: 'bingo' });
    expect(h().check).toMatchObject({ ok: true, prize: 'bingo1' });
    while (h().called.length < 75) r.rule('s1', { type: 'call' });
    expect(r.rule('s1', { type: 'call' })).toMatchObject({ ok: false });
    expect([...h().called].sort((a, b) => a - b)).toEqual(Array.from({ length: 75 }, (_, i) => i + 1));
    r.rule('s1', { type: 'check', seat: 's1', prize: 'bingo' });
    r.rule('s1', { type: 'check', seat: 's1', prize: 'full' });
    expect(h().prizes.map((p) => p.winner)).toEqual(['s2', 's1', 's1']);
    expect(h().over).toBe(true);
  });
});
