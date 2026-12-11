import { levelOf } from '@cardtable/templates';

/** What trophies are counted from: the player's games on the account, their level and friends. */
export type Stats = { games: { gameId: string; played: number; wins: number }[]; xp: number; friends: number };
export type Trophy = { id: string; icon: string; name: string; about: string; goal: number; have: number; earned: boolean };

const TROPHIES: { id: string; icon: string; name: string; about: string; goal: number; of: (s: Stats) => number }[] = [
  { id: 'first-game', icon: '🃏', name: 'First deal', about: 'Finish a game', goal: 1, of: (s) => total(s, 'played') },
  { id: 'regular', icon: '🪑', name: 'Regular', about: 'Finish 10 games', goal: 10, of: (s) => total(s, 'played') },
  { id: 'veteran', icon: '🎖️', name: 'Veteran', about: 'Finish 50 games', goal: 50, of: (s) => total(s, 'played') },
  { id: 'first-win', icon: '🥇', name: 'First win', about: 'Win a game', goal: 1, of: (s) => total(s, 'wins') },
  { id: 'champion', icon: '🏆', name: 'Champion', about: 'Win 25 games', goal: 25, of: (s) => total(s, 'wins') },
  { id: 'specialist', icon: '🎯', name: 'Specialist', about: 'Win one game 5 times', goal: 5, of: (s) => Math.max(0, ...s.games.map((g) => g.wins)) },
  { id: 'explorer', icon: '🧭', name: 'Explorer', about: 'Play 5 different games', goal: 5, of: (s) => s.games.length },
  { id: 'level-5', icon: '⭐', name: 'Rising star', about: 'Reach level 5', goal: 5, of: (s) => levelOf(s.xp).level },
  { id: 'level-10', icon: '🌟', name: 'High roller', about: 'Reach level 10', goal: 10, of: (s) => levelOf(s.xp).level },
  { id: 'social', icon: '🤝', name: 'Good company', about: 'Add a friend', goal: 1, of: (s) => s.friends },
];

function total(s: Stats, k: 'played' | 'wins') {
  return s.games.reduce((n, g) => n + g[k], 0);
}

/** Every trophy, earned or not, with how far along the player is (capped at the goal). */
export function trophies(s: Stats): Trophy[] {
  return TROPHIES.map(({ of, ...t }) => {
    const have = Math.min(of(s), t.goal);
    return { ...t, have, earned: have >= t.goal };
  });
}
