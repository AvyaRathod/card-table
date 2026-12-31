// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Contents } from './Contents';

it('marks the part being read, the last one at the end of the page, and what was clicked until the reader scrolls on', () => {
  const tops: Record<string, number> = { a: 0, b: 1000, c: 1900 }; // a 2000px page in an 800px window: c never gets high enough
  document.body.innerHTML = '<p id="a"></p><p id="b"></p><p id="c"></p>';
  for (const id in tops) document.getElementById(id)!.getBoundingClientRect = () => ({ top: tops[id]! + 300 - window.scrollY }) as DOMRect;
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(2000);
  vi.stubGlobal('innerHeight', 800);
  const to = (y: number) => act(() => void (vi.stubGlobal('scrollY', y), fireEvent.scroll(window)));
  const at = () => document.querySelector('[aria-current]')!.textContent;
  render(<Contents parts={[['a', 'A'], ['b', 'B'], ['c', 'C']]} />);
  expect(at()).toBe('A');
  to(1150);
  expect(at()).toBe('B');
  to(1200);
  expect(at()).toBe('C');
  fireEvent.click(screen.getByRole('link', { name: 'B' }));
  to(1199);
  to(1200);
  expect(at()).toBe('B');
  fireEvent.wheel(window);
  to(1200);
  expect(at()).toBe('C');
});
