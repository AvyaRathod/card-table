import { CafeLinkEdit, type CafeLink, LINKS_MAX, LinkCode } from '@cardtable/schema';
import { waitUntil } from 'cloudflare:workers';
import type { Sql } from 'postgres';
import { UUID, fail, locked, orClash, problem } from './cafe-help';
import type { Fail } from './content';
import { reportError } from './errors';
import { type Env, newCode } from './index';

// A cafe's tagged links, and the count of scans of its links and tables. Routes are listed in packages/schema/src/qr.ts.

/** Dates turn into text on its way out. */
type Row = Omit<CafeLink, 'createdAt'> & { createdAt: Date };
const LINK = (sql: Sql) => sql`id, label, code, created_at AS "createdAt"`;

export const links = (sql: Sql, cafeId: string) =>
  sql<Row[]>`SELECT ${LINK(sql)} FROM cafe_links WHERE cafe_id = ${cafeId}::uuid AND archived_at IS NULL ORDER BY created_at, id`;

const taken = fail(409, 'two links can’t have the same name');
const noLink = fail(404, 'no such link');

export async function addLink(sql: Sql, cafeId: string, body: unknown): Promise<Row | Fail> {
  const b = CafeLinkEdit.safeParse(body);
  if (!b.success) return problem(b.error);
  const added = await orClash(
    locked<Row | Fail>(sql, cafeId, async (tx) => {
      const live = await tx`SELECT 1 FROM cafe_links WHERE cafe_id = ${cafeId}::uuid AND archived_at IS NULL`;
      if (live.length >= LINKS_MAX) return fail(409, `a cafe can have ${LINKS_MAX} links; remove one first`);
      const [row] = await tx<Row[]>`INSERT INTO cafe_links (cafe_id, label, code) VALUES (${cafeId}::uuid, ${b.data.label}, ${newCode(8).toLowerCase()}) RETURNING ${LINK(sql)}`;
      return row!;
    }),
  );
  return added ?? taken;
}

export async function editLink(sql: Sql, cafeId: string, id: string, body: unknown): Promise<Row | Fail> {
  const b = CafeLinkEdit.safeParse(body);
  if (!b.success) return problem(b.error);
  if (!UUID.test(id)) return noLink;
  const rows = await orClash(sql<Row[]>`
    UPDATE cafe_links SET label = ${b.data.label} WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid AND archived_at IS NULL RETURNING ${LINK(sql)}`);
  return rows ? (rows[0] ?? noLink) : taken;
}

/** Off the list, but what is printed still opens the cafe's page. */
export async function removeLink(sql: Sql, cafeId: string, id: string): Promise<{ ok: true } | Fail> {
  const r = UUID.test(id) ? await sql`UPDATE cafe_links SET archived_at = now() WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid AND archived_at IS NULL` : { count: 0 };
  return r.count ? { ok: true } : noLink;
}

/** GET /q/:code: where a tagged link leads, also a removed one. The page then counts it, so a link previewer that only follows it doesn't. */
export async function linkTarget(db: () => Sql, code: string, base: (slug: string) => string): Promise<string> {
  const [cafe] = LinkCode.safeParse(code).success ? await db()<{ slug: string }[]>`SELECT c.slug FROM cafe_links l JOIN cafes c ON c.id = l.cafe_id WHERE l.code = ${code}` : [];
  return cafe ? `${base(cafe.slug)}/c?via=${code}#${cafe.slug}` : '/';
}

/** Crawlers and link previewers. Not "Instagram" or "FBAN": those are people in the app's own browser. Cubot is a make of phone; only WhatsApp's previewer starts with its name. */
const BOT = /(?<!cu)bot|crawl|spider|preview|externalhit|externalagent|headless|^whatsapp/i;
const isBot = (req: Request) => BOT.test(req.headers.get('User-Agent') ?? '');

/** After the answer: a count that fails or is slow must not hold up a guest. */
const quietly = (env: Env, work: Promise<unknown>) => waitUntil(work.catch((err: unknown) => reportError(env, err, { where: 'scans' })));

// shortcut: anyone with a printed code can make up scans, so 300 an hour a code is where counting stops (a little over when many come at the same instant); raise it if a real cafe gets there.
const SCANS_PER_HOUR = 300;

/** The id is the phone's: the same one again is the same scan, and isn't counted twice. */
export function countTableScan(req: Request, env: Env, sql: Sql, cafeId: string, tableId: string, scan: string): void {
  if (isBot(req)) return;
  quietly(env, sql`
    INSERT INTO qr_scans (id, cafe_id, table_id) SELECT ${scan}::uuid, ${cafeId}::uuid, ${tableId}::uuid
    WHERE (SELECT COUNT(*) FROM qr_scans WHERE cafe_id = ${cafeId}::uuid AND table_id = ${tableId}::uuid AND at > now() - interval '1 hour') < ${SCANS_PER_HOUR}
    ON CONFLICT DO NOTHING`);
}

export function countLinkScan(req: Request, env: Env, sql: Sql, code: string, scan: string): void {
  if (isBot(req)) return;
  quietly(env, sql`
    INSERT INTO qr_scans (id, cafe_id, link_id) SELECT ${scan}::uuid, l.cafe_id, l.id
    FROM cafe_links l JOIN cafes c ON c.id = l.cafe_id WHERE l.code = ${code} AND l.archived_at IS NULL AND c.status = 'active'
      AND (SELECT COUNT(*) FROM qr_scans s WHERE s.cafe_id = l.cafe_id AND s.link_id = l.id AND s.at > now() - interval '1 hour') < ${SCANS_PER_HOUR}
    ON CONFLICT DO NOTHING`);
}

/** The phone that scanned went on to sit at the table. */
export const scanJoined = (env: Env, sql: Sql, cafeId: string, tableId: string, scan: string): void =>
  quietly(env, sql`UPDATE qr_scans SET joined = true WHERE id = ${scan}::uuid AND cafe_id = ${cafeId}::uuid AND table_id = ${tableId}::uuid`);
