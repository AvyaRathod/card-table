import { engine, seededRng } from '@cardtable/engine';
import { type CardId, type RulesIntent, type Snapshot, formatCardId } from '@cardtable/schema';
import { speed } from '@cardtable/templates';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { pickCpuIntent } from '../testBots/cpu';
import { Speed, SpeedStandings, withSent } from './Speed';
import { emptyRoom, roomReducer } from './useRoom';

const c = (code: string): CardId => formatCardId(code.slice(0, -1) as '2', code.slice(-1) as 'S', 0);
const cs = (codes: string) => codes.split(' ').map((x) => (x === '_' ? null : c(x)));
type View = NonNullable<NonNullable<Snapshot['rules']>['speed']>;

/** What s1's phone holds: the deal, then hand, piles and counts as given. */
function phone() {
  const seats = ['Ravi', 'Asha'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? ('player' as const) : ('gm' as const), plays: true }));
  const t = new InProcessTransport(engine, speed, seats, seededRng(4), () => 0);
  let view = emptyRoom;
  t.onMessage((m) => (view = roomReducer(engine, view, m)));
  t.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  t.close();
  return view.snapshot!;
}
const at = (hand: string, piles: [string, string | null, string, string | null], more: Partial<View> = {}, phase: Snapshot['phase'] = 'playing'): Snapshot => {
  const base = phone();
  const [a, byA, b, byB] = piles;
  const g: View = { step: 'play', order: ['s1', 's2'], n: 1, piles: [{ card: c(a), by: byA }, { card: c(b), by: byB }], left: { s1: 20, s2: 12 }, stuck: 5, ...more };
  return { ...base, phase, rules: { ...base.rules!, speed: g, slots: { s1: cs(hand) } } };
};
/** The screen with a slow line: plays collect in `out` and nothing answers until the next `show`. */
function table(first: Snapshot) {
  const out: RulesIntent[] = [];
  const ui = (s: Snapshot) => <Speed snap={s} viewer="s1" sendRules={(i) => out.push(i)} />;
  const r = render(ui(first));
  return { out, show: (s: Snapshot) => r.rerender(ui(s)) };
}
const status = () => document.querySelector('.fb-status')!.textContent;
const slot = (i: number) => document.querySelectorAll('.sp-hand .sp-place')[i]!;
const card = (name: RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const sent = (code: string, pile: number, on: string) => ({ type: 'speed', card: c(code), pile, on: c(on) });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => (cleanup(), vi.useRealTimers()));

describe('Speed screen', () => {
  it('one tap plays a card that fits one pile, at once; its slot waits and the others stay put', () => {
    const { out, show } = table(at('6S 9H KD 2C QS', ['5C', null, '9D', null]));
    expect(status()).toBe('Play a card one higher or lower');
    // Every card can be tapped and none is marked: a wrong one only says so.
    expect(document.querySelectorAll('.sp-hand button:not(:disabled)')).toHaveLength(5);
    fireEvent.click(card(/^Your card 2/));
    expect([out.length, status()]).toEqual([0, '9♥ doesn’t fit either pile']);
    const others = [1, 2, 3, 4].map((i) => slot(i).innerHTML);
    fireEvent.click(card(/^Your card 1/));
    expect(out).toEqual([sent('6S', 0, '5C')]);
    expect(card(/^Left pile/).getAttribute('aria-label')).toContain('6');
    expect(slot(0).querySelector('button')).toBeNull();
    expect(slot(0).querySelector('.back')).toBeTruthy(); // the next card, face down until the room deals it
    expect(screen.getByText('19 cards left')).toBeTruthy();
    show(at('10D 9H KD 2C QS', ['6S', 's1', '9D', null], { n: 2, left: { s1: 19, s2: 12 } }));
    expect(slot(0).querySelector('button')).toBeTruthy();
    expect([1, 2, 3, 4].map((i) => slot(i).innerHTML)).toEqual(others);
    expect(screen.getByText('19 cards left')).toBeTruthy();
  });

  it('beaten to the pile: the card comes back to its slot and the status says who was first', () => {
    const { out, show } = table(at('6S 9H KD 2C QS', ['5C', null, '9D', null]));
    fireEvent.click(card(/^Your card 1/));
    show(at('6S 9H KD 2C QS', ['4H', 's2', '9D', null], { n: 2, left: { s1: 20, s2: 11 } }));
    expect(card(/^Your card 1/).getAttribute('aria-label')).toContain('6');
    expect(status()).toMatch(/^Asha got there first\. You keep 6/);
    expect(screen.getByText('20 cards left')).toBeTruthy();
    expect(out).toHaveLength(1);
    act(() => void vi.advanceTimersByTime(2000));
    expect(status()).toBe('No plays for you, wait');
  });

  it('a double tap plays one card, though the card that takes its place fits too', () => {
    const { out, show } = table(at('6S 9H KD 2C QS', ['5C', null, 'JD', null]));
    fireEvent.click(card(/^Your card 1/));
    show(at('7H 9H KD 2C QS', ['6S', 's1', 'JD', null], { n: 2 }));
    fireEvent.click(card(/^Your card 1/));
    expect(out).toHaveLength(1);
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.click(card(/^Your card 1/));
    expect(out).toEqual([sent('6S', 0, '5C'), sent('7H', 0, '6S')]);
  });

  it('a card that fits both piles asks which one; only then can the piles be tapped', () => {
    const { out } = table(at('6S 9H KD 2C QS', ['5C', null, '7D', null]));
    expect(card(/^Right pile/).disabled).toBe(true);
    fireEvent.click(card(/^Your card 1/));
    expect(out).toEqual([]);
    expect(status()).toMatch(/fits both piles\. Tap the pile you want$/);
    fireEvent.click(card(/^Right pile/));
    expect(out).toEqual([sent('6S', 1, '7D')]);
  });

  it('a pile that changes under the finger is not played on', () => {
    const { out, show } = table(at('6S 9H KD 2C QS', ['5C', null, 'JD', null]));
    fireEvent.pointerDown(card(/^Your card 1/));
    show(at('6S 9H KD 2C QS', ['7H', 's2', 'JD', null], { n: 2 }));
    fireEvent.click(card(/^Your card 1/)); // fits the 7 as well, but the player meant the 5
    expect(out).toEqual([]);
    expect(status()).toMatch(/^Asha got there first/);
  });

  it('counts down for both when nobody can play, and warns when new cards come because nobody plays', () => {
    const { show } = table(at('6S 9H KD 2C QS', ['4C', 's2', '4D', null], { step: 'flip', n: 7 }));
    expect(status()).toBe('Nobody can play. New cards in 3');
    act(() => void vi.advanceTimersByTime(1300));
    expect(status()).toBe('Nobody can play. New cards in 2');
    show(at('6S 9H KD 2C QS', ['4C', 's2', '4D', null], { step: 'flip', n: 8, stuck: 0 }));
    expect(status()).toBe('Nobody can play. Reshuffled cards in 3');
    show(at('6S 9H KD 2C QS', ['5C', null, '4D', null], { n: 9 }));
    expect(status()).toBe('Play a card one higher or lower');
    act(() => void vi.advanceTimersByTime(12_100));
    expect(status()).toBe('Play a card one higher or lower. New cards in 8');
  });

  it('paused and finished tables take no taps', () => {
    const { show } = table(at('6S 9H KD 2C QS', ['5C', null, '9D', null], {}, 'paused'));
    expect(status()).toBe('Paused');
    expect(document.querySelectorAll('.sp-hand button:not(:disabled)')).toHaveLength(0);
    show(at('6S _ _ _ _', ['5C', null, '9D', null], { step: 'over', left: { s1: 1, s2: 0 } }, 'ended'));
    expect(status()).toBe('Game over');
    expect(document.querySelectorAll('.sp-hand button:not(:disabled)')).toHaveLength(0);
    cleanup();
    render(<SpeedStandings snap={at('6S _ _ _ _', ['5C', null, '9D', null], { step: 'over', left: { s1: 1, s2: 0 } }, 'ended')} viewer="s1" />);
    expect([...document.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['Asha 0 left', 'You 1 left']);
  });

  it('withSent: a run of quick plays stacks up, and losing the first loses the rest', () => {
    const g = at('6S 7H KD 2C QS', ['5C', null, '9D', null]).rules!.speed!;
    const run = [{ card: c('6S'), pile: 0, on: c('5C') }, { card: c('7H'), pile: 0, on: c('6S') }];
    const hand = cs('6S 7H KD 2C QS');
    expect(withSent(g, hand, run, 's1')).toMatchObject({ piles: [{ card: c('7H'), by: 's1' }, {}], hand: cs('_ _ KD 2C QS'), lost: [] });
    // The first is in; the second still on its way.
    expect(withSent({ ...g, piles: [{ card: c('6S'), by: 's1' }, g.piles[1]!] }, cs('AD 7H KD 2C QS'), run, 's1')).toMatchObject({ waiting: [{ card: c('7H') }], lost: [] });
    expect(withSent({ ...g, piles: [{ card: c('4H'), by: 's2' }, g.piles[1]!] }, hand, run, 's1')).toMatchObject({ hand, waiting: [], lost: run });
  });
});

it('a refused play is no error on the phone, but a refused host action still is', () => {
  const room = { ...emptyRoom, seat: 's1', snapshot: at('6S 9H KD 2C QS', ['5C', null, '9D', null]) };
  expect(roomReducer(engine, room, { type: 'reject', reqId: 'r1', reason: 'beaten to it' }).error).toBeNull();
  const host = { ...room, pending: [{ reqId: 'r2', intent: { type: 'pause' as const } }] };
  expect(roomReducer(engine, host, { type: 'reject', reqId: 'r2', reason: 'GM only' })).toMatchObject({ error: 'GM only', pending: [] });
});

it('a test bot plays at a person’s pace: one card at a time, seconds apart', () => {
  const seats = ['You', 'Bot'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? ('player' as const) : ('gm' as const), plays: true }));
  const t = new InProcessTransport(engine, speed, seats, seededRng(4));
  const plays: number[] = [];
  t.onMessage((m) => m.type === 'event' && m.reqId?.startsWith('cpu-') && plays.push(Date.now()));
  t.enableBots(pickCpuIntent);
  vi.advanceTimersByTime(60_000);
  t.close();
  expect(plays.length).toBeGreaterThan(3);
  expect(Math.min(...plays.slice(1).map((x, i) => x - plays[i]!))).toBeGreaterThanOrEqual(2500);
});
