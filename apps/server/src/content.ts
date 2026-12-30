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
  packsFor,
} from '@cardtable/templates';

import type { Sql } from 'postgres';

// The question-and-answer games' text in Supabase Postgres (supabase/migrations): reads for games, writes for /admin.

type PackRow = { id: string; gameId: string; name: string; about: string; builtin: boolean; enabled: boolean; position: number; updatedAt: Date; updatedBy: string };
type ItemRow = { id: number; packId: string; kind: ItemKind; text: string; enabled: boolean; position: number; updatedAt: Date; updatedBy: string };
/** `answers`: how many of the switched-on ones are answers. `own` false: Card Table's, in a cafe's list; there `enabled` says whether this cafe's guests get it. */
export type AdminPack = PackRow & { items: number; on: number; answers: number; own: boolean };
export type AdminItem = ItemRow;
export type Fail = { ok: false; status: number; error: string };
export const isFail = (r: object): r is Fail => 'ok' in r && r.ok === false && 'status' in r;
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

// Quoted aliases: Postgres folds unquoted names to lower case.
const PACK = (sql: Sql, t = 'content_packs') =>
  sql.unsafe(`${t}.id, ${t}.game_id AS "gameId", ${t}.name, ${t}.about, ${t}.builtin, ${t}.enabled, ${t}.position, ${t}.updated_at AS "updatedAt", ${t}.updated_by AS "updatedBy"`);
const ITEM = (sql: Sql, t = 'content_items') =>
  sql.unsafe(`${t}.id, ${t}.pack_id AS "packId", ${t}.kind, ${t}.text, ${t}.enabled, ${t}.position, ${t}.updated_at AS "updatedAt", ${t}.updated_by AS "updatedBy"`);

/** The switched-on packs and their switched-on items, in order: what games are built from. `game`: only its packs. Shared packs only; with `cafe`, less those it hides and plus its own. */
export async function loadContent(sql: Sql, game?: string, cafe?: string): Promise<Content> {
  // As text: /content passes on whatever id it was sent.
  const own = cafe ? sql`OR p.cafe_id = (SELECT id FROM cafes WHERE id::text = ${cafe} AND status = 'active')` : sql``;
  const shown = cafe ? sql`AND NOT EXISTS (SELECT 1 FROM cafe_hidden_packs h WHERE h.pack_id = p.id AND h.cafe_id::text = ${cafe})` : sql``;
  const onlyGame = sql`AND (p.cafe_id IS NULL ${own}) ${shown} ${game ? sql`AND p.game_id = ${game}` : sql``}`;
  const [packs, items] = await Promise.all([
    sql<PackRow[]>`SELECT ${PACK(sql, 'p')} FROM content_packs p WHERE p.enabled ${onlyGame} ORDER BY p.position`,
    sql<{ packId: string; kind: ItemKind; text: string }[]>`
      SELECT i.pack_id AS "packId", i.kind, i.text FROM content_items i JOIN content_packs p ON p.id = i.pack_id
      WHERE p.enabled AND i.enabled ${onlyGame} ORDER BY i.pack_id, i.kind, i.position, i.id`,
  ]);
  const out: Record<string, ContentPack> = {};
  for (const p of packs) if (isContentGame(p.gameId)) out[p.id] = { id: p.id, game: p.gameId, name: p.name, about: p.about, prompts: [], answers: [] };
  for (const i of items) out[i.packId]?.[i.kind === 'prompt' ? 'prompts' : 'answers'].push(i.text);
  return out;
}

// The editing below reaches one owner's packs only: the shared ones, or with `cafe` that partner cafe's own.
const ownedBy = (sql: Sql, cafe: string | null) => sql`cafe_id IS NOT DISTINCT FROM ${cafe}::uuid`;

/** Every pack, switched on or off, with item counts: the admin's list. A cafe also sees the shared ones that are on, but not the shared answer cards, which are no pack to play. */
export async function adminPacks(sql: Sql, cafe: string | null = null, id?: string): Promise<AdminPack[]> {
  const rows = await sql<(AdminPack & { hidden: boolean })[]>`
    SELECT ${PACK(sql, 'p')}, p.${ownedBy(sql, cafe)} AS own, EXISTS (SELECT 1 FROM cafe_hidden_packs h WHERE h.pack_id = p.id AND h.cafe_id = ${cafe}::uuid) AS hidden,
      COUNT(i.id)::int AS items, (COUNT(i.id) FILTER (WHERE i.enabled))::int AS "on", (COUNT(i.id) FILTER (WHERE i.enabled AND i.kind = 'answer'))::int AS answers
    FROM content_packs p LEFT JOIN content_items i ON i.pack_id = p.id
    WHERE (p.${ownedBy(sql, cafe)} OR (p.cafe_id IS NULL AND p.enabled AND p.id <> ${SHARED_PACK})) ${id === undefined ? sql`` : sql`AND p.id = ${id}`}
    GROUP BY p.id ORDER BY p.game_id, p.position`;
  return rows.map(({ hidden, ...p }) => ({ ...p, enabled: p.enabled && !hidden }));
}

/** A cafe shows or hides one of the shared packs. The last pack of a game can't go: the game would have nothing to ask. */
export async function showPack(sql: Sql, id: string, enabled: unknown, cafe: string): Promise<AdminPack | Fail> {
  const [pack] = await adminPacks(sql, cafe, id);
  if (!pack || pack.own) return fail(404, 'no such pack');
  if (typeof enabled !== 'boolean') return fail(400, 'enabled is true or false');
  if (enabled) await sql`DELETE FROM cafe_hidden_packs WHERE cafe_id = ${cafe}::uuid AND pack_id = ${id}`;
  else {
    const others = packsFor(pack.gameId, await loadContent(sql, pack.gameId, cafe)).filter((p) => p.id !== id);
    if (!others.length) return fail(409, `Guests would have nothing to play in this game: ${pack.name} is its last pack. Switch another one on first, or take the whole game off under Games.`);
    await sql`INSERT INTO cafe_hidden_packs (cafe_id, pack_id) VALUES (${cafe}::uuid, ${id}) ON CONFLICT DO NOTHING`;
  }
  return { ...pack, enabled };
}

export async function adminItems(sql: Sql, packId: string, cafe: string | null = null): Promise<AdminItem[] | Fail> {
  // A cafe may read the shared packs, to decide whether its guests get them.
  if (!(await adminPacks(sql, cafe, packId)).length) return fail(404, 'no such pack');
  return sql<AdminItem[]>`SELECT ${ITEM(sql)} FROM content_items WHERE pack_id = ${packId} ORDER BY kind, position, id`;
}

const packRow = async (sql: Sql, id: string, cafe: string | null) => (await sql<PackRow[]>`SELECT ${PACK(sql)} FROM content_packs WHERE id = ${id} AND ${ownedBy(sql, cafe)}`)[0];

const name = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export async function createPack(sql: Sql, body: unknown, by: string, cafe: string | null = null): Promise<AdminPack | Fail> {
  const b = (body ?? {}) as { game?: unknown; name?: unknown; about?: unknown; copy?: unknown };
  if (typeof b.game !== 'string' || !isContentGame(b.game)) return fail(400, 'pick a game');
  const n = name(b.name);
  const about = name(b.about);
  if (!n || n.length > PACK_NAME_MAX) return fail(400, `a pack name is 1-${PACK_NAME_MAX} characters`);
  if (about.length > PACK_ABOUT_MAX) return fail(400, `a description is at most ${PACK_ABOUT_MAX} characters`);
  const from = b.copy === undefined ? undefined : typeof b.copy === 'string' ? (await adminPacks(sql, cafe, b.copy))[0] : null;
  if (from === null || (b.copy !== undefined && from?.gameId !== b.game)) return fail(404, 'no such pack to copy');
  const slug = n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'pack';
  const id = `${slug}-${crypto.randomUUID().slice(0, 6)}`;
  // One statement: a copy arrives with its items or not at all. The data of WITH parts isn't checked against each other until the end.
  await sql`
    WITH made AS (
      INSERT INTO content_packs (id, game_id, name, about, builtin, enabled, position, updated_by, cafe_id)
      VALUES (${id}, ${b.game}, ${n}, ${about}, false, true, (SELECT COALESCE(MAX(position), 0) + 1 FROM content_packs), ${by}, ${cafe}::uuid) RETURNING id)
    INSERT INTO content_items (pack_id, kind, text, enabled, position, updated_by)
    SELECT made.id, i.kind, i.text, true, i.position, ${by} FROM made JOIN content_items i ON i.pack_id = ${from?.id ?? null} AND i.enabled`;
  return (await adminPacks(sql, cafe, id))[0]!;
}

export async function editPack(sql: Sql, id: string, body: unknown, by: string, cafe: string | null = null): Promise<AdminPack | Fail> {
  const old = await packRow(sql, id, cafe);
  if (!old) return fail(404, 'no such pack');
  const b = (body ?? {}) as { name?: unknown; about?: unknown; enabled?: unknown };
  const n = b.name === undefined ? old.name : name(b.name);
  const about = b.about === undefined ? old.about : name(b.about);
  if (!n || n.length > PACK_NAME_MAX) return fail(400, `a pack name is 1-${PACK_NAME_MAX} characters`);
  if (about.length > PACK_ABOUT_MAX) return fail(400, `a description is at most ${PACK_ABOUT_MAX} characters`);
  if (b.enabled !== undefined && typeof b.enabled !== 'boolean') return fail(400, 'enabled is true or false');
  const enabled = b.enabled === undefined ? old.enabled : b.enabled;
  await sql`
    UPDATE content_packs SET name = ${n}, about = ${about}, enabled = ${enabled}, updated_at = now(), updated_by = ${by}
    WHERE id = ${id}`;
  return (await adminPacks(sql, cafe, id))[0]!;
}

/** Packs you added can go; built-in ones (and the shared answer cards) can only be switched off. */
export async function deletePack(sql: Sql, id: string, cafe: string | null = null): Promise<{ ok: true } | Fail> {
  const old = await packRow(sql, id, cafe);
  if (!old) return fail(404, 'no such pack');
  if (old.builtin) return fail(400, 'built-in packs can be switched off, not deleted');
  await sql`DELETE FROM content_packs WHERE id = ${id}`; // items go with it (ON DELETE CASCADE)
  return { ok: true };
}

/** Adds items to a pack (after its last); skips ones already there, ignoring case. Refuses the batch if any is invalid. */
export async function addItems(sql: Sql, packId: string, body: unknown, by: string, cafe: string | null = null): Promise<{ ok: true; added: number; skipped: number } | Fail> {
  const pack = await packRow(sql, packId, cafe);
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
  // ON CONFLICT DO NOTHING skips texts already in the pack (the unique index ignores case).
  const added = await sql`
    INSERT INTO content_items (pack_id, kind, text, enabled, position, updated_by)
    SELECT ${packId}, ${b.kind}, t.text, true,
      (SELECT COALESCE(MAX(position), -1) FROM content_items WHERE pack_id = ${packId} AND kind = ${b.kind}) + t.n::int, ${by}
    FROM unnest(${fresh}::text[]) WITH ORDINALITY AS t(text, n)
    ON CONFLICT DO NOTHING`;
  return { ok: true, added: added.count, skipped: texts.length - added.count };
}

export async function editItem(sql: Sql, id: number, body: unknown, by: string, cafe: string | null = null): Promise<AdminItem | Fail> {
  const [old] = await sql<(ItemRow & { gameId: string })[]>`
    SELECT ${ITEM(sql, 'i')}, p.game_id AS "gameId" FROM content_items i JOIN content_packs p ON p.id = i.pack_id WHERE i.id = ${id} AND p.${ownedBy(sql, cafe)}`;
  if (!old || !isContentGame(old.gameId)) return fail(404, 'no such item');
  const b = (body ?? {}) as { text?: unknown; enabled?: unknown };
  if (b.text !== undefined && typeof b.text !== 'string') return fail(400, 'text is a string');
  if (b.enabled !== undefined && typeof b.enabled !== 'boolean') return fail(400, 'enabled is true or false');
  const text = b.text === undefined ? old.text : cleanItem(b.text);
  const problem = itemProblem(old.gameId, old.kind, text);
  if (problem) return fail(400, problem);
  const enabled = b.enabled === undefined ? old.enabled : b.enabled;
  try {
    const [row] = await sql<ItemRow[]>`
      UPDATE content_items SET text = ${text}, enabled = ${enabled}, updated_at = now(), updated_by = ${by}
      WHERE id = ${id} RETURNING ${ITEM(sql)}`;
    return row!;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return fail(409, 'that item is already in the pack'); // unique_violation
    throw e;
  }
}

export async function deleteItem(sql: Sql, id: number, cafe: string | null = null): Promise<{ ok: true } | Fail> {
  const r = await sql`DELETE FROM content_items i USING content_packs p WHERE i.id = ${id} AND p.id = i.pack_id AND p.${ownedBy(sql, cafe)}`;
  return r.count ? { ok: true } : fail(404, 'no such item');
}
