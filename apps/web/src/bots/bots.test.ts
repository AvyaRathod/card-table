import { cryptoRng, engine } from '@cardtable/engine';
import { type Seat, ServerMsg } from '@cardtable/schema';
import { gameById, resolveGame } from '@cardtable/templates';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { BOT_GAMES, BOT_LEVELS, type BotLevel, baghMove, fourMove, makeBot, reversiMove, seaShots } from '.';

afterEach(() => vi.useRealTimers());

/** One game between two bots (the phone's seat only watches), played to its end. Returns the winners' seats (none = a draw). */
function play(id: string, levels: [BotLevel, BotLevel]): string[] {
  vi.useFakeTimers();
  const r = resolveGame(gameById(id as 'speed').id, {}, 'online');
  if (!r.ok) throw new Error(r.error);
  const seats: Seat[] = [
    { id: 's0', name: 'You', role: 'gm', plays: false },
    { id: 's1', name: 'A', role: 'player', plays: true },
    { id: 's2', name: 'B', role: 'player', plays: true },
  ];
  const t = new InProcessTransport(engine, r.def, seats, cryptoRng());
  let winners: string[] = [];
  let over = false;
  let rejects = 0;
  t.onMessage((m: ServerMsg) => {
    if (m.type === 'reject') rejects++;
    if (m.type === 'event' && m.event.kind === 'rules') (winners = m.event.view.winners), (over ||= m.event.view.phase === 'over');
    if (m.type === 'event' && m.event.kind === 'ended') over = true;
    if (m.type === 'snapshot') winners = m.snapshot.rules?.winners ?? winners;
  });
  const bots = { s1: makeBot(levels[0]), s2: makeBot(levels[1]) };
  t.enableBots(
    (def, state, rs, seat, rng, memory) => {
      // Between rounds a person taps on; here the first bot does.
      if (seat === 's1' && (rs?.bagh?.step === 'reveal' || rs?.four?.step === 'reveal' || rs?.who?.step === 'reveal')) return { type: 'done' };
      return bots[seat as 's1'].pick(def, state, rs, seat, rng, memory);
    },
    bots.s1.delay,
  );
  for (let i = 0; i < 20000 && !winners.length && !over; i++) vi.advanceTimersByTime(1000);
  t.close();
  expect(rejects, `${id}: a bot's move was refused`).toBe(0);
  expect(over || winners.length > 0, `${id}: never ended`).toBe(true);
  return winners;
}

describe('the computer opponent', () => {
  for (const id of BOT_GAMES)
    it(`${id}: every level plays a game to the end, only with legal moves`, () => {
      // Against Easy: two Hard players of Four in a Row can draw for ever.
      // Bagh Chal can be drawn, and Kriegsspiel can end with neither mission done.
      for (const l of BOT_LEVELS) expect(play(id, [l.id, 'easy']).length, l.id).toBeGreaterThan(['bagh-chal', 'kriegsspiel'].includes(id) ? -1 : 0);
    }, 60_000);

  // Who-is-it is the closest (73% won), so it plays more games: over 20, luck failed it one run in eight.
  it.each([['german-whist', 20], ['speed', 20], ['ten-rush', 20], ['latrunculi', 10], ['bagh-chal', 6], ['who-is-it', 200], ['reversi', 4]] as const)('%s: hard beats easy far more often than not', (id, games) => {
    let wins = 0;
    for (let i = 0; i < games; i++) wins += play(id, i % 2 ? ['easy', 'hard'] : ['hard', 'easy']).includes(i % 2 ? 's2' : 's1') ? 1 : 0;
    expect(wins).toBeGreaterThanOrEqual(games * 0.62);
  }, 120_000);

  it('kriegsspiel: hard carries out its mission more often than easy, from either side', () => {
    let [hard, easy] = [0, 0];
    for (let i = 0; i < 60; i++) {
      const won = play('kriegsspiel', i % 2 ? ['easy', 'hard'] : ['hard', 'easy']);
      if (won.includes(i % 2 ? 's2' : 's1')) hard++;
      if (won.includes(i % 2 ? 's1' : 's2')) easy++;
    }
    expect(hard).toBeGreaterThan(easy + 10);
  }, 120_000);

  it('four in a row: takes a win, else blocks', () => {
    const cells = Array<string | null>(42).fill(null);
    cells[35] = cells[36] = cells[37] = 'b';
    for (const level of ['medium', 'hard'] as const) {
      expect(fourMove(level, cells, 'b', 'a')).toBe(3);
      expect(fourMove(level, cells, 'a', 'b')).toBe(3);
    }
  });

  it('bagh chal: eats a goat, and does not leave one to be eaten', () => {
    const at = (rows: string) => [...rows.replace(/ /g, '')].map((x) => (x === '.' ? null : (x as 'T' | 'G')));
    const base = { step: 'play' as const, games: 1, game: 1, order: ['g', 't'], tigers: 't', turns: 9, eaten: 0, last: null, result: null, scores: {}, seen: [] };
    for (const level of ['medium', 'hard'] as const) {
      expect(baghMove(level, { ...base, turn: 't', left: 9, cells: at('T..GT ..... ..... ..... T...T') }, 't')).toEqual({ from: 4, to: 2, ate: 3 });
      // The goat on 3 can be jumped to 2: only a goat there saves it.
      expect(baghMove(level, { ...base, turn: 'g', left: 9, cells: at('T..GT ..... ..... ..... T...T') }, 'g').to).toBe(2);
    }
  });

  it('reversi: takes a corner', () => {
    const cells = Array<string | null>(64).fill(null);
    [cells[0], cells[1], cells[2], cells[18], cells[19], cells[20]] = [null, 'b', 'a', 'a', 'b', 'b'];
    const r = { step: 'play' as const, order: ['a', 'b'], turn: 'a', turns: 9, cells, left: null, last: null, passed: null, late: false };
    expect(reversiMove('medium', r, 'a')).toBe(0);
  });

  it('sea battle: follows a line of hits', () => {
    for (const level of ['medium', 'hard'] as const) expect([43, 46]).toContain(seaShots(level, new Set([44, 45]), new Set([44, 45]), new Set(), [0, 1, 2], 1)[0]);
  });
});
