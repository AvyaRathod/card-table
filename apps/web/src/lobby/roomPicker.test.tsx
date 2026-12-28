import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoomPicker } from './RoomPicker';
import type { Pick } from './random';

afterEach(cleanup);

describe('in-room game picker', () => {
  it('lists online games, dims the ones that do not fit, and hands the chosen game to onPick', async () => {
    const onPick = vi.fn(async (_pick: Pick) => {});
    const onClose = vi.fn();
    render(<RoomPicker playing={2} onPick={onPick} onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Pick the next game' })).toBeTruthy();
    const buttons = screen.getAllByRole('button').filter((b) => b.classList.contains('room-picker-game'));
    expect(buttons.length).toBeGreaterThan(1);
    // Something fits two people, and something needs more people and is disabled.
    expect(buttons.some((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
    expect(buttons.some((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    const ok = buttons.find((b) => !(b as HTMLButtonElement).disabled)!;
    fireEvent.click(ok);
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick.mock.calls[0]![0]).toMatchObject({ game: expect.any(String) });
  });

  it.each([2, 4, 7])('for %i people, every playable game comes before the dimmed ones', (playing) => {
    render(<RoomPicker playing={playing} current="bluff" onPick={async () => {}} onClose={() => {}} />);
    const off = screen.getAllByRole('button').filter((b) => b.classList.contains('room-picker-game')).map((b) => (b as HTMLButtonElement).disabled);
    expect(off).toContain(true);
    expect(off).toEqual([...off].sort((a, b) => Number(a) - Number(b)));
  });

  it('for two people, two-player games lead the list', () => {
    render(<RoomPicker playing={2} onPick={async () => {}} onClose={() => {}} />);
    const first = screen.getAllByRole('button').find((b) => b.classList.contains('room-picker-game'))!;
    expect(first.querySelector('small')!.textContent).toMatch(/^2 players$/);
  });

  it('shows the error when the pick is refused, and stays open', async () => {
    const onPick = vi.fn(async (_pick: Pick) => {
      throw new Error('finish the current game first');
    });
    render(<RoomPicker playing={2} onPick={onPick} onClose={() => {}} />);
    const ok = screen.getAllByRole('button').find((b) => b.classList.contains('room-picker-game') && !(b as HTMLButtonElement).disabled)!;
    fireEvent.click(ok);
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'finish the current game first');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
