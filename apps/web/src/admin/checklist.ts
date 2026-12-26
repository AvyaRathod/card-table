import type { GameDef } from '@cardtable/schema';

/** `id` is what the server keeps, so it never changes; the words can. */
export type Check = { id: string; text: string };

/** What to try with friends before a game goes live: only what this game can do (its players, its own phones, one phone passed round). */
export function checksFor({ def, online, local }: { def: GameDef; online?: boolean; local?: boolean }): Check[] {
  const { min, max } = def.players;
  const checks: (Check | false)[] = [
    !!online && { id: 'join', text: 'Everyone joined from their own phone with the room code or link' },
    { id: 'rules', text: max > 1 ? 'New players understood what to do from the screen, without anyone explaining' : 'You understood what to do from the screen alone' },
    { id: 'fewest', text: max === 1 ? 'Played a full game' : min === max ? `Played a full game with ${min} players` : `Played a full game with the fewest players (${min})` },
    max > min && { id: 'more', text: `Played a full game with a bigger group (up to ${max})` },
    { id: 'result', text: max > 1 ? 'Turns, scores and the winner were right' : 'The moves and the ending were right' },
    !!local && max > 1 && { id: 'one-phone', text: 'Played it on one phone, passed around' },
    { id: 'phones', text: 'Everything fits and is easy to tap on an iPhone and an Android phone' },
    { id: 'return', text: max > 1 && online ? 'Someone closed the app mid-game, came back and carried on' : 'Closed the app mid-game, came back and carried on' },
    { id: 'again', text: max > 1 ? 'It was fun: the group would play it again' : 'It was fun: you would play it again' },
  ];
  return checks.filter((c) => c !== false);
}
