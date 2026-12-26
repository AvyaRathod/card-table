import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { setName } from '../profile';
import { PlaySetup } from './PlaySetup';

afterEach(cleanup);

it('test mode: players added later never repeat a name', () => {
  setName('Meera'); // also one of the bots' names
  const onStart = vi.fn();
  render(<PlaySetup game="scat" onStart={onStart} />);
  for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole('button', { name: 'More players' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
  const names = onStart.mock.calls[0]![1] as string[];
  expect(names).toHaveLength(9);
  expect(new Set(names).size).toBe(9);
});
