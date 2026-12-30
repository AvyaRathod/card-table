import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PlayerChip, PlayerStrip } from '../table/party';
import { Avatar, TableFaces } from './Avatar';
import { FACES, faceOf, facesOf } from './faces';

afterEach(cleanup);
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, name: `Player ${i + 1}` }));

it('every picture ships with the app', () => {
  for (let i = 1; i <= FACES; i++) expect(existsSync(join(import.meta.dirname, `../../public/avatars/${i}.svg`)), `${i}`).toBe(true);
});

it('a full table has no two the same, and a new arrival changes nobody', () => {
  const all = facesOf(people(20));
  expect(new Set(Object.values(all)).size).toBe(20);
  expect(all).toMatchObject(facesOf(people(12)));
  expect(facesOf(people(30))['s30']).toBeGreaterThan(0); // more people than pictures: they repeat
});

it('shows the seat’s picture at a table, the name’s own elsewhere', () => {
  const two = [{ id: 's1', name: 'Asha' }, { id: 's2', name: 'Asha' }];
  const { container } = render(<TableFaces people={two}><Avatar name="You" seat="s1" /><Avatar name="Asha" seat="s2" /></TableFaces>);
  const [a, b] = [...container.querySelectorAll('img')].map((i) => i.getAttribute('src'));
  expect(a).toBe(`/avatars/${faceOf('Asha')}.svg`);
  expect(b).not.toBe(a);
});

it('the strip of players moves to whoever’s turn it is, and only when that changes', () => {
  const seats = Array.from({ length: 9 }, (_, i) => `s${i + 1}`);
  const strip = (turn: string) => (
    <PlayerStrip label="Players">
      {seats.map((s) => <PlayerChip key={s} seat={s} name={s} lead={s === turn} />)}
    </PlayerStrip>
  );
  const to: unknown[] = [];
  HTMLElement.prototype.scrollTo = ((o: unknown) => void to.push(o)) as never;
  const { rerender, getByLabelText } = render(strip('s1'));
  rerender(strip('s1'));
  expect(to).toHaveLength(1);
  rerender(strip('s7'));
  expect(to).toHaveLength(2);
  expect(getByLabelText('Players').querySelector('.judge')?.textContent).toBe('s7');
});
