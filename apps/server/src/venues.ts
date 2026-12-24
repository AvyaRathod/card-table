import type { Sql } from 'postgres';
import type { Fail } from './content';

/** A cafe or bar that asked for a game night on /venues. */
export type Enquiry = { id: number; venue: string; name: string; area: string; contact: string; note: string; createdAt: Date };

// shortcut: one limit for everyone, so a flood also turns real venues away for up to an hour; move to a per-visitor limit if that happens.
const MAX_PER_HOUR = 30;
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

export async function addEnquiry(sql: Sql, body: unknown): Promise<{ ok: true } | Fail> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (b.website) return { ok: true }; // the hidden field: a bot, told nothing
  // Postgres refuses NUL in text.
  const text = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).replaceAll('\0', '').trim() : '');
  const [venue, name, area, contact, note] = [text('venue'), text('name'), text('area'), text('contact'), text('note')];
  if (![venue, name, area, contact].every((v) => v && v.length <= 120)) return fail(400, 'Fill in the venue, area, your name and how to reach you.');
  if (!/\S+@\S+\.\S+/.test(contact) && contact.replace(/\D/g, '').length < 7) return fail(400, 'That phone number or email looks incomplete.');
  if (note.length > 1000) return fail(400, 'That note is too long.');
  const rows = await sql`
    INSERT INTO venue_enquiries (venue, name, area, contact, note)
    SELECT ${venue}, ${name}, ${area}, ${contact}, ${note}
    WHERE (SELECT count(*) FROM venue_enquiries WHERE created_at > now() - interval '1 hour') < ${MAX_PER_HOUR}
    RETURNING id`;
  return rows.length ? { ok: true } : fail(429, 'We are getting a lot of messages. Please try again in an hour.');
}

/** Newest first. */
export const enquiries = (sql: Sql): Promise<Enquiry[]> =>
  sql<Enquiry[]>`SELECT id::int AS id, venue, name, area, contact, note, created_at AS "createdAt" FROM venue_enquiries ORDER BY created_at DESC, id DESC LIMIT 500`;
