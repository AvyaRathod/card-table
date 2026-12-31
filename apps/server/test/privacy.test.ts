import type { RulesView, ServerMsg } from '@cardtable/schema';
import { lobbyistDef, landGrab, landGrabCutThroat, seaBattleDef, kriegsspielDef, whoIsItDef, charadesDef, drawGuessDef, heartsDef, foreheadDef, twoTruthsDef, hotSeatDef, housie, mafiaDef, mostLikelyToDef, nameplaceDef } from '@cardtable/templates';
import { describe, expect, it } from 'vitest';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import type { Room } from '../src/room';
import { type Client, act, alarm, connect, expireTurn, started } from './helpers';

/** Every rules view a client received: welcomes, snapshots and `rules` events. */
const views = (msgs: ServerMsg[]): RulesView[] =>
  msgs.flatMap((m) => {
    if ((m.type === 'welcome' || m.type === 'snapshot') && m.snapshot?.rules) return [m.snapshot.rules];
    if (m.type === 'event' && m.event.kind === 'rules') return [m.event.view];
    return [];
  });

/** Fails if `seat` ever received another seat's Mafia secret or Housie ticket. Returns how many of its own it saw. */
function assertOwnOnly(c: Client, seat: string): number {
  let own = 0;
  for (const v of views(c.all))
    for (const rec of [v.secret, v.tickets, v.ballots, v.words, v.drafts, v.choices, v.sides, v.lies, v.received, v.fleets, v.boards, v.hands, v.kriegMine]) {
      if (!rec) continue;
      expect(Object.keys(rec).filter((s) => s !== seat), `${seat} received another seat's private entry`).toEqual([]);
      if (rec[seat] !== undefined) own++;
    }
  return own;
}

/** Waits for a rules event matching `ok`. */
async function rulesWhere(c: Client, ok: (v: RulesView) => boolean): Promise<RulesView> {
  for (;;) {
    const e = await c.until('rules');
    if (e.kind === 'rules' && ok(e.view)) return e.view;
  }
}

describe('privacy through the room', () => {
  it('Mafia: each phone gets only its own role, a night pick has no public action or actor, a reconnect gets only its own secret', async () => {
    const r = await started(4, { def: mafiaDef({ mafia: 1, police: 1, doctor: 1 }) });
    const clients = [r.gm, ...r.players];
    const seats = ['s1', 's2', 's3', 's4', 's5'];
    const roles: Record<string, string> = {};
    for (const [i, c] of clients.entries()) {
      const v = await rulesWhere(c, (v) => !!v.secret?.[seats[i]!]);
      roles[seats[i]!] = v.secret![seats[i]!]!.role;
    }
    const maf = seats.find((s) => roles[s] === 'mafia')!;
    const victim = seats.find((s) => roles[s] === 'civilian')!;
    const mc = clients[seats.indexOf(maf)]!;
    mc.send(act('kill', { type: 'target', seat: victim }));
    const mine = await mc.answer('kill');
    expect(mine.type).toBe('event');
    const watcher = clients[seats.indexOf(victim)]!;
    const seen = await watcher.until('rules');
    expect(seen).toMatchObject({ kind: 'rules', actor: null });
    expect(seen.kind === 'rules' && seen.action).toBeFalsy();

    // Reconnect the victim with its seat token: the full snapshot carries only its own secret.
    const token = [r.gmWelcome, ...r.welcomes][seats.indexOf(victim)]!.seatToken;
    const again = await connect(r.code, '10.0.0.99');
    again.send({ type: 'hello', roomCode: r.code, seatToken: token, lastSeq: 0 });
    const w = await again.next('welcome');
    expect(Object.keys(w.snapshot?.rules?.secret ?? {})).toEqual([victim]);

    clients.forEach((c, i) => expect(assertOwnOnly(c, seats[i]!)).toBeGreaterThan(0));
    expect(assertOwnOnly(again, victim)).toBeGreaterThan(0);
  });

  it('Housie: each phone gets only its own ticket, only the host gets the called numbers, a mark is not shown to others', async () => {
    const r = await started(2, { def: housie });
    const [gm, p2, p3] = [r.gm, ...r.players] as [Client, Client, Client];
    await rulesWhere(gm, (v) => !!v.tickets?.s1);
    gm.send(act('c1', { type: 'call' }));
    const host = await rulesWhere(gm, (v) => (v.tickets?.s1?.called?.length ?? 0) > 0);
    expect(host.tickets!.s1!.called).toHaveLength(1);
    const player = await rulesWhere(p2, (v) => (v.housie?.count ?? 0) > 0);
    expect(player.tickets!.s2!.called).toBeUndefined();

    const n = player.tickets!.s2!.ticket!.flat().find((x) => x > 0)!;
    p2.send(act('m1', { type: 'mark', n }));
    await p2.answer('m1');
    const other = await p3.until('rules');
    expect(other).toMatchObject({ kind: 'rules', actor: null });
    expect(other.kind === 'rules' && other.action).toBeFalsy();
    expect(other.kind === 'rules' && other.view.tickets).toEqual({ s3: expect.anything() });

    [gm, p2, p3].forEach((c, i) => expect(assertOwnOnly(c, `s${i + 1}`)).toBeGreaterThan(0));
  });
});

describe('Most Likely To through the room', () => {
  it('three phones: a self-vote is refused, votes reach nobody else until all are in, then everyone gets the reveal; the host moves on', async () => {
    const r = await started(2, { def: mostLikelyToDef(2) });
    const [gm, p2, p3] = [r.gm, ...r.players] as [Client, Client, Client];
    const prompt = (await rulesWhere(p3, (v) => !!v.mlt?.prompt)).mlt!.prompt!;

    p2.send(act('self', { type: 'target', seat: 's2' }));
    expect(await p2.answer('self')).toMatchObject({ type: 'reject', reason: 'vote for someone else' });
    p2.send(act('v2', { type: 'target', seat: 's3' }));
    // The voter's own answer carries its ballot, and no public action.
    const own = await p2.answer('v2');
    expect(own).toMatchObject({ type: 'event', event: { kind: 'rules', view: { ballots: { s2: 's3' } } } });
    expect(own.type === 'event' && own.event.kind === 'rules' && own.event.action).toBeFalsy();
    // p3 learns only that s2 voted: no actor, no action, no ballot.
    const seen = await rulesWhere(p3, (v) => (v.mlt?.voted.length ?? 0) === 1);
    expect(seen.mlt).toMatchObject({ step: 'vote', voted: ['s2'], last: null });
    expect(seen.ballots).toEqual({});

    gm.send(act('v1', { type: 'target', seat: 's3' }));
    await gm.answer('v1');
    p3.send(act('v3', { type: 'target', seat: 's1' }));
    const last = await p3.answer('v3');
    const revealed = [await rulesWhere(gm, (v) => v.mlt?.step === 'reveal'), await rulesWhere(p2, (v) => v.mlt?.step === 'reveal'), last.type === 'event' && last.event.kind === 'rules' ? last.event.view : null];
    for (const v of revealed) {
      expect(v?.mlt).toMatchObject({ last: { prompt, votes: { s1: 's3', s2: 's3', s3: 's1' }, winners: ['s3'] }, scores: { s3: 1 } });
    }

    p2.send(act('d2', { type: 'done' }));
    expect(await p2.answer('d2')).toMatchObject({ type: 'reject' });
    gm.send(act('d1', { type: 'done' }));
    await gm.answer('d1');
    const next = await rulesWhere(p2, (v) => v.round === 2 && !!v.mlt?.prompt);
    expect(next.mlt!.prompt).not.toBe(prompt);
    [gm, p2, p3].forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });
});

describe('The Lobbyist through the room', () => {
  it('three phones: no answer, side, vote or Lobbyist reaches another phone before the reveal, reconnects included', async () => {
    const r = await started(2, { def: lobbyistDef(1) });
    const phones = [r.gm, ...r.players] as [Client, Client, Client];
    const seats = ['s1', 's2', 's3'];
    for (const c of phones) await rulesWhere(c, (v) => !!v.lobbyist?.prompt);
    for (const [i, c] of phones.entries()) {
      c.send(act(`say${i}`, { type: 'answer', yes: i === 0 }));
      expect(await c.answer(`say${i}`)).toMatchObject({ type: 'event' });
      // The others hear that an answer came in, not which.
      if (i === 0) expect(await phones[1].until('rules')).toMatchObject({ actor: 's1', action: { type: 'answer' }, view: { choices: {}, lobbyist: { answered: ['s1'] } } });
    }
    const lob = await runInDurableObject(r.stub, (room: Room) => room.rs!.lobbyist!.lobbyist!);
    expect(await alarm(r.stub)).toBeGreaterThan(Date.now() + 100_000); // the debate's clock

    phones[2].send({ type: 'resync', fromSeq: 0 });
    const back = (await phones[2].next('snapshot')).snapshot.rules!;
    expect([back.choices, back.sides]).toEqual([{ s3: false }, { s3: lob === 's3' }]);

    phones[0].send(act('talked', { type: 'done' }));
    await phones[0].answer('talked');
    const wrong = seats.find((s) => s !== lob)!;
    for (const [i, c] of phones.slice(0, 2).entries()) {
      c.send(act(`v${i}`, { type: 'target', seat: seats[i] === lob ? wrong : lob }));
      const own = await c.answer(`v${i}`);
      expect(own.type === 'event' && own.event.kind === 'rules' && own.event.action).toBeFalsy();
    }
    phones[1].send(act('again', { type: 'target', seat: 's3' }));
    expect(await phones[1].answer('again')).toMatchObject({ type: 'reject', reason: "you can't target now" });
    await rulesWhere(phones[2], (v) => v.lobbyist?.voted.length === 2);
    // Everything each phone was sent so far.
    phones.forEach((c, i) => {
      expect(assertOwnOnly(c, seats[i]!)).toBeGreaterThan(0);
      for (const v of views(c.all)) expect(v.lobbyist?.last ?? null).toBeNull();
      for (const m of c.all) if (m.type === 'event' && m.event.kind === 'shuffled') expect(m.event.cards.every((x) => 'hidden' in x)).toBe(true);
    });

    phones[2].send(act('v2', { type: 'target', seat: 's3' === lob ? wrong : lob }));
    await phones[2].answer('v2');
    expect((await rulesWhere(phones[1], (v) => v.lobbyist?.step === 'reveal')).lobbyist!.last).toMatchObject({ seat: lob, caught: true, answers: { s1: true, s2: false, s3: false } });
    phones.forEach((c, i) => assertOwnOnly(c, seats[i]!));
  });
});

describe('Charades through the room', () => {
  it('four phones: the actor’s teammate never receives the word; the actor and the other team do', async () => {
    const r = await started(3, { def: charadesDef(1, 60) });
    const [gm, p2, p3, p4] = [r.gm, ...r.players] as [Client, Client, Client, Client];
    gm.send(act('begin', { type: 'done' }));
    const word = (await rulesWhere(gm, (v) => !!v.words?.s1)).words!.s1!;
    expect((await rulesWhere(p2, (v) => !!v.words?.s2)).words).toEqual({ s2: word });
    expect((await rulesWhere(p4, (v) => !!v.words?.s4)).words).toEqual({ s4: word });
    p4.send(act('got', { type: 'answer', yes: true }));
    await p4.answer('got');
    const next = (await rulesWhere(p2, (v) => (v.guess?.got.length ?? 0) === 1)).words!.s2!;
    await rulesWhere(p3, (v) => (v.guess?.got.length ?? 0) === 1);
    expect(JSON.stringify(p3.all)).not.toContain(`"${next}"`);
    for (const v of views(p3.all)) expect(v.words ?? {}).toEqual({});
    [gm, p2, p3, p4].forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });
});

describe('Forehead through the room', () => {
  it('three phones: the guesser never receives the word in any message; the others each get it; Got it scores the guesser', async () => {
    const r = await started(2, { def: foreheadDef(1, 60) });
    const [gm, p2, p3] = [r.gm, ...r.players] as [Client, Client, Client];
    gm.send(act('begin', { type: 'done' }));
    await gm.answer('begin');
    const word = (await rulesWhere(p2, (v) => !!v.words?.s2)).words!.s2!;
    expect((await rulesWhere(p3, (v) => !!v.words?.s3)).words).toEqual({ s3: word });

    p3.send(act('got', { type: 'answer', yes: true }));
    await p3.answer('got');
    const after = await rulesWhere(p2, (v) => (v.guess?.got.length ?? 0) === 1);
    expect(after.guess).toMatchObject({ got: [word], scores: { s1: 1 } });
    const next = after.words!.s2!;
    expect(next).not.toBe(word);

    // The guesser saw the first word only once it was guessed (in `got`), and never the one up now.
    await rulesWhere(gm, (v) => (v.guess?.got.length ?? 0) === 1);
    expect(JSON.stringify(gm.all)).not.toContain(`"${next}"`);
    for (const v of views(gm.all)) expect(v.words ?? {}).toEqual({});
    [gm, p2, p3].forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });

  it('the turn clock runs whatever the room timer says; when it expires the next player is up to guess', async () => {
    const r = await started(2, { def: foreheadDef(1, 30) });
    expect(await alarm(r.stub)).toBeNull(); // nothing ticks until the guesser taps Start
    r.gm.send(act('begin', { type: 'done' }));
    await r.gm.answer('begin');
    const at = await alarm(r.stub);
    expect(at).toBeGreaterThan(Date.now() + 25_000);
    // Every phone is told when the clock runs out, on the events that started it.
    const told = r.players[0]!.all.filter((m) => m.type === 'event' && typeof m.turnAt === 'number');
    expect(told.length).toBeGreaterThan(0);
    await expireTurn(r.stub);
    await runDurableObjectAlarm(r.stub);
    const rs = await runInDurableObject(r.stub, (room: Room) => room.rs);
    expect(rs!.guess).toMatchObject({ step: 'ready', guesser: 's2', last: { guesser: 's1' } });
    expect(await alarm(r.stub)).toBeNull();
  });
});

describe('Name Place Animal Thing through the room', () => {
  it('three phones: typed answers reach nobody else, not even as an action, until all are done; then everyone gets them', async () => {
    const r = await started(2, { def: nameplaceDef('classic', 3, 90) });
    const [gm, p2, p3] = [r.gm, ...r.players] as [Client, Client, Client];
    p2.send(act('w2', { type: 'write', answers: ['SECRET-ANSWER-P2'] }));
    const own = await p2.answer('w2');
    expect(own).toMatchObject({ type: 'event', event: { kind: 'rules', view: { drafts: { s2: ['SECRET-ANSWER-P2'] } } } });
    p2.send(act('d2', { type: 'done' }));
    await p2.answer('d2');
    await rulesWhere(p3, (v) => (v.npat?.done.length ?? 0) === 1);
    for (const c of [gm, p3]) expect(JSON.stringify(c.all)).not.toContain('SECRET-ANSWER-P2');

    gm.send(act('d1', { type: 'done' }));
    await gm.answer('d1');
    p3.send(act('d3', { type: 'done' }));
    await p3.answer('d3');
    const shown = await rulesWhere(gm, (v) => v.npat?.step === 'review');
    expect(shown.npat!.last!.answers.s2).toEqual(['SECRET-ANSWER-P2', '', '', '']);
    [gm, p2, p3].forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });
});

describe('Hot Seat through the room', () => {
  it('three phones: the pick and the guesses reach nobody else until all are in; then everyone sees who was right', async () => {
    const r = await started(2, { def: hotSeatDef(1) });
    const [gm, p2, p3] = [r.gm, ...r.players] as [Client, Client, Client];
    gm.send(act('h1', { type: 'answer', yes: false }));
    expect(await gm.answer('h1')).toMatchObject({ type: 'event', event: { kind: 'rules', view: { choices: { s1: false } } } });
    const seen = await rulesWhere(p2, (v) => (v.hotseat?.answered.length ?? 0) === 1);
    expect(seen.choices).toEqual({});
    p2.send(act('h2', { type: 'answer', yes: false }));
    await p2.answer('h2');
    p3.send(act('h3', { type: 'answer', yes: true }));
    await p3.answer('h3');
    const shown = await rulesWhere(gm, (v) => v.hotseat?.step === 'reveal');
    expect(shown.hotseat!.last).toMatchObject({ seat: 's1', pick: false, guesses: { s2: false, s3: true }, right: ['s2'] });
    [gm, p2, p3].forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });
});

describe('Two Truths and a Lie through the room', () => {
  it('three phones: statements and lies never reach another phone before their turn; the write intents never show', async () => {
    const r = await started(2, { def: twoTruthsDef() });
    const phones = [r.gm, ...r.players] as [Client, Client, Client];
    for (const [i, c] of phones.entries()) {
      c.send(act(`w${i}`, { type: 'write', answers: [`secret ${i} a`, `secret ${i} b`, `secret ${i} c`], lie: i }));
      await c.answer(`w${i}`);
    }
    await rulesWhere(phones[1], (v) => !!v.drafts?.s2);
    expect(JSON.stringify(phones[1].all)).not.toContain('secret 0');
    expect(JSON.stringify(phones[1].all)).not.toContain('secret 2');
    for (const [i, c] of phones.entries()) {
      c.send(act(`d${i}`, { type: 'done' }));
      await c.answer(`d${i}`);
    }
    const up = await rulesWhere(phones[1], (v) => v.twotruths?.step === 'vote');
    expect(up.twotruths).toMatchObject({ subject: 's1', statements: ['secret 0 a', 'secret 0 b', 'secret 0 c'] });
    expect(JSON.stringify(phones[1].all)).not.toContain('secret 2');
    phones.forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });
});

describe('Hearts through the room', () => {
  it('passed cards reach only their new owner; the choices never show before the exchange', async () => {
    const r = await started(3, { def: heartsDef(100) });
    const all = [r.gm, ...r.players] as Client[];
    const snaps = await Promise.all(all.map(async (c, i) => {
      c.send({ type: 'resync', fromSeq: 0 });
      const s = (await c.next('snapshot')).snapshot;
      return s.zones[`hand@s${i + 1}`]!.cards.flatMap((x) => ('id' in x ? [x.id] : []));
    }));
    for (const [i, c] of all.entries()) c.send(act(`p${i}`, { type: 'passCards', cards: snaps[i]!.slice(0, 3) }));
    const v = await rulesWhere(r.players[0]!, (x) => !!x.received?.s2);
    expect(v.received).toEqual({ s2: snaps[0]!.slice(0, 3) });
    all.forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });
});

describe('Draw & Guess through the room', () => {
  it('only the drawer gets the word; only their strokes, for this turn, reach the others; a reconnect gets the drawing so far', async () => {
    const r = await started(2, { def: drawGuessDef(1, 80) });
    const [gm, p2, p3] = [r.gm, ...r.players] as [Client, Client, Client];
    gm.send(act('begin', { type: 'done' }));
    const word = (await rulesWhere(gm, (v) => !!v.words?.s1)).words!.s1!;
    await rulesWhere(p2, (v) => v.draw?.step === 'draw');
    const line = { kind: 'line' as const, pts: [10, 10, 500, 500], color: 'ink' as const, width: 2 };
    p2.send({ type: 'draw', turn: 1, op: line }); // not the drawer: dropped
    gm.send({ type: 'draw', turn: 2, op: line }); // not this turn: dropped
    gm.send({ type: 'draw', turn: 1, op: line });
    expect(await p3.next('drawing')).toEqual({ type: 'drawing', turn: 1, ops: [line] });
    expect(p2.inbox.filter((m) => m.type === 'drawing')).toHaveLength(0);
    expect(await p2.next('drawing')).toEqual({ type: 'drawing', turn: 1, ops: [line] });
    expect(gm.inbox.some((m) => m.type === 'drawing')).toBe(false); // never echoed to the drawer
    // A phone reconnecting mid-turn gets the whole drawing.
    p3.send({ type: 'resync', fromSeq: 0 });
    expect(await p3.next('drawing')).toEqual({ type: 'drawing', turn: 1, ops: [line], reset: true });
    // Guesses are public; the drawer marks the right one.
    p3.send(act('g', { type: 'write', answers: ['tiger'] }));
    await p3.answer('g');
    gm.send(act('ok', { type: 'pick', group: 0 }));
    const after = await rulesWhere(p2, (v) => v.draw?.step === 'ready' && !!v.draw.last);
    expect(after.draw!.last).toEqual({ drawer: 's1', word, winner: 's3' });
    for (const c of [p2, p3]) expect(views(c.all).filter((v) => v.draw?.step === 'draw').every((v) => !v.words?.[c === p2 ? 's2' : 's3'])).toBe(true);
    [gm, p2, p3].forEach((c, i) => assertOwnOnly(c, `s${i + 1}`));
  });
});

describe('intent routing', () => {
  it('rejects an unknown intent type outright and a rules intent in a game without rules', async () => {
    const r = await started(1);
    r.gm.send({ type: 'intent', reqId: 'x', intent: { type: 'teleport' } } as unknown as Parameters<Client['send']>[0]);
    expect(await r.gm.next('error')).toMatchObject({ code: 'bad-message' });
    r.gm.send(act('s', { type: 'spin' }));
    expect(await r.gm.answer('s')).toMatchObject({ type: 'reject', reason: 'this game has no rules' });
  });
});

describe('board and property games through the room', () => {
  it('Sea Battle: ships reach only their owner, placing them names nobody, and a reconnect keeps them', async () => {
    const r = await started(1, { def: seaBattleDef() });
    const [gm, p] = [r.gm, ...r.players] as [Client, Client];
    const ships = [0, 20, 40, 60, 80].map((at) => ({ at, down: false }));
    gm.send(act('f1', { type: 'fleet', ships }));
    await gm.answer('f1');
    const placed = await p.until('rules');
    expect([placed.actor, placed.kind === 'rules' && placed.action]).toEqual([null, undefined]);
    p.send(act('f2', { type: 'fleet', ships: ships.map((s) => ({ ...s, at: s.at + 5 })) }));
    await p.answer('f2');
    gm.send(act('s', { type: 'fire', cells: [5] }));
    await gm.answer('s');
    await rulesWhere(p, (v) => v.battle?.last?.hits === 1);
    p.send({ type: 'resync', fromSeq: 0 });
    const back = (await p.next('snapshot')).snapshot.rules!;
    expect(back.fleets!.s2![0]).toEqual({ at: 5, down: false });
    [gm, p].forEach((c, i) => expect(assertOwnOnly(c, `s${i + 1}`)).toBeGreaterThan(0));
    expect(JSON.stringify(views(p.all).map((v) => v.battle))).not.toContain('"fleet"');
  });

  it('Kriegsspiel: no unit, order, mission or fight of one side reaches the other phone before the end, reconnects included', async () => {
    const r = await started(1, { def: kriegsspielDef });
    const [gm, p] = [r.gm, ...r.players] as [Client, Client];
    const first = await rulesWhere(gm, (v) => v.krieg?.step === 'orders');
    const cells = first.kriegMine!.s1!.units.map((u) => u!.at);
    gm.send(act('d', { type: 'orders', orders: [{ unit: 0, to: 1 }], send: false }));
    await gm.answer('d');
    // A draft, then the real thing: nobody is named and nothing is told.
    const heard = await p.until('rules');
    expect(heard).toMatchObject({ actor: null });
    expect(heard.kind === 'rules' && heard.action).toBeFalsy();
    p.send(act('bad', { type: 'orders', orders: [{ unit: 0, to: 42 }], send: true }));
    expect(await p.answer('bad')).toMatchObject({ type: 'reject', reason: 'that unit can’t get there' });
    for (let turn = 1; turn <= 12; turn++) {
      const armies = await runInDurableObject(r.stub, (room: Room) => room.rs!.krieg!.armies);
      for (const [i, c] of [gm, p].entries()) {
        c.send(act(`t${turn}${i}`, { type: 'orders', orders: armies[`s${i + 1}`]![4] ? [{ unit: 4, to: 40 }] : [], send: true }));
        expect((await c.answer(`t${turn}${i}`)).type).toBe('event');
      }
      const over = await runInDurableObject(r.stub, (room: Room) => {
        const k = room.rs!.krieg!;
        // What each phone knows of the enemy is only what its side sees.
        return k.step === 'over' ? null : k.foes;
      });
      if (!over) break;
      gm.send({ type: 'resync', fromSeq: 0 });
      const back = (await gm.next('snapshot')).snapshot.rules!;
      expect(Object.keys(back.kriegMine!)).toEqual(['s1']);
      expect(back.kriegMine!.s1!.foes).toEqual(over.s1);
      expect(back.krieg!.result).toBeNull();
    }
    expect(cells.every((c) => c >= 70)).toBe(true);
    [gm, p].forEach((c, i) => expect(assertOwnOnly(c, `s${i + 1}`)).toBeGreaterThan(0));
    for (const c of [gm, p]) {
      for (const v of views(c.all)) if (v.krieg && v.krieg.step !== 'over') expect(v.krieg.result).toBeNull();
      // The dice come from shuffles: no phone may see their order, nor a log line that tells on anyone.
      for (const m of c.all) {
        if (m.type !== 'event') continue;
        if (m.event.kind === 'shuffled') expect(m.event.cards.every((x) => 'hidden' in x)).toBe(true);
        if (m.event.kind === 'ruleFlag') expect(m.event.messages.join()).toMatch(/^(winner: .*|game over)$/);
      }
    }
  });

  it('Who Is It?: each phone gets only its own face, and nobody hears which faces you turn down', async () => {
    const r = await started(1, { def: whoIsItDef() });
    const [gm, p] = [r.gm, ...r.players] as [Client, Client];
    const mine = await rulesWhere(gm, (v) => v.who?.turn === 's1');
    gm.send(act('d', { type: 'who', act: 'flip', n: 7 }));
    await gm.answer('d');
    for (;;) {
      const e = await p.until('rules');
      if (e.kind !== 'rules' || e.view.who?.left.s1 !== 23) continue;
      expect([e.actor, e.action]).toEqual([null, undefined]);
      break;
    }
    p.send({ type: 'resync', fromSeq: 0 });
    const back = (await p.next('snapshot')).snapshot.rules!;
    expect(back.boards!.s2!.face).not.toBe(mine.boards!.s1!.face);
    [gm, p].forEach((c, i) => expect(assertOwnOnly(c, `s${i + 1}`)).toBeGreaterThan(0));
    expect(JSON.stringify(views(p.all).map((v) => v.who))).not.toContain('faces');
  });

  it('Land Grab: no phone is ever sent a card from another hand or the stock; a reconnect gets its own hand', async () => {
    for (const def of [landGrab, landGrabCutThroat]) {
      const r = await started(2, { def });
      const all = [r.gm, ...r.players];
      await rulesWhere(all[2]!, (v) => v.land?.turn === 's1');
      const g = (await runInDurableObject(r.stub, (room: Room) => room.rs!.land))!;
      all[1]!.send({ type: 'resync', fromSeq: 0 });
      expect((await all[1]!.next('snapshot')).snapshot.rules!.hands).toEqual({ s2: g.hands.s2 });
      all.forEach((c, i) => {
        const seat = `s${i + 1}`;
        expect(assertOwnOnly(c, seat)).toBeGreaterThan(0);
        const seen = JSON.stringify(c.all);
        const hidden = [...Object.entries(g.hands).flatMap(([s, h]) => (s === seat ? [] : h)), ...g.draw];
        expect(hidden.filter((id) => seen.includes(`"${id}"`))).toEqual([]);
      });
    }
  });
});
