import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { useDismiss } from './dismiss';

afterEach(cleanup);

function Sheet({ name, onClose }: { name: string; onClose: () => void }) {
  useDismiss(onClose);
  return <div>{name}</div>;
}
function Two() {
  const [open, setOpen] = useState(['game', 'rules']);
  return open.map((n) => <Sheet key={n} name={n} onClose={() => setOpen((o) => o.filter((x) => x !== n))} />);
}

it('Escape and Back close the top sheet only', async () => {
  const page = render(<Two />);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(page.queryByText('rules')).toBeNull();
  expect(page.queryByText('game')).toBeTruthy();
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  expect(page.queryByText('game')).toBeTruthy(); // its own history entry going does not close the one below
  await act(async () => {
    history.back();
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(page.queryByText('game')).toBeNull();
});
