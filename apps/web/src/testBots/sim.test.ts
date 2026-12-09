import { cryptoRng, engine } from '@cardtable/engine';
import type { Seat, ServerMsg } from '@cardtable/schema';
import { ALL_GAMES, resolveGame } from '@cardtable/templates';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { pickCpuIntent } from './cpu';

/**
 * Plays every game with CPU seats only: the phone's seat is a spectator, so every playing seat is a CPU, and each CPU
 * move goes through the same path as a player's. The clock runs for STEPS bot turns per game. A crash fails the test;
 * a game that stops early (host-only steps, which only the phone's seat can take) is reported in the summary, not failed.
 */
const STEPS = 400;
const STEP_MS = 1000;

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
        });
        transport.enableBots(pickCpuIntent);
        vi.advanceTimersByTime(STEPS * STEP_MS);
        transport.onMessage((m: ServerMsg) => {
          if (m.type === 'snapshot') {
            row.phase = m.snapshot.phase;
            row.turn = m.snapshot.turn;
          }
        });
        transport.send({ type: 'resync', fromSeq: 0 });
      } finally {
        transport.close();
      }
    });
  }
});
