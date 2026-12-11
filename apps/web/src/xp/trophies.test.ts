import { describe, expect, it } from 'vitest';
import { trophies } from './trophies';

const earned = (s: Parameters<typeof trophies>[0]) => trophies(s).filter((t) => t.earned).map((t) => t.id);

describe('trophies', () => {
  it('a new player has none, with progress at zero', () => {
    const all = trophies({ games: [], xp: 0, friends: 0 });
    expect(all.filter((t) => t.earned)).toEqual([]);
    expect(all.find((t) => t.id === 'level-5')!.have).toBe(1); // everyone starts at level 1
  });

  it('counts games, wins, variety, level and friends', () => {
    const games = [
      { gameId: 'hearts', played: 8, wins: 5 },
      { gameId: 'rummy-13', played: 3, wins: 0 },
    ];
    expect(earned({ games, xp: 0, friends: 1 })).toEqual(['first-game', 'regular', 'first-win', 'specialist', 'social']);
    const explorer = trophies({ games: ['a', 'b', 'c', 'd', 'e'].map((gameId) => ({ gameId, played: 1, wins: 0 })), xp: 10_000, friends: 0 });
    expect(explorer.filter((t) => t.earned).map((t) => t.id)).toEqual(['first-game', 'explorer', 'level-5', 'level-10']);
    expect(trophies({ games, xp: 0, friends: 3 }).find((t) => t.id === 'regular')).toMatchObject({ have: 10, goal: 10 });
  });
});
