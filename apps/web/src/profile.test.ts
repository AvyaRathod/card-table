import { beforeEach, expect, it } from 'vitest';
import { getPrefs, getProfile, setName, setPref } from './profile';

beforeEach(() => localStorage.clear());

it('creates a stable guest id, remembers the name and prefs', () => {
  const a = getProfile();
  expect(a.id).toMatch(/[0-9a-f-]{36}/);
  expect(a.name).toBe('');
  setName('  Asha  ');
  expect(getProfile()).toEqual({ id: a.id, name: 'Asha' });
  setPref('upright', true);
  setPref('lastGame', 'bluff');
  expect(getPrefs()).toEqual({ upright: true, lastGame: 'bluff' });
});
