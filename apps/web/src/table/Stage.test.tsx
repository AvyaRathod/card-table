import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { SecretCover } from './Stage';

afterEach(cleanup);
const show = () => render(<SecretCover name="Asha" ask="Swipe up" again="Got it?" action={<button type="button">Next player</button>}><b>Sky</b></SecretCover>);
const card = () => screen.getByRole('button', { name: /^Asha/ });
const next = () => screen.queryByRole('button', { name: 'Next player' });
/** jsdom has no PointerEvent: a mouse event under a pointer event's name carries the same place. */
const point = (type: string, clientY: number) => fireEvent(card(), new MouseEvent(type, { bubbles: true, clientY }));

it('the card goes up with the finger, covers the word when let go, and only then is there a next step', () => {
  show();
  expect([screen.queryByText('Sky'), next()]).toEqual([null, null]);
  point('pointerdown', 600);
  point('pointermove', 560);
  expect(card().style.transform).toBe('translateY(-40px)');
  point('pointerup', 560);
  expect([screen.queryByText('Sky'), next()]).toEqual([null, null]); // a peek isn't a look
  point('pointerdown', 600);
  point('pointermove', 200);
  expect(screen.getByText('Sky')).toBeTruthy();
  point('pointerup', 200);
  expect([screen.queryByText('Sky'), card().style.transform]).toEqual([null, 'translateY(0px)']);
  expect(next()).toBeTruthy();
});

it('a tap shows nothing; holding Enter does, until it is released', () => {
  show();
  point('pointerdown', 600);
  point('pointerup', 600);
  fireEvent.click(card(), { detail: 1 });
  expect([screen.queryByText('Sky'), next()]).toEqual([null, null]);
  fireEvent.keyDown(card(), { key: 'Enter' });
  expect(screen.getByText('Sky')).toBeTruthy();
  fireEvent.keyUp(card(), { key: 'Enter' });
  expect(screen.queryByText('Sky')).toBeNull();
  expect(next()).toBeTruthy();
});
