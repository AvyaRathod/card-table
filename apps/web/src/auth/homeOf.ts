import type { Me } from '../lobby/api';

/** Where a sign-in leads: `next` when the account may open it, else its own page. Cafe admins before staff before players. */
export function homeOf(user: Me, next: string | null): string {
  if (user.role === 'admin') return next ?? '/admin';
  if (next && next !== '/admin') return next;
  const roles = user.cafes?.map((c) => c.role) ?? [];
  return roles.includes('admin') ? '/partner' : roles.includes('staff') ? '/staff' : '/profile';
}
