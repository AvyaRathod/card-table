import 'fake-indexeddb/auto';
import type { Snapshot } from '@cardtable/schema';
import { gameById } from '@cardtable/templates';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PlaySetup } from '../lobby/PlaySetup';
import { Imposter } from './Imposter';

afterEach(cleanup);
const button = (name: string | RegExp) => screen.queryByRole('button', { name });

const talk = (mine: object) =>
  ({
    def: gameById('imposter').def,
    seats: ['Asha', 'Ben', 'Chirag', 'Dev'].map((name, i) => ({ id: `s${i + 1}`, name, role: i ? 'player' : 'gm', plays: true })),
    rules: {
      imposter: { step: 'talk', round: 1, rounds: 5, cycle: 1, seconds: 180, hints: true, counts: { imposters: 1, white: 0 }, alive: ['s1', 's2', 's3', 's4'], seen: [], first: 's2', out: [], last: null, scores: {}, result: null },
      imposterMine: { s1: mine },
    },
  }) as unknown as Snapshot;

it('a vote is picked first and sent only when confirmed', () => {
  const send = vi.fn();
  render(<Imposter snap={talk({ role: 'civilian', word: 'Car', hint: null })} viewer="s1" sendRules={send} />);
  fireEvent.click(button('Vote')!);
  expect(button('Pick a player')).toHaveProperty('disabled', true);
  fireEvent.click(button('Vote out Ben')!);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole('button', { name: 'Vote out Ben' }).at(-1)!);
  expect(send).toHaveBeenCalledWith({ type: 'target', seat: 's2' });
});

it('during the discussion your hint is only ever under the card', () => {
  render(<Imposter snap={talk({ role: 'imposter', word: null, hint: 'Transport' })} viewer="s1" />);
  expect(screen.queryByText(/Transport/)).toBeNull();
  fireEvent.click(button('Check my card')!);
  expect(screen.queryByText(/Transport/)).toBeNull();
  const card = button(/^You/)!;
  fireEvent.keyDown(card, { key: 'Enter' });
  expect([!!screen.queryByText('“Transport”'), document.querySelector('.st-role')?.textContent]).toEqual([true, 'Imposter']);
  fireEvent.keyUp(card, { key: 'Enter' });
  expect(screen.queryByText(/Transport/)).toBeNull();
  fireEvent.click(button('Back to the discussion')!);
  expect(button('Vote')).toBeTruthy();
});

it('setup: the settings come first, then the words, then the game', () => {
  const onStart = vi.fn();
  render(<PlaySetup game="imposter" onStart={onStart} />);
  fireEvent.click(screen.getByRole('radio', { name: /^Mr. White/ }));
  fireEvent.click(button('Next: pick your words')!);
  expect(onStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('radio', { name: /^Food/ }));
  fireEvent.click(button('Start game')!);
  expect(onStart.mock.calls[0]![0]).toMatchObject({ deck: { pack: 'imposter-food' }, turn: { white: 1, imposters: 0, hints: true } });
});
