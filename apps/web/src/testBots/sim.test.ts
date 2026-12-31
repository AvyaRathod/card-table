import { cryptoRng, engine } from '@cardtable/engine';
import { type Seat, ServerMsg } from '@cardtable/schema';
import { ALL_GAMES, resolveGame } from '@cardtable/templates';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { pickCpuIntent } from './cpu';

/**
 * Plays every game with CPU seats only: the phone's seat is a spectator, so every playing seat is a CPU, and each CPU
 * move goes through the same path as a player's. The clock runs for STEPS bot turns per game. A crash fails the test;
 * a game that stops early (host-only steps, which only the phone's seat can take) is reported in the summary, not failed,
 * except the games in FINISH: bots alone must bring those to the end (or to a round's scores, where the host taps on).
 * Spades is left out: random bids may never reach its target score.
 */
const STEPS = 400;
const STEP_MS = 4000; // the longest pause before a bot moves
const FINISH = new Set<string>(['scat', 'german-whist', 'speed', 'hearts', 'judgement', 'elevens', 'go-boom', 'golf', 'ten-rush', 'four-in-a-row', 'goose', 'bagh-chal', 'reversi', 'latrunculi', 'sea-battle', 'kriegsspiel', 'who-is-it', 'mansion-of-happiness', 'same-same', 'land-grab', 'land-grab-cut-throat']);
/** Random play can be long: this is far past any game seen, so only a stall reaches it. */
const FINISH_STEPS = 5000;

type Row = { game: string; cpuEvents: number; rejects: number; phase: string; turn: string | null };
const rows: Row[] = [];

afterEach(() => vi.useRealTimers());
afterAll(() => {
  if (rows.length) console.log(rows.map((r) => `${r.game.padEnd(26)} cpuEvents=${String(r.cpuEvents).padStart(5)} rejects=${r.rejects} ${r.phase} turn=${r.turn}`).join('\n'));
});

describe('CPU seats play every game', () => {
  for (const game of ALL_GAMES) {
    it(game.name, () => {
      vi.useFakeTimers();
      const row: Row = { game: game.name, cpuEvents: 0, rejects: 0, phase: '?', turn: null };
      rows.push(row);
      const r = resolveGame(game.id, {}, game.local ? 'local' : 'online');
      expect(r.ok, r.ok ? '' : r.error).toBe(true);
      if (!r.ok) return;
      const def = r.def;
      const n = Math.min(def.players.max, Math.max(def.players.min, 4));
      const seats: Seat[] = [
        { id: 's0', name: 'You', role: 'gm', plays: false },
        ...Array.from({ length: n }, (_, i): Seat => ({ id: `s${i + 1}`, name: `P${i + 1}`, role: 'player', plays: true })),
      ];
      const transport = new InProcessTransport(engine, def, seats, cryptoRng());
      try {
        transport.onMessage((m: ServerMsg) => {
          if (m.type === 'event' && m.reqId?.startsWith('cpu-')) row.cpuEvents++;
          if (m.type === 'reject') row.rejects++;
          // An online phone drops what this schema refuses: the game would freeze there.
          if (m.type === 'event') expect(ServerMsg.safeParse(m).error?.issues.slice(0, 2), m.event.kind).toBeUndefined();
        });
        transport.enableBots(pickCpuIntent);
        vi.advanceTimersByTime((FINISH.has(game.id) ? FINISH_STEPS : STEPS) * STEP_MS);
        let rules: string | undefined;
        transport.onMessage((m: ServerMsg) => {
          if (m.type === 'snapshot') {
            rules = m.snapshot.rules?.phase;
            row.phase = m.snapshot.phase;
            row.turn = m.snapshot.turn;
          }
        });
        transport.send({ type: 'resync', fromSeq: 0 });
        expect(row.rejects).toBe(0);
        if (FINISH.has(game.id)) expect(row.phase === 'ended' || rules === 'summary', `bots stopped: ${row.phase}, ${rules}, turn ${row.turn}`).toBe(true);
      } finally {
        transport.close();
      }
    });
  }
});
