import { expect, it } from 'vitest';
import { isPrivate } from './swPrivate';

it('answers for one person or table are never kept offline; pages and public answers are', () => {
  for (const p of ['/me', '/me/profile', '/admin/api/stats', '/partner/api/1/tables', '/tables/api/look', '/q/abcd2345']) expect(isPrivate(p)).toBe(true);
  for (const p of ['/', '/menu', '/admin', '/partner', '/games', '/content', '/cafes/api/images/1']) expect(isPrivate(p)).toBe(false);
});
