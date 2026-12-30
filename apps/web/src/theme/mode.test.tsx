import { act, cleanup, render } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setPref } from '../profile';
import { MODE_BOOT } from './mode';
import { ThemeMode } from './ThemeMode';

let dark = true;
beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: dark, addEventListener() {}, removeEventListener() {} })));
afterEach(() => (cleanup(), localStorage.clear(), vi.unstubAllGlobals()));
const mode = () => document.documentElement.getAttribute('data-mode');

it('the choice in the profile wins over the phone, on every screen and at once', () => {
  render(<ThemeMode />);
  expect(mode()).toBe('dark'); // nothing chosen: the phone's
  act(() => setPref('theme', 'light'));
  expect(mode()).toBe('light');
  act(() => setPref('theme', 'dark'));
  expect(mode()).toBe('dark');
});

it('is on the page before anything is painted', () => {
  localStorage.setItem('cardtable.prefs', JSON.stringify({ theme: 'light' }));
  document.documentElement.removeAttribute('data-mode');
  new Function(MODE_BOOT)();
  expect(mode()).toBe('light');
  localStorage.clear();
  new Function(MODE_BOOT)();
  expect(mode()).toBe('dark');
});

it('no stylesheet asks the phone instead of the choice', () => {
  const dir = 'src/app/(app)/';
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.css'))) expect(readFileSync(dir + f, 'utf8').includes('prefers-color-scheme'), f).toBe(false);
});
