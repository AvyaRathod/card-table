import { type Offer, OfferEdit, OfferPatch, OfferState, OffersOrder, RedeemCode, type OfferTrigger } from '@cardtable/schema';
import type { Sql } from 'postgres';
import { UUID, bodyOf, fail, locked, problem, reply } from './cafe-help';
import { type Fail, isFail } from './content';
import { reportError } from './errors';
import type { Env } from './index';
import { memberOf } from './partner';
import { floorOf } from './places';
import type { LiveOffer } from './table-offers';

// A cafe's offers: its admin's list, and staff redeeming a guest's code. Routes are listed in packages/schema/src/offers.ts.

const MOST_OFFERS = 100;

type Row = Omit<OfferEdit, 'trigger' | 'hours'> & { id: string; state: Offer['state']; redeemed: number; on: OfferTrigger['on']; count: number; start: number | null; end: number | null };
const columns = (sql: Sql) => sql`
  id, state, redeemed, headline, body AS text, terms, image_id AS "imageId", trigger_on AS on, trigger_count AS count, min_group AS "minGroup", max_group AS "maxGroup", from_day::text AS from,
  until_day::text AS until, to_jsonb(days) AS days, start_minute AS start, end_minute AS end, per_session AS "perSession", total_cap AS "totalCap"`;
function fromRow<T extends Row>({ on, count, start, end, ...same }: T) {
  const trigger: OfferTrigger = on === 'open' ? { on } : on === 'minutes' ? { on, minutes: count } : { on, games: count };
  return { ...same, trigger, hours: start === null || end === null ? null : { start, end } };
}
const toRow = (o: OfferEdit) => ({
  headline: o.headline, body: o.text, terms: o.terms, image_id: o.imageId, trigger_on: o.trigger.on, trigger_count: o.trigger.on === 'minutes' ? o.trigger.minutes : o.trigger.on === 'games' ? o.trigger.games : null,
  min_group: o.minGroup, max_group: o.maxGroup, from_day: o.from, until_day: o.until, days: [...new Set(o.days)].sort(), start_minute: o.hours?.start ?? null, end_minute: o.hours?.end ?? null, per_session: o.perSession, total_cap: o.totalCap,
});

/** The offers that are on, in the cafe's order: what its Floor keeps. */
export async function liveOffers(sql: Sql, cafeId: string): Promise<LiveOffer[]> {
  const rows = await sql<Row[]>`SELECT ${columns(sql)} FROM promotions WHERE cafe_id = ${cafeId}::uuid AND state = 'on' ORDER BY position, created_at, id`;
  return rows.map((r) => (({ state: _, ...o }) => o)(fromRow(r)));
}

async function offers(sql: Sql, cafeId: string, id?: string): Promise<Offer[]> {
  const rows = await sql<(Row & Record<'shown' | 'closed' | 'claimed', number>)[]>`
    SELECT ${columns(sql)}, e.shown, e.closed, e.claimed
    FROM promotions p CROSS JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE kind = 'shown')::int AS shown, COUNT(*) FILTER (WHERE kind = 'closed')::int AS closed, COUNT(*) FILTER (WHERE kind = 'claimed')::int AS claimed
      FROM promotion_events WHERE promotion_id = p.id) e
    WHERE cafe_id = ${cafeId}::uuid ${id ? sql`AND id = ${id}::uuid` : sql``} ORDER BY position, created_at, id`;
  return rows.map((r) => (({ shown, closed, claimed, redeemed, ...o }) => ({ ...o, results: { shown, closed, claimed, redeemed } }))(fromRow(r)));
}

/** What one field alone can't tell. */
async function wrong(sql: Sql, cafeId: string, o: OfferEdit, redeemed = 0): Promise<Fail | null> {
  if (o.minGroup && o.maxGroup && o.minGroup > o.maxGroup) return fail(400, 'The smallest group is larger than the largest one.');
  // The schema lets 31 February through.
  if ([o.from, o.until].some((d) => d && new Date(d).toISOString().slice(0, 10) !== d)) return fail(400, 'That date does not exist.');
  if (o.from && o.until && o.from > o.until) return fail(400, 'The last day is before the first one.');
  if (o.hours && o.hours.start === o.hours.end) return fail(400, 'The hours start and end at the same time. Pick another time, or choose all day.');
  if (o.totalCap !== null && o.totalCap < redeemed) return fail(400, `This offer has been used ${redeemed} times already, so the total can’t be lower.`);
  if (o.imageId && !(await sql`SELECT 1 FROM cafe_images WHERE id = ${o.imageId}::uuid AND cafe_id = ${cafeId}::uuid AND kind = 'promo'`).length) return fail(400, 'Add the photo again.');
  return null;
}

const none = () => fail(404, 'There is no such offer any more.');

async function create(sql: Sql, cafeId: string, body: unknown, by: string): Promise<Offer | Fail> {
  const b = OfferEdit.safeParse(body);
  if (!b.success) return problem(b.error);
  const no = await wrong(sql, cafeId, b.data);
  if (no) return no;
  const id = await locked(sql, cafeId, async (tx) => {
    const [now] = await tx<{ n: number; last: number }[]>`SELECT COUNT(*)::int AS n, COALESCE(MAX(position), 0) AS last FROM promotions WHERE cafe_id = ${cafeId}::uuid`;
    if (now!.n >= MOST_OFFERS) return null;
    const [row] = await tx<{ id: string }[]>`INSERT INTO promotions ${tx({ ...toRow(b.data), cafe_id: cafeId, position: now!.last + 1, updated_by: by })} RETURNING id`;
    return row!.id;
  });
  return id ? (await offers(sql, cafeId, id))[0]! : fail(409, `A cafe can have ${MOST_OFFERS} offers. Delete an old one first.`);
}

/** Changes only what was sent. */
async function edit(sql: Sql, cafeId: string, id: string, body: unknown, by: string): Promise<Offer | Fail> {
  const b = OfferPatch.safeParse(body);
  if (!b.success) return problem(b.error);
  const no = await locked(sql, cafeId, async (tx) => {
    const [old] = await tx<Row[]>`SELECT ${columns(sql)} FROM promotions WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid FOR UPDATE`;
    if (!old) return none();
    const o = { ...fromRow(old), ...b.data };
    const no = await wrong(tx as unknown as Sql, cafeId, o, old.redeemed);
    if (!no) await tx`UPDATE promotions SET ${tx({ ...toRow(o), updated_at: new Date(), updated_by: by })} WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid`;
    return no;
  });
  return no ?? (await offers(sql, cafeId, id))[0] ?? none();
}

async function setState(sql: Sql, cafeId: string, id: string, body: unknown, by: string): Promise<Offer | Fail> {
  const b = OfferState.safeParse(body);
  if (!b.success) return fail(400, 'Tick the box first: this offer is allowed where you are.');
  const set = { state: b.data.state, updated_at: new Date(), updated_by: by, ...(b.data.state === 'on' && { confirmed_at: new Date(), confirmed_by: by }) };
  // Only an offer that is on can be paused: a draft stays one.
  await sql`UPDATE promotions SET ${sql(set)} WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid ${b.data.state === 'paused' ? sql`AND state = 'on'` : sql``}`;
  return (await offers(sql, cafeId, id))[0] ?? none();
}

/** /partner/api/:cafeId/offers* (admins) and /redeem* (staff). */
export async function offersApi(req: Request, env: Env, db: () => Sql, cafeId: string, path: string): Promise<Response> {
  if (path === '/redeem' || path === '/redeem/look') return redeem(req, env, db, cafeId, path === '/redeem');
  const me = await memberOf(req, env, db, cafeId, 'admin');
  if (isFail(me)) return reply(me);
  const sql = db();
  const by = me.user.email;
  /** The answer, once the cafe's tables know of the change. */
  const changed = async <T extends object>(r: T) => {
    if (!isFail(r)) await floorOf(env, cafeId).tablesChanged();
    return reply(r);
  };
  const route = `${req.method} ${path}`;
  if (route === 'GET /offers') return reply({ offers: await offers(sql, cafeId) });
  if (route === 'POST /offers') return reply(await create(sql, cafeId, await bodyOf(req), by));
  if (route === 'PUT /offers/order') {
    const b = OffersOrder.safeParse(await bodyOf(req));
    if (!b.success) return reply(problem(b.error));
    const { ids } = b.data;
    await sql`UPDATE promotions p SET position = o.n FROM (SELECT value::uuid AS id, ordinality AS n FROM jsonb_array_elements_text(${sql.json(ids)}) WITH ORDINALITY) o WHERE p.id = o.id AND p.cafe_id = ${cafeId}::uuid`;
    return changed({ offers: await offers(sql, cafeId) });
  }
  const [, id = '', state] = /^\/offers\/([^/]+)(\/state)?$/.exec(path) ?? [];
  if (!UUID.test(id)) return reply(fail(404, 'not found'));
  if (state && req.method === 'POST') return changed(await setState(sql, cafeId, id, await bodyOf(req), by));
  if (!state && req.method === 'PATCH') return changed(await edit(sql, cafeId, id, await bodyOf(req), by));
  if (!state && req.method === 'DELETE') {
    const gone = await sql`
      DELETE FROM promotions p WHERE id = ${id}::uuid AND cafe_id = ${cafeId}::uuid AND redeemed = 0
        AND NOT EXISTS (SELECT 1 FROM promotion_claims c WHERE c.promotion_id = p.id AND c.expires_at > now())`;
    if (gone.count) return changed({ ok: true });
    const [left] = await offers(sql, cafeId, id);
    if (!left) return reply(none());
    return reply(fail(409, left.results.redeemed ? 'Guests have used this offer, so it stays in your numbers. Pause it instead.' : 'A table holds a code for this offer right now. Pause it, and delete it in 15 minutes.'));
  }
  return reply(fail(404, 'not found'));
}

async function redeem(req: Request, env: Env, db: () => Sql, cafeId: string, use: boolean): Promise<Response> {
  if (req.method !== 'POST') return reply(fail(404, 'not found'));
  try {
    const me = await memberOf(req, env, db, cafeId, 'staff');
    if (isFail(me)) return reply(me);
    const b = RedeemCode.safeParse(await bodyOf(req));
    if (!b.success) return reply(fail(400, 'A code has 6 letters and numbers. It never has the letters I or O, or the numbers 0 or 1.'));
    return reply(await floorOf(env, cafeId).redeem(b.data.code, { id: me.user.id, email: me.user.email }, use));
  } catch (err) {
    // Said plainly: the person at the till has to know what to do now.
    await reportError(env, err, { where: 'offers.redeem' });
    return reply(fail(503, 'We can’t reach our records right now, so nothing was changed. Try again in a moment.'));
  }
}
