import { engine, seededRng } from '@cardtable/engine';
import type { RulesIntent, Seat, Snapshot } from '@cardtable/schema';
import { tenRush } from '@cardtable/templates';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InProcessTransport } from '../net/inProcess';
import { TenRush, TenRushStandings } from './TenRush';
import { emptyRoom, roomReducer } from './useRoom';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => (cleanup(), vi.useRealTimers()));

type Ten = NonNullable<NonNullable<Snapshot['rules']>['ten']>;
const seats: Seat[] = ['Ravi', 'Asha'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true }));
/** Ravi's phone, with the table set by hand; `sent` = what it sent to the room. */
function phone(open: string, more: Partial<Ten> = {}) {
  const transport = new InProcessTransport(engine, tenRush, seats, seededRng(4), () => 0);
  let view = emptyRoom;
  transport.onMessage((m) => (view = roomReducer(engine, view, m)));
  transport.send({ type: 'hello', roomCode: 'local', lastSeq: 0 });
  transport.close();
  const spots = open.split(' ').map((c, i) => ({ card: `${c}#0`, by: i < 4 ? 's1' : 's2', under: null }));
  let ten: Ten = { ...view.snapshot!.rules!.ten!, step: 'play', n: 1, spots, ...more };
  const sent: RulesIntent[] = [];
  const ui = () => <TenRush snap={{ ...view.snapshot!, rules: { ...view.snapshot!.rules!, ten } }} viewer="s1" sendRules={(i) => sent.push(i)} />;
  const r = render(ui());
  /** The room's next state arrives: `top` = new cards by pile. */
  const arrive = (by: string, top: Record<number, string>, change: Partial<Ten> = {}) => {
    ten = { ...ten, n: ten.n + 1, spots: ten.spots.map((s, i) => (top[i] ? { card: `${top[i]}#0`, by, under: s.card } : s)), left: { ...ten.left, [by]: ten.left[by]! - Object.keys(top).length }, ...change };
    r.rerender(ui());
  };
  return { sent, arrive, snap: () => ({ ...view.snapshot!, rules: { ...view.snapshot!.rules!, ten } }) };
}
const card = (label: string) => screen.getByRole('button', { name: new RegExp(`${label}$`) });
const tap = (label: string) => fireEvent.click(card(label));
const status = () => document.querySelector('.fb-status')!.textContent;
const backs = () => document.querySelectorAll('.tr-back').length;
const OPEN = '7S 3H KD 2S 4S KS QS JS';

it('two taps play a pair, on any pile: the cards go down at once, then turn over when the room agrees', () => {
  const { sent, arrive } = phone(OPEN);
  expect(status()).toBe('Tap two cards that match or add up to 10');
  expect(document.querySelectorAll('.picked')).toHaveLength(0); // pairs are never pointed out
  tap('K♦');
  expect(card('K♦').getAttribute('aria-pressed')).toBe('true');
  tap('K♠');
  expect(sent).toEqual([{ type: 'cover', cards: ['KD#0', 'KS#0'] }]);
  expect(backs()).toBe(2);
  tap('7♠'); // the next pair doesn't wait for the answer
  tap('3♥');
  expect([sent.length, backs()]).toEqual([2, 4]);
  arrive('s1', { 2: '9C', 5: '6C' });
  expect([backs(), status()]).toEqual([2, 'Tap two cards that match or add up to 10']);
});

it('a wrong second tap says so briefly and becomes the pick; the same card twice lets go of it', () => {
  const { sent } = phone(OPEN);
  tap('7♠');
  tap('K♦');
  expect(status()).toBe('7♠ and K♦ are not a pair');
  expect(card('K♦').getAttribute('aria-pressed')).toBe('true');
  act(() => void vi.advanceTimersByTime(1500));
  expect(status()).toBe('Tap two cards that match or add up to 10');
  tap('K♦');
  expect(document.querySelectorAll('.picked')).toHaveLength(0);
  expect(sent).toEqual([]);
});

it('the other player was faster: "Beaten to it", for a play on its way and for a card just picked', () => {
  const { arrive } = phone(OPEN);
  tap('7♠');
  tap('3♥');
  arrive('s2', { 1: '8C', 7: '9H' });
  expect([backs(), status()]).toEqual([0, 'Beaten to it']);
  act(() => void vi.advanceTimersByTime(1500));
  tap('2♠');
  arrive('s2', { 3: '5C', 6: '5D' });
  expect([document.querySelectorAll('.picked').length, status()]).toEqual([0, 'Beaten to it']);
});

it('no pairs left: 3, 2, 1, then any pile takes your next card, once', () => {
  const { sent, arrive } = phone('AS 2S 3S 4S 5S JS QS KS', { step: 'count' });
  expect([status(), document.querySelector('.tr-count')!.textContent]).toEqual(['No pairs left', '3']);
  act(() => void vi.advanceTimersByTime(2100));
  expect(document.querySelector('.tr-count')!.textContent).toBe('1');
  tap('A♠');
  expect(sent).toEqual([]);
  arrive('s1', {}, { step: 'drop' });
  expect(status()).toBe('Tap a pile for your next card');
  tap('Q♠');
  tap('A♠');
  expect(sent).toEqual([{ type: 'lay', spot: 6 }]);
  expect([backs(), status()]).toEqual([1, 'Waiting for Asha to tap a pile']);
  arrive('s1', {}, { chosen: ['s1'] });
  expect(backs()).toBe(1);
  arrive('s1', { 6: '9C' }, { step: 'count', chosen: [], idle: true });
  expect([backs(), status()]).toEqual([0, 'Nobody played for 20 seconds']);
  arrive('s1', {}, { step: 'drop' }); // the next drop starts fresh
  expect([backs(), status()]).toEqual([0, 'Tap a pile for your next card']);
});

it('the last card shows on the first card of the pair only; the result lists the cards left', () => {
  const { arrive, snap } = phone(OPEN, { left: { s1: 1, s2: 6 } });
  tap('7♠');
  tap('3♥');
  expect(backs()).toBe(1);
  arrive('s1', { 0: '9C' }, { step: 'over' });
  expect(status()).toBe('Game over');
  cleanup();
  render(<TenRushStandings snap={snap()} viewer="s2" />);
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Ravi 0 left', 'You 6 left']);
});
