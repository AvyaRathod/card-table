import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoomPicker } from './RoomPicker';
import type { Pick } from './random';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => (cleanup(), localStorage.clear()));

const show = (playing: number, onPick = vi.fn(async (_pick: Pick) => {})) => {
  render(<RoomPicker code="ABC234" playing={playing} onPick={onPick} onClose={() => {}} />);
  return onPick;
};
/** A game's tile in the list (Popular and All games both have one). */
const tile = (name: RegExp) => screen.getAllByRole('button', { name })[0]!;

describe('in-room game picker', () => {
  it('is the home list without the join box, under a banner naming the room', () => {
    show(4);
    const picker = screen.getByRole('dialog', { name: 'Pick the next game' });
    expect(picker.textContent).toContain('You’re still in room ABC234');
    expect(within(picker).getByLabelText('Search games')).toBeTruthy();
    expect(within(picker).getByRole('button', { name: 'For 4 players ▾' })).toBeTruthy();
    expect(within(picker).queryByLabelText('Join a game')).toBeNull();
    expect(within(picker).queryByText('Game night')).toBeNull();
  });

  it('a game with a setup shows it first; the pick carries the turn timer', async () => {
    const onPick = show(4);
    fireEvent.click(tile(/^Judgement/));
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Turn timer/), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Play this next' }));
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick.mock.calls[0]![0]).toMatchObject({ game: 'judgement', turnSeconds: 30 });
  });

  it('a game that cannot start says why', () => {
    show(1);
    fireEvent.click(tile(/^Judgement/));
    expect(screen.getByRole('alert').textContent).toMatch(/Judgement is for .* You have 1\./);
    expect((screen.getByRole('button', { name: 'Play this next' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the error when the pick is refused, and stays open', async () => {
    show(4, vi.fn(async (_pick: Pick) => {
      throw new Error('finish the current game first');
    }));
    fireEvent.click(tile(/^Judgement/));
    fireEvent.click(screen.getByRole('button', { name: 'Play this next' }));
    expect(await screen.findByText('finish the current game first')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Pick the next game' })).toBeTruthy();
  });
});
