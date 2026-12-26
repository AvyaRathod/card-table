import { engine, seededRng, verifyDeck } from '@cardtable/engine';
import { type CardSlot, type GameDef, type GameIntent, type GameState, type RedactedEvent, type ServerMsg, type ViewCard, zoneKey } from '@cardtable/schema';
import { bluffPlain as bluff } from '@cardtable/templates';
import { rummy } from '../../packages/templates/test/sampleGame';
import { env, evictDurableObject, runDurableObjectAlarm, runInDurableObject, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { newCode } from '../../apps/server/src/index';
import { Client, waitFor, tick } from './client';

/** SIM_SEED=<n> reproduces a run (SIM_SEED=random picks one); SIM_STEPS sets steps per game. */
const SEED = env.SIM_SEED === 'random' ? Math.floor(Math.random() * 2 ** 31) : Number(env.SIM_SEED) || 20261202;
const STEPS = Number(env.SIM_STEPS) || 500;

type Room = ReturnType<typeof env.ROOM.get>;
const serverState = (stub: Room) => runInDurableObject(stub, (room) => room.state);

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]! : NaN;
};

/** Independent of the engine: a face may reach `viewer` only if face up, in an `all` zone, or in their own `owner` zone. */
function leaks(def: GameDef, msgs: ServerMsg[], viewer: string): string[] {
  const out: string[] = [];
  const check = (key: string, c: ViewCard) => {
    if ('hidden' in c) return;
    const [zone, seat] = key.split('@');
    const vis = def.zones.find((z) => z.id === zone)!.visibility;
    if (!(c.faceUp || vis === 'all' || (vis === 'owner' && seat === viewer))) out.push(`${viewer} saw ${c.id} in ${key}`);
  };
  for (const m of msgs) {
    const snap = m.type === 'snapshot' || m.type === 'welcome' ? m.snapshot : null;
    if (snap) {
      if ('commit' in snap) out.push(`${viewer} got the deck commitment in a snapshot`);
      for (const [key, z] of Object.entries(snap.zones)) z.cards.forEach((c) => check(key, c));
    }
    if (m.type !== 'event') continue;
    const e = m.event;
    if (e.kind === 'moved') e.cards.forEach((c) => check(zoneKey(e.to), c));
    if (e.kind === 'flipped' || e.kind === 'shuffled' || e.kind === 'peeked') e.cards.forEach((c) => check(zoneKey(e.zone), c));
  }
  return out;
}

/** A random intent that looks legal from what `c` sees (the room may still refuse it). */
function randomIntent(rnd: () => number, c: Client, def: GameDef): GameIntent {
  const v = c.room.snapshot!;
  const me = c.seat!;
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)]!;
  const hand = { zone: 'hand', seat: me };
  const mine = v.zones[zoneKey(hand)]!.cards.filter((x): x is CardSlot => !('hidden' in x));
  const isBluff = def.id === 'bluff';
  const gm = v.seats.find((s) => s.id === me)?.role === 'gm';
  if (gm && v.phase === 'paused') return { type: 'resume' };
  if (gm && rnd() < 0.03) return { type: 'pause' };
  const options: (() => GameIntent | null)[] = [
    () => ({ type: 'move', from: { zone: 'draw' }, to: hand, cards: { top: 1 } }),
    () => (mine.length ? { type: 'move', from: hand, to: { zone: isBluff ? 'centre' : 'discard' }, cards: { ids: [pick(mine).id] }, ...(isBluff ? { faceUp: false } : {}) } : null),
    () => ({ type: 'sort', zone: hand, order: mine.map((x) => x.id).sort(() => rnd() - 0.5) }),
    () => ({ type: 'endTurn' }),
    () => (isBluff ? { type: 'flip', zone: { zone: 'centre' }, cards: { top: 1 } } : mine.length ? { type: 'flip', zone: hand, cards: { ids: [pick(mine).id] } } : null),
    () => (isBluff ? { type: 'move', from: { zone: 'centre' }, to: hand, cards: { top: 1 + Math.floor(rnd() * 3) } } : { type: 'move', from: { zone: 'discard' }, to: hand, cards: { top: 1 } }),
    () => (isBluff ? null : { type: 'counter', counter: { counter: 'points', seat: me }, delta: 1 + Math.floor(rnd() * 5) }),
  ];
  for (;;) {
    const i = pick(options)();
    if (i) return i;
  }
}

interface Stats {
  latency: number[];
  resync: number[];
  restart: number;
  steps: number;
  intents: number;
  rejects: number;
  drops: number;
  reloads: number;
  dups: number;
  bursts: number;
}

async function runGame(def: GameDef, seed: number, steps: number): Promise<Stats> {
  const r = seededRng(seed);
  const rnd = () => r.nextUint32() / 2 ** 32;
  const stats: Stats = { latency: [], resync: [], restart: 0, steps, intents: 0, rejects: 0, drops: 0, reloads: 0, dups: 0, bursts: 0 };

  // create → hello → approveJoin ×4 → start
  // Straight on the Durable Object: the simulation also drives the old rule-less Bluff table, which POST /rooms (registered games only) refuses.
  const code = newCode();
  const stub = env.ROOM.get(env.ROOM.idFromName(code));
  const gmToken = (await stub.create(code, def, 'GM', true, null, 60))!;
  expect(gmToken).toBeTruthy();
  const host = new Client('GM', '10.9.0.1', code);
  host.start(gmToken);
  await waitFor(() => host.seat === 's1' && !!host.room.lobby, 'GM welcome');
  const clients = [host];
  for (let i = 2; i <= 5; i++) {
    const p = new Client(`P${i}`, `10.9.0.${i}`, code);
    p.start();
    await waitFor(() => !!host.room.lobby?.pending.length, `${p.name} join request`);
    host.send({ type: 'approveJoin', joinId: host.room.lobby!.pending[0]!.joinId }, false);
    await waitFor(() => !!p.seat, `${p.name} welcome`);
    clients.push(p);
  }
  host.send({ type: 'start' }, false); // its events reach the GM before it holds state, so the transport swaps them for a snapshot

  const backAt = new Map<Client, number>();
  const online = () => clients.filter((c) => c.online);

  /** Wait until every online phone is connected, has no unanswered intent, and holds the room's seq. */
  async function settle(what: string): Promise<GameState> {
    const end = Date.now() + 5000;
    for (;;) {
      const on = online();
      if (on.every((c) => c.transport.status === 'open' && c.outstanding.size === 0 && c.room.snapshot)) {
        const st = (await serverState(stub))!;
        if (st && on.every((c) => c.room.snapshot!.seq === st.seq)) return st;
      }
      if (Date.now() > end) {
        const st = await serverState(stub);
        const who = clients.map((c) => `${c.name}(${c.seat}) online=${c.online} ${c.transport.status} seq=${c.room.snapshot?.seq} out=[${[...c.outstanding]}]`);
        throw new Error(`settle timed out after ${what}; server seq=${st?.seq}\n${who.join('\n')}`);
      }
      await tick();
    }
  }

  /** Every invariant that must hold whenever the table is quiet. */
  function check(st: GameState, when: string) {
    for (const c of clients) {
      expect(c.errors, `${when}: seq gaps at ${c.name}`).toEqual([]);
      const leaked = leaks(st.def, c.raw.slice(c.scanned), c.seat!);
      c.scanned = c.raw.length;
      expect(leaked, `${when}: hidden cards leaked`).toEqual([]);
      for (const [reqId, a] of c.acks) expect(a.size, `${when}: ${reqId} answered differently: ${[...a]}`).toBe(1);
    }
    for (const c of online()) expect(c.room.snapshot, `${when}: ${c.name} (${c.seat}) view`).toEqual(engine.redactState(st, c.seat!));
    const ids = Object.values(st.zones).flatMap((z) => z.cards.map((c) => c.id));
    expect(new Set(ids).size, `${when}: duplicate card`).toBe(ids.length);
    expect(ids.sort(), `${when}: cards lost or invented`).toEqual([...st.commit!.deckOrder].sort());
  }

  /** Bring `c` back online and time how long until it holds the room's state again. */
  async function reconnect(c: Client, what: string) {
    const t0 = performance.now();
    c.setOnline();
    backAt.delete(c);
    await waitFor(() => c.transport.status === 'open' && !!c.room.snapshot, `${c.name} resume`);
    const st = await settle(what);
    stats.resync.push(performance.now() - t0);
    return st;
  }

  let st = await settle('start');
  check(st, 'start');
  const gmClient = () => clients.find((c) => c.seat === st.seats.find((s) => s.role === 'gm')!.id)!;
  const evictAt = Math.floor(steps * 0.4);
  const handoverAt = Math.floor(steps * 0.7);

  for (let step = 0; step < steps; step++) {
    const when = `${def.id} step ${step}`;
    for (const [c, at] of backAt) if (step >= at) st = await reconnect(c, `${when} reconnect ${c.name}`);

    if (step === evictAt) {
      // Cold restart that also drops every socket: the room reloads from snapshot + log, every phone resumes.
      const t0 = performance.now();
      const welcomes = () => clients.map((c) => c.raw.filter((m) => m.type === 'welcome').length);
      const w0 = welcomes();
      await evictDurableObject(stub, { webSockets: 'close' });
      expect(await serverState(stub), `${when}: state after restart`).toEqual(st);
      await waitFor(() => welcomes().every((n, i) => !clients[i]!.online || n > w0[i]!), 'every online phone re-welcomed after restart');
      st = await settle(`${when} restart`);
      stats.restart = performance.now() - t0;
    } else if (step === handoverAt) {
      // GM names a successor, then vanishes long enough for the alarm to hand over.
      const gm = gmClient();
      const succ = online().find((c) => c !== gm)!;
      gm.send({ type: 'setSuccessor', seat: succ.seat }, false);
      await waitFor(() => succ.room.lobby?.successor === succ.seat, 'successor set');
      gm.drop();
      backAt.set(gm, step + 5);
      await waitFor(() => succ.room.lobby?.seats.find((s) => s.id === gm.seat)?.connected === false, 'GM seen as gone');
      await runInDurableObject(stub, (room) => void (room.gmGoneAt = Date.now() - 61_000));
      await runDurableObjectAlarm(stub);
      st = await settle(`${when} handover`);
      expect(st.seats.find((s) => s.role === 'gm')?.id, `${when}: successor is GM`).toBe(succ.seat);
      expect(succ.room.log.at(-1), `${when}: gmChanged by the system`).toMatchObject({ kind: 'gmChanged', seat: succ.seat, actor: null });
    } else {
      const x = rnd();
      const on = online();
      if (x < 0.06 && on.length > 2) {
        // Network drop, half the time with an intent still in flight (the transport resends it after the welcome).
        const c = on[Math.floor(rnd() * on.length)]!;
        if (rnd() < 0.5 && c.room.snapshot) c.send(randomIntent(rnd, c, def));
        c.drop();
        backAt.set(c, step + 1 + Math.floor(rnd() * 6));
        stats.drops++;
      } else if (x < 0.2) {
        // Several phones tap at once: intents race each other into the room.
        for (const c of on) {
          if (rnd() >= 0.6) continue;
          c.send(randomIntent(rnd, c, def));
          stats.intents++;
        }
        stats.bursts++;
      } else if (x < 0.22) {
        // App killed and reopened: fresh state, rejoin with the stored token from lastSeq 0.
        const c = on[Math.floor(rnd() * on.length)]!;
        const t0 = performance.now();
        c.transport.close();
        c.start(c.token);
        st = await settle(`${when} reload ${c.name}`);
        stats.resync.push(performance.now() - t0);
        stats.reloads++;
      } else if (x < 0.28) {
        // Resend a recent reqId (within the room's memory of 50 per seat): must replay the same answer, never re-apply.
        const c = on[Math.floor(rnd() * on.length)]!;
        const recent = [...c.acks.keys()].slice(-20);
        const reqId = recent[Math.floor(rnd() * recent.length)];
        const intent = reqId && c.sentIntents.get(reqId);
        if (intent) {
          const before = c.arrivals.get(reqId) ?? 0;
          c.resend(reqId, intent);
          const st2 = await settle(`${when} dup ${reqId}`);
          expect(st2.seq, `${when}: duplicate ${reqId} changed the log`).toBe(st.seq);
          expect(c.arrivals.get(reqId), `${when}: duplicate ${reqId} got no answer`).toBeGreaterThan(before);
          stats.dups++;
        }
      } else {
        const c = on[Math.floor(rnd() * on.length)]!;
        const all = clients.every((k) => k.online && k.transport.status === 'open');
        const t0 = performance.now();
        const reqId = c.send(randomIntent(rnd, c, def));
        stats.intents++;
        st = await settle(`${when} intent ${reqId}`);
        const [a] = c.acks.get(reqId) ?? [];
        if (all && typeof a === 'number') stats.latency.push(Math.max(...clients.map((k) => k.appliedAt.get(a)!)) - t0);
      }
    }
    st = await settle(when);
    check(st, when);
  }

  // Everyone back, the GM of the moment ends the game; the revealed deck must match the commitment.
  for (const c of [...backAt.keys()]) st = await reconnect(c, `${def.id} final reconnect`);
  const gm = gmClient();
  if (st.phase === 'paused') gm.send({ type: 'resume' });
  gm.send({ type: 'end' });
  st = await settle(`${def.id} end`);
  check(st, `${def.id} end`);
  expect(st.phase).toBe('ended');
  const startedSeen = clients.flatMap((c) => c.raw.flatMap((m) => (m.type === 'event' && m.event.kind === 'started' ? [m.event] : [])));
  expect(startedSeen.length, 'someone received `started`').toBeGreaterThan(0);
  const hashes = new Set(startedSeen.map((e) => (e as Extract<RedactedEvent, { kind: 'started' }>).deckHash));
  expect(hashes.size, 'everyone got the same deckHash').toBe(1);
  for (const c of clients) {
    const ended = c.room.log.find((e) => e.kind === 'ended');
    if (ended?.kind !== 'ended') throw new Error(`${c.name} has no ended event`);
    expect(verifyDeck([...hashes][0]!, ended.deckOrder, ended.salt), `${c.name} deck verifies`).toBe(true);
    expect(ended.deckOrder).toEqual(st.commit!.deckOrder);
  }
  for (const c of clients) c.transport.close();
  stats.rejects = clients.reduce((n, c) => n + [...c.acks.values()].filter((a) => a.has('rejected')).length, 0);
  return stats;
}

function report(name: string, s: Stats) {
  const f = (xs: number[]) => `p50 ${pct(xs, 50).toFixed(1)} ms, p95 ${pct(xs, 95).toFixed(1)} ms, max ${Math.max(...xs).toFixed(1)} ms (n=${xs.length})`;
  console.log(
    `[sim ${name} seed=${SEED}] ${s.steps} steps, ${s.intents} intents (${s.rejects} rejected), ${s.drops} drops, ${s.reloads} reloads, ${s.dups} dup resends, ${s.bursts} concurrent bursts\n` +
      `  intent→all screens: ${f(s.latency)}\n  resync after reconnect: ${f(s.resync)}\n  cold restart → all resynced: ${s.restart.toFixed(1)} ms`,
  );
}

describe(`multi-client simulation (seed ${SEED}, reproduce with SIM_SEED=${SEED})`, () => {
  for (const [i, def] of [rummy, bluff].entries()) {
    it(`${def.name}: 5 phones, random play + drops + dup reqIds + DO restart + GM handover`, async () => {
      let stats: Stats;
      try {
        stats = await runGame(def, SEED + i, STEPS);
      } catch (e) {
        console.error(`SIM FAILED: ${def.id} seed=${SEED + i}. Reproduce: SIM_SEED=${SEED} pnpm --filter e2e test`);
        throw e;
      }
      report(def.id, stats);
      // PRD targets are for real networks (300 ms tap→screens, 2 s resync); in-process must sit well inside them.
      expect(pct(stats.latency, 95)).toBeLessThan(300);
      expect(pct(stats.resync, 95)).toBeLessThan(2000);
      expect(stats.latency.length).toBeGreaterThan(STEPS / 4);
    });
  }
});
