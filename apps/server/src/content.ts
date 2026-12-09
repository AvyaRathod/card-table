import {
  type Content,
  type ContentGame,
  type ContentPack,
  type ItemKind,
  PACK_ABOUT_MAX,
  PACK_NAME_MAX,
  SHARED_PACK,
  cleanItem,
  isContentGame,
  itemProblem,
} from '@cardtable/templates';

// The question-and-answer games' text in D1 (migrations/0002, 0003): reads for games, writes for /admin.

type PackRow = { id: string; gameId: string; name: string; about: string; builtin: number; enabled: number; position: number; updatedAt: string; updatedBy: string };
type ItemRow = { id: number; packId: string; kind: ItemKind; text: string; enabled: number; position: number; updatedAt: string; updatedBy: string };
export type AdminPack = Omit<PackRow, 'builtin' | 'enabled'> & { builtin: boolean; enabled: boolean; items: number; on: number };
export type AdminItem = Omit<ItemRow, 'enabled'> & { enabled: boolean };
export type Fail = { ok: false; status: number; error: string };
export const isFail = (r: object): r is Fail => 'ok' in r && r.ok === false && 'status' in r;
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

const PACK_COLS = 'id, game_id AS gameId, name, about, builtin, enabled, position, updated_at AS updatedAt, updated_by AS updatedBy';
const ITEM_COLS = 'id, pack_id AS packId, kind, text, enabled, position, updated_at AS updatedAt, updated_by AS updatedBy';
const now = () => new Date().toISOString();

/** The switched-on packs and their switched-on items, in order: what games are built from. `game`: only its packs. */
export async function loadContent(db: D1Database, game?: string): Promise<Content> {
  const where = game ? 'AND p.game_id = ?1' : '';
  const bind = (s: D1PreparedStatement) => (game ? s.bind(game) : s);
  const [packs, items] = await db.batch<PackRow | { packId: string; kind: ItemKind; text: string }>([
    bind(db.prepare(`SELECT ${PACK_COLS} FROM content_packs p WHERE p.enabled = 1 ${where} ORDER BY p.position`)),
    bind(
      db.prepare(
        `SELECT i.pack_id AS packId, i.kind, i.text FROM content_items i JOIN content_packs p ON p.id = i.pack_id WHERE p.enabled = 1 AND i.enabled = 1 ${where} ORDER BY i.pack_id, i.kind, i.position, i.id`,
      ),
    ),
  ]);
  const out: Record<string, ContentPack> = {};
  for (const p of packs!.results as PackRow[])
    if (isContentGame(p.gameId)) out[p.id] = { id: p.id, game: p.gameId, name: p.name, about: p.about, prompts: [], answers: [] };
  for (const i of items!.results as { packId: string; kind: ItemKind; text: string }[]) out[i.packId]?.[i.kind === 'prompt' ? 'prompts' : 'answers'].push(i.text);
  return out;
}

/** Every pack, switched on or off, with item counts: the admin's list. */
export async function adminPacks(db: D1Database): Promise<AdminPack[]> {
  const { results } = await db
    .prepare(
      `SELECT ${PACK_COLS.replace(/(^|, )(\w+)/g, '$1p.$2')}, COUNT(i.id) AS items, COALESCE(SUM(i.enabled), 0) AS "on"
       FROM content_packs p LEFT JOIN content_items i ON i.pack_id = p.id GROUP BY p.id ORDER BY p.game_id, p.position`,
    )
    .all<PackRow & { items: number; on: number }>();
  return results.map((p) => ({ ...p, builtin: p.builtin === 1, enabled: p.enabled === 1 }));
}

export async function adminItems(db: D1Database, packId: string): Promise<AdminItem[] | Fail> {
  if (!(await packRow(db, packId))) return fail(404, 'no such pack');
  const { results } = await db.prepare(`SELECT ${ITEM_COLS} FROM content_items WHERE pack_id = ? ORDER BY kind, position, id`).bind(packId).all<ItemRow>();
  return results.map((i) => ({ ...i, enabled: i.enabled === 1 }));
}

const packRow = (db: D1Database, id: string) => db.prepare(`SELECT ${PACK_COLS} FROM content_packs WHERE id = ?`).bind(id).first<PackRow>();
const asPack = (p: PackRow, items = 0, on = 0): AdminPack => ({ ...p, builtin: p.builtin === 1, enabled: p.enabled === 1, items, on });

const name = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export async function createPack(db: D1Database, body: unknown, by: string): Promise<AdminPack | Fail> {
  const b = (body ?? {}) as { game?: unknown; name?: unknown; about?: unknown };
  if (typeof b.game !== 'string' || !isContentGame(b.game)) return fail(400, 'pick a game');
  const n = name(b.name);
  const about = name(b.about);
  if (!n || n.length > PACK_NAME_MAX) return fail(400, `a pack name is 1-${PACK_NAME_MAX} characters`);
  if (about.length > PACK_ABOUT_MAX) return fail(400, `a description is at most ${PACK_ABOUT_MAX} characters`);
  const slug = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'pack';
  const id = `${slug}-${crypto.randomUUID().slice(0, 6)}`;
  const at = now();
  const row = await db
    .prepare(
      `INSERT INTO content_packs (id, game_id, name, about, builtin, enabled, position, updated_at, updated_by)
       VALUES (?1, ?2, ?3, ?4, 0, 1, (SELECT COALESCE(MAX(position), 0) + 1 FROM content_packs), ?5, ?6) RETURNING ${PACK_COLS}`,
    )
    .bind(id, b.game, n, about, at, by)
    .first<PackRow>();
  return asPack(row!);
}

export async function editPack(db: D1Database, id: string, body: unknown, by: string): Promise<AdminPack | Fail> {
  const old = await packRow(db, id);
  if (!old) return fail(404, 'no such pack');
  const b = (body ?? {}) as { name?: unknown; about?: unknown; enabled?: unknown };
  const n = b.name === undefined ? old.name : name(b.name);
  const about = b.about === undefined ? old.about : name(b.about);
  if (!n || n.length > PACK_NAME_MAX) return fail(400, `a pack name is 1-${PACK_NAME_MAX} characters`);
  if (about.length > PACK_ABOUT_MAX) return fail(400, `a description is at most ${PACK_ABOUT_MAX} characters`);
  if (b.enabled !== undefined && typeof b.enabled !== 'boolean') return fail(400, 'enabled is true or false');
  const enabled = b.enabled === undefined ? old.enabled : b.enabled ? 1 : 0;
  const row = await db
    .prepare(`UPDATE content_packs SET name = ?2, about = ?3, enabled = ?4, updated_at = ?5, updated_by = ?6 WHERE id = ?1 RETURNING ${PACK_COLS}`)
    .bind(id, n, about, enabled, now(), by)
    .first<PackRow>();
  const counts = await db.prepare('SELECT COUNT(*) AS items, COALESCE(SUM(enabled), 0) AS "on" FROM content_items WHERE pack_id = ?').bind(id).first<{ items: number; on: number }>();
  return asPack(row!, counts?.items, counts?.on);
}

/** Packs you added can go; built-in ones (and the shared answer cards) can only be switched off. */
export async function deletePack(db: D1Database, id: string): Promise<{ ok: true } | Fail> {
  const old = await packRow(db, id);
  if (!old) return fail(404, 'no such pack');
  if (old.builtin === 1) return fail(400, 'built-in packs can be switched off, not deleted');
  await db.batch([db.prepare('DELETE FROM content_items WHERE pack_id = ?').bind(id), db.prepare('DELETE FROM content_packs WHERE id = ?').bind(id)]);
  return { ok: true };
}

/** Adds items to a pack (after its last); skips ones already there, ignoring case. Refuses the batch if any is invalid. */
export async function addItems(db: D1Database, packId: string, body: unknown, by: string): Promise<{ ok: true; added: number; skipped: number } | Fail> {
  const pack = await packRow(db, packId);
  if (!pack || !isContentGame(pack.gameId)) return fail(404, 'no such pack');
  const b = (body ?? {}) as { kind?: unknown; texts?: unknown };
  if (b.kind !== 'prompt' && b.kind !== 'answer') return fail(400, 'kind is prompt or answer');
  if (packId === SHARED_PACK && b.kind !== 'answer') return fail(400, 'the shared cards are answers only');
  if (!Array.isArray(b.texts) || !b.texts.length || b.texts.length > 1000 || b.texts.some((t) => typeof t !== 'string')) return fail(400, 'send 1-1000 texts');
  const texts = (b.texts as string[]).map(cleanItem);
  for (const t of texts) {
    const problem = itemProblem(pack.gameId as ContentGame, b.kind, t);
    if (problem) return fail(400, `${problem}: "${t.slice(0, 60)}"`);
  }
  const seen = new Set<string>();
  const fresh = texts.filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  const at = now();
  // INSERT OR IGNORE skips texts already in the pack (the unique index ignores case).
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO content_items (pack_id, kind, text, enabled, position, updated_at, updated_by)
     VALUES (?1, ?2, ?3, 1, (SELECT COALESCE(MAX(position), -1) + 1 FROM content_items WHERE pack_id = ?1 AND kind = ?2), ?4, ?5)`,
  );
  const results = await db.batch(fresh.map((t) => stmt.bind(packId, b.kind, t, at, by)));
  const added = results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  return { ok: true, added, skipped: texts.length - added };
}

export async function editItem(db: D1Database, id: number, body: unknown, by: string): Promise<AdminItem | Fail> {
  const old = await db
    .prepare(`SELECT ${ITEM_COLS.replace(/(^|, )(\w+)/g, '$1i.$2')}, p.game_id AS gameId FROM content_items i JOIN content_packs p ON p.id = i.pack_id WHERE i.id = ?`)
    .bind(id)
    .first<ItemRow & { gameId: string }>();
  if (!old || !isContentGame(old.gameId)) return fail(404, 'no such item');
  const b = (body ?? {}) as { text?: unknown; enabled?: unknown };
  if (b.text !== undefined && typeof b.text !== 'string') return fail(400, 'text is a string');
  if (b.enabled !== undefined && typeof b.enabled !== 'boolean') return fail(400, 'enabled is true or false');
  const text = b.text === undefined ? old.text : cleanItem(b.text);
  const problem = itemProblem(old.gameId, old.kind, text);
  if (problem) return fail(400, problem);
  const enabled = b.enabled === undefined ? old.enabled : b.enabled ? 1 : 0;
  try {
    const row = await db
      .prepare(`UPDATE content_items SET text = ?2, enabled = ?3, updated_at = ?4, updated_by = ?5 WHERE id = ?1 RETURNING ${ITEM_COLS}`)
      .bind(id, text, enabled, now(), by)
      .first<ItemRow>();
    return { ...row!, enabled: row!.enabled === 1 };
  } catch (e) {
    if (String(e).includes('UNIQUE')) return fail(409, 'that item is already in the pack');
    throw e;
  }
}

export async function deleteItem(db: D1Database, id: number): Promise<{ ok: true } | Fail> {
  const r = await db.prepare('DELETE FROM content_items WHERE id = ?').bind(id).run();
  return r.meta.changes ? { ok: true } : fail(404, 'no such item');
}
