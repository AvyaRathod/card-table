import { redactRulesView } from '@cardtable/schema';
import { describe, expect, it } from 'vitest';
import { NO_CLOCK, deadline, skipTurn, viewOf } from '../src';
import { room } from './harness';

const WORDS = 8;
const drawDef = (rounds = 1, seconds = 80) => ({
  schema: 1,
  id: 'draw-guess',
  name: 'Draw & Guess',
  players: { min: 3, max: 20 },
  deck: { base: 'text', pack: 'test', prompts: Array(WORDS).fill(1), answers: 1 },
  zones: ['box', 'words', 'current', 'used'].map((id) => ({ id, owner: 'table', layout: 'stack', visibility: 'none', perms: {} })),
  setup: [{ move: { from: 'box', to: 'words', count: WORDS } }, { shuffle: 'words' }],
  turns: { order: 'clockwise', enforce: true },
  turn: { pattern: 'draw', rounds, seconds },
  counters: [],
});
type Room = ReturnType<typeof room>;
const t = (r: Room) => r.rs.draw!;
const guess = (r: Room, seat: string, text: string) => r.rule(seat, { type: 'write', answers: [text] });
const timeout = (r: Room) => {
  r.take(skipTurn(r.def, r.state, r.rs));
  r.drain();
};

describe('Draw & Guess (draw pattern)', () => {
  it('only the drawer gets the word; guesses are public; the drawer taps the right one: a point each, next drawer', () => {
    const r = room(drawDef(), 3, 1);
    expect(t(r)).toMatchObject({ step: 'ready', drawer: 's1' });
    expect(r.rule('s2', { type: 'done' })).toMatchObject({ ok: false });
    r.rule('s1', { type: 'done' });
    const word = t(r).word!;
    const v = viewOf(r.rs);
    expect(redactRulesView(v, 's1').words).toEqual({ s1: word });
    expect(redactRulesView(v, 's2').words).toEqual({});
    expect(guess(r, 's1', 'cat')).toMatchObject({ ok: false }); // the drawer doesn't guess
    expect(guess(r, 's2', '   ')).toMatchObject({ ok: false });
    guess(r, 's2', 'dog');
    guess(r, 's3', ' cat ');
    expect(t(r).guesses).toEqual([{ seat: 's2', text: 'dog' }, { seat: 's3', text: 'cat' }]);
    expect(r.rule('s2', { type: 'pick', group: 1 })).toMatchObject({ ok: false }); // only the drawer marks
    r.rule('s1', { type: 'pick', group: 1 });
    expect(t(r)).toMatchObject({ step: 'ready', drawer: 's2', guesses: [], last: { drawer: 's1', word, winner: 's3' }, scores: { s1: 1, s3: 1 } });
  });

  it('a skip swaps the word; the clock ends the turn unguessed; after everyone draws the most points wins', () => {
    const r = room(drawDef(1, 60), 3, 1);
    r.rule('s1', { type: 'done' });
    expect(deadline(r.rs, 30)).toEqual({ key: 'draw:1:draw', seconds: 60 });
    const first = t(r).word;
    r.rule('s1', { type: 'answer', yes: false });
    expect(t(r).word).not.toBe(first);
    timeout(r);
    expect(t(r)).toMatchObject({ step: 'ready', drawer: 's2', last: { drawer: 's1', winner: null } });
    expect(deadline(r.rs, 30)).toEqual(NO_CLOCK);
    r.rule('s2', { type: 'done' });
    guess(r, 's3', 'x');
    r.rule('s2', { type: 'pick', group: 0 });
    r.rule('s3', { type: 'done' });
    timeout(r);
    expect(t(r).step).toBe('over');
    expect(r.rs.winners).toEqual(['s2', 's3']);
  });

  it('the drawer leaving ends their turn; under 2 players ends the game', () => {
    const r = room(drawDef(), 3, 1);
    r.rule('s1', { type: 'done' });
    timeout(r);
    r.rule('s2', { type: 'done' });
    r.act('s1', { type: 'remove', seat: 's2' });
    expect(t(r)).toMatchObject({ step: 'ready', drawer: 's3' });
    r.act('s1', { type: 'remove', seat: 's3' });
    expect(t(r).step).toBe('over');
  });
});
