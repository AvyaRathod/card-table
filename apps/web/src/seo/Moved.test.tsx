import { expect, it } from 'vitest';
import { movedTo } from './Moved';

it('the old address and www lead to the same page on the real one; rooms and the real address stay put', () => {
  const to = (url: string) => movedTo(new URL(url) as unknown as Location, ['www.new.test', 'old.test'], 'https://new.test');
  expect(to('https://old.test/t#key')).toBe('https://new.test/t#key');
  expect(to('https://www.new.test/?t=goose')).toBe('https://new.test/?t=goose');
  expect(to('https://old.test/room?code=ABC')).toBeNull();
  expect(to('https://new.test/about')).toBeNull();
  expect(to('http://localhost:3000/')).toBeNull();
  expect(movedTo(new URL('https://old.test/') as unknown as Location, ['old.test'], 'https://old.test')).toBeNull(); // never to itself
});
