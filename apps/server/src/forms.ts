import type { Sql } from 'postgres';
import type { Fail } from './content';

/** The marketing site's two public forms: a venue asking for a game night (/venues), a player asking for a game (/about). */
export type Enquiry = { id: number; venue: string; name: string; area: string; contact: string; note: string; createdAt: Date };
export type GameRequest = { id: number; game: string; players: string; how: string; email: string; createdAt: Date };

// shortcut: one limit per form for everyone, so a flood also turns real people away for up to an hour; move to a per-visitor limit if that happens.
const MAX_ENQUIRIES = 30;
const MAX_REQUESTS = 100;
const EMAIL = /^\S+@\S+\.\S+$/;
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
const BUSY = fail(429, 'We are getting a lot of messages. Please try again in an hour.');

/** The text fields of a form, trimmed. Null: the hidden field is filled in, so a bot sent it. */
function reader(body: unknown): ((k: string) => string) | null {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (b.website) return null;
  // Postgres refuses NUL in text.
  return (k) => (typeof b[k] === 'string' ? (b[k] as string).replaceAll('\0', '').trim() : '');
}

export async function addEnquiry(sql: Sql, body: unknown): Promise<{ ok: true } | Fail> {
  const text = reader(body);
  if (!text) return { ok: true };
  const [venue, name, area, contact, note] = [text('venue'), text('name'), text('area'), text('contact'), text('note')];
  if (![venue, name, area, contact].every((v) => v && v.length <= 120)) return fail(400, 'Fill in the venue, area, your name and how to reach you.');
  if (!EMAIL.test(contact) && contact.replace(/\D/g, '').length < 7) return fail(400, 'That phone number or email looks incomplete.');
  if (note.length > 1000) return fail(400, 'That note is too long.');
  const rows = await sql`
    INSERT INTO venue_enquiries (venue, name, area, contact, note)
    SELECT ${venue}, ${name}, ${area}, ${contact}, ${note}
    WHERE (SELECT count(*) FROM venue_enquiries WHERE created_at > now() - interval '1 hour') < ${MAX_ENQUIRIES}
    RETURNING id`;
  return rows.length ? { ok: true } : BUSY;
}

export async function addGameRequest(sql: Sql, body: unknown): Promise<{ ok: true } | Fail> {
  const text = reader(body);
  if (!text) return { ok: true };
  const [game, players, how, email] = [text('game'), text('players'), text('how'), text('email')];
  if (!game || game.length > 80) return fail(400, 'Tell us the name of the game.');
  if (!['', '2', '3-4', '5-8', '9+'].includes(players)) return fail(400, 'Pick a group size from the list.');
  if (how.length > 1000) return fail(400, 'That is too long. A few lines or a link is enough.');
  if (email && (!EMAIL.test(email) || email.length > 120)) return fail(400, 'That email looks incomplete.');
  const rows = await sql`
    INSERT INTO game_requests (game, players, how, email)
    SELECT ${game}, ${players}, ${how}, ${email}
    WHERE (SELECT count(*) FROM game_requests WHERE created_at > now() - interval '1 hour') < ${MAX_REQUESTS}
    RETURNING id`;
  return rows.length ? { ok: true } : BUSY;
}

/** What both forms brought in, newest first. */
export async function inbox(sql: Sql): Promise<{ venues: Enquiry[]; games: GameRequest[] }> {
  const [venues, games] = await Promise.all([
    sql<Enquiry[]>`SELECT id::int AS id, venue, name, area, contact, note, created_at AS "createdAt" FROM venue_enquiries ORDER BY created_at DESC, id DESC LIMIT 500`,
    sql<GameRequest[]>`SELECT id::int AS id, game, players, how, email, created_at AS "createdAt" FROM game_requests ORDER BY created_at DESC, id DESC LIMIT 1000`,
  ]);
  return { venues: [...venues], games: [...games] };
}
