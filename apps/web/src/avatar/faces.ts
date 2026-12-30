import { hashOf } from '../table/model';

/** How many pictures there are: public/avatars/1.svg to 24.svg. */
export const FACES = 24;

/** A name's own picture, 1 to FACES: the same on every phone. */
export const faceOf = (name: string): number => (hashOf(name.trim().toLowerCase()) % FACES) + 1;

/** Everyone's picture at one table, by seat. Two names with the same picture: the one who sat down later gets the next free one. */
export function facesOf(people: readonly { id: string; name: string }[]): Record<string, number> {
  const order = [...people].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const taken = new Set<number>();
  const out: Record<string, number> = {};
  for (const p of order) {
    if (out[p.id]) continue;
    let n = faceOf(p.name);
    for (let i = 0; i < FACES && taken.has(n); i++) n = (n % FACES) + 1;
    taken.add(n);
    out[p.id] = n;
  }
  return out;
}
