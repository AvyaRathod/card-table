import { GameDef, RESERVED_SLUGS, VersusCreate, VersusSubmit } from '@cardtable/schema';
import { SHARED_PACK, findGame, isContentGame, resolveGame, withCustomAnswers } from '@cardtable/templates';
import postgres, { type Sql } from 'postgres';
import { reportError } from './errors';
import { STAGES, type Stage, currentUser, editChecks, gameChecks, gameSettings, gameStage, parseChecksEdit, setGame, stats } from './admin';
import type { Cards } from './cards';
import { cafeHides, cafesApi } from './cafes';
import type { Challenge } from './challenge';
import { addItems, adminItems, adminPacks, createPack, deleteItem, deletePack, editItem, editPack, isFail, loadContent } from './content';
import type { Floor } from './floor';
import { addEnquiry, addGameRequest, inbox } from './forms';
import { linkTarget } from './links';
import { cleanUpLogins, loginApi } from './login';
import { isLoyaltyOpen, setLoyaltyOpen } from './loyalty';
import { lostPage } from './lost';
import { type Nearby, networkHash } from './nearby';
import { adminCafes, cafesOf, partnerApi } from './partner';
import { acceptFriend, addFriend, addResults, friendQr, profile, removeFriend, scanFriend, setName } from './progress';
import type { Room } from './room';
import { cleanUp, tablesApi } from './tables';

export { Cards } from './cards';
export { Challenge } from './challenge';
export { Floor } from './floor';
export { Nearby } from './nearby';
export { Room } from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  NEARBY: DurableObjectNamespace<Nearby>;
  CARDS: DurableObjectNamespace<Cards>;
  /** One per Solitaire versus challenge. */
  CHALLENGE: DurableObjectNamespace<Challenge>;
  /** One per partner cafe: its tables, live. */
  FLOOR: DurableObjectNamespace<Floor>;
  /** Postgres through Hyperdrive: game switches, content, profiles (supabase/migrations). */
  HYPERDRIVE: Hyperdrive;
  /** Texted sign-in codes (login.ts): our Twilio Verify service, and a key to it (`apps/server/set-twilio.sh`). Any unset = nobody can sign in. */
  TWILIO_VERIFY_URL?: string;
  TWILIO_API_KEY?: string;
  TWILIO_API_SECRET?: string;
  /** Secret salt for network hashes (`wrangler secret put NEARBY_SALT`); a fixed dev salt when unset. */
  NEARBY_SALT?: string;
  /** Web app origin allowed by CORS; "*" in dev. */
  ALLOWED_ORIGIN?: string;
  /** Every partner cafe has the address SLUG.CAFE_DOMAIN; unset = cafes are at /SLUG. */
  CAFE_DOMAIN?: string;
  /** PostHog error tracking (errors.ts); unset = off. */
  POSTHOG_PROJECT_TOKEN?: string;
  POSTHOG_HOST?: string;
}

/** 32 symbols, no 0/O/1/I; 32 divides 256 so `byte & 31` is unbiased. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = (length = 6) => Array.from(crypto.getRandomValues(new Uint8Array(length)), (b) => ALPHABET[b & 31]).join('');


/** Only our own pages may open sockets; browsers always send Origin on an upgrade. A cafe's address is ours too: pages there call the address they are on. */
export function ourOrigin(req: Request, env: Env): boolean {
  const from = req.headers.get('Origin');
  return !env.ALLOWED_ORIGIN || env.ALLOWED_ORIGIN === '*' || from === env.ALLOWED_ORIGIN || from === new URL(req.url).origin;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // One client per request, opened only by routes that query (Hyperdrive pools the real connections).
    let pg: Sql | undefined;
    const db = () => (pg ??= postgres(env.HYPERDRIVE.connectionString, { max: 5 }));
    try {
      return await handle(req, env, db);
    } catch (err) {
      const url = new URL(req.url);
      ctx.waitUntil(reportError(env, err, { distinctId: req.headers.get('X-POSTHOG-DISTINCT-ID'), where: 'worker', method: req.method, path: url.pathname }));
      throw err;
    } finally {
      if (pg) ctx.waitUntil(pg.end());
    }
  },
  /** Once a day (wrangler.jsonc `triggers`): old details of table sessions, and sign-ins that ran out, are deleted. */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const sql = postgres(env.HYPERDRIVE.connectionString, { max: 1 });
    try {
      await cleanUpLogins(sql);
      await cleanUp(sql);
    } catch (err) {
      await reportError(env, err, { where: 'worker.scheduled' });
      throw err;
    } finally {
      await sql.end();
    }
  },
} satisfies ExportedHandler<Env>;

/** An optional whole number of seconds up to an hour; undefined = invalid. */
const seconds = (v: unknown, min: number, dflt: number | null) =>
  v === undefined || v === null ? dflt : Number.isInteger(v) && (v as number) >= min && (v as number) <= 3600 ? (v as number) : undefined;

/**
 * {game, options?, turnSeconds?} → the definition to play. The server builds it from the game registry: a client can only
 * start a registered game that is switched on (`isAdmin`: or in testing), with valid options. `cafe`: the room is at a
 * partner cafe's table, so the cafe's hidden games are out and its own packs are in.
 */
async function gameSetup(body: Record<string, unknown> | null, db: () => Sql, isAdmin: () => Promise<boolean>, cafe?: string): Promise<{ ok: true; def: GameDef; turnSeconds: number | null } | { ok: false; status: number; error: string }> {
  const fail = (status: number, error: string) => ({ ok: false as const, status, error });
  if (typeof body?.game !== 'string') return fail(400, 'missing game');
  const turnSeconds = seconds(body.turnSeconds, 5, null); // null = no turn timer
  if (turnSeconds === undefined) return fail(400, 'turnSeconds must be 5-3600');
  const gameId = findGame(body.game)?.game.id;
  // Games with text in the database are built from it (and carry their pack's text).
  const content = gameId && isContentGame(gameId) ? await loadContent(db(), gameId, cafe) : undefined;
  const r = resolveGame(body.game, body.options, 'online', content);
  if (!r.ok) return fail(400, r.error);
  const stage = await gameStage(db(), r.game.id);
  if (stage === 'off' || (stage === 'testing' && !(await isAdmin()))) return fail(403, 'this game is switched off');
  if (cafe && (await cafeHides(db(), cafe, r.game.id))) return fail(403, 'this game is switched off here');
  if (!r.sharedAnswers || r.sharedAnswers === 'pack') return { ok: true, def: r.def, turnSeconds };
  // Fill the Blank with the shared cards: snapshot today's list into the def, so the game stays stable and everyone renders the same text.
  const withShared = GameDef.safeParse(withCustomAnswers(r.def, r.sharedAnswers, content?.[SHARED_PACK]?.answers ?? []));
  return withShared.success ? { ok: true, def: withShared.data, turnSeconds } : fail(400, 'not enough shared answer cards');
}

/**
 * PostHog through our own address (`/ct/*`), because ad blockers stop its own and would hide those visitors' errors.
 * https://posthog.com/docs/advanced/proxy/cloudflare: scripts come from the assets host, everything else goes to the API.
 */
async function posthogProxy(req: Request, url: URL, host: string): Promise<Response> {
  const to = new URL(host);
  const path = url.pathname.slice('/ct'.length);
  if (/^\/(static|array)\//.test(path)) to.hostname = to.hostname.replace('.i.posthog.com', '-assets.i.posthog.com');
  to.pathname = path;
  to.search = url.search;
  const headers = new Headers(req.headers);
  for (const h of ['Cookie', 'Authorization', 'Host']) headers.delete(h);
  headers.set('X-Forwarded-For', req.headers.get('CF-Connecting-IP') ?? '');
  return fetch(to, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? null : await req.arrayBuffer(), redirect: 'manual' });
}

/** The partner cafe modules answer without CORS headers (a socket upgrade can't be copied, and needs none). */
const withCors = (res: Response, cors: Record<string, string>) => {
  if (res.webSocket) return res;
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
};

async function handle(req: Request, env: Env, db: () => Sql): Promise<Response> {
  const cors = {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN ?? '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    // X-POSTHOG-*: the web app's PostHog tags its API calls, so server errors land on the same visitor (errors.ts).
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-POSTHOG-DISTINCT-ID, X-POSTHOG-SESSION-ID',
  };
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
  const url = new URL(req.url);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  if (url.pathname.startsWith('/ct/') && env.POSTHOG_HOST) return posthogProxy(req, url, env.POSTHOG_HOST);

  /** Admins may host games in testing. */
  const isAdmin = async () => (await currentUser(req, db))?.role === 'admin';

  // POST /rooms {game, options?, name?, plays?, turnSeconds?, gmTimeoutSeconds?} → {code, gmToken}; the GM then connects with hello{seatToken: gmToken}.
  // {night: true} instead of a game: a game night. The host picks each game in the room (/rooms/CODE/next).
  if (req.method === 'POST' && url.pathname === '/rooms') {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const setup = body?.night === true ? { ok: true as const, def: null, turnSeconds: null } : await gameSetup(body, db, isAdmin);
    if (!setup.ok) return json({ error: setup.error }, setup.status);
    const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : 'GM';
    const plays = body?.plays !== false;
    const gmTimeoutSeconds = seconds(body?.gmTimeoutSeconds, 0, 60);
    if (gmTimeoutSeconds === undefined) return json({ error: 'gmTimeoutSeconds must be 0-3600' }, 400);
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      const gmToken = await env.ROOM.get(env.ROOM.idFromName(code)).create(code, setup.def, name, plays, setup.turnSeconds, gmTimeoutSeconds!);
      if (gmToken) return json({ code, gmToken }, 201);
    }
    return json({ error: 'could not allocate a room code' }, 503);
  }

  // Solitaire versus. POST /challenges {seed, level, version, name, player} → {code}; POST /challenges/CODE {player} → the
  // view for that player; POST /challenges/CODE/result {player, name, result} → the view with the leaderboard.
  if (req.method === 'POST' && url.pathname === '/challenges') {
    const body = VersusCreate.safeParse(await req.json().catch(() => null));
    if (!body.success) return json({ error: 'bad challenge' }, 400);
    for (let i = 0; i < 5; i++) {
      const code = newCode();
      if (await env.CHALLENGE.get(env.CHALLENGE.idFromName(code)).create(body.data)) return json({ code }, 201);
    }
    return json({ error: 'could not allocate a code' }, 503);
  }
  const versus = /^\/challenges\/([A-HJ-NP-Z2-9]{6})(\/result)?$/.exec(url.pathname);
  if (req.method === 'POST' && versus) {
    const stub = env.CHALLENGE.get(env.CHALLENGE.idFromName(versus[1]!));
    const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const sent = versus[2] ? VersusSubmit.safeParse(raw) : null;
    if (sent && !sent.success) return json({ error: 'bad result' }, 400);
    const view = sent ? await stub.submit(sent.data.player, sent.data.name, sent.data.result) : await stub.view(String(raw?.player ?? ''));
    if (view === 'full') return json({ error: 'this challenge already has its 20 players' }, 409);
    return view ? json(view) : json({ error: 'this challenge does not exist, or is older than 30 days' }, 404);
  }

  // POST /rooms/CODE/next {gmToken, game?, options?, turnSeconds?} → {ok}: the host's next game with the same people, back
  // in the lobby. Without `game`, the same game again.
  const next = /^\/rooms\/([A-HJ-NP-Z2-9]{6})\/next$/.exec(url.pathname);
  if (req.method === 'POST' && next) {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.gmToken !== 'string' || !body.gmToken) return json({ error: 'missing gmToken' }, 400);
    const room = env.ROOM.get(env.ROOM.idFromName(next[1]!));
    const setup = body.game === undefined ? undefined : await gameSetup(body, db, isAdmin, (await room.tableOf())?.cafeId);
    if (setup && !setup.ok) return json({ error: setup.error }, setup.status);
    const r = await room.nextGame(body.gmToken, setup && { def: setup.def, turnSeconds: setup.turnSeconds });
    return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
  }

  // For a phone that is about to make another room: one phone, one room. POST /rooms/CODE/seat {seatToken} → {role: host|player|table|null};
  // POST /rooms/CODE/quit {seatToken} → {ok}: the host closes the room, anyone else leaves it.
  // shortcut: the app asks; a script that makes rooms without it isn't stopped. Use Cloudflare's rate limiting rules if that happens.
  const seated = /^\/rooms\/([A-HJ-NP-Z2-9]{6})\/(seat|quit)$/.exec(url.pathname);
  if (req.method === 'POST' && seated) {
    const token = ((await req.json().catch(() => null)) as { seatToken?: unknown } | null)?.seatToken;
    if (typeof token !== 'string' || !/^[\w-]{22}$/.test(token)) return json({ error: 'missing seatToken' }, 400);
    const room = env.ROOM.get(env.ROOM.idFromName(seated[1]!));
    if (seated[2] === 'seat') return json({ role: await room.roleOf(token) });
    return (await room.quit(token)) ? json({ ok: true }) : json({ error: 'You could not leave that room. Open it and leave from there.' }, 409);
  }

  // GET /games (public) → {off, testing}: the games hidden in /admin; `testing` = those of them an admin can still host. Short cache: a switch shows within a minute.
  if (req.method === 'GET' && url.pathname === '/games') {
    const hidden = (await gameSettings(db())).filter((g) => g.stage !== 'live');
    const off = hidden.map((g) => g.gameId);
    const testing = hidden.filter((g) => g.stage === 'testing').map((g) => g.gameId);
    return Response.json({ off, testing }, { headers: { ...cors, 'Cache-Control': 'public, max-age=60' } });
  }

  // GET /content (public) → {packs}: the switched-on packs and items the question-and-answer games are built from,
  // for games on one phone and offline. ?cafe=<id>: with that partner cafe's own. Short cache: an edit shows within a minute.
  if (req.method === 'GET' && url.pathname === '/content') {
    const packs = Object.values(await loadContent(db(), undefined, /^[0-9a-f-]{36}$/.exec(url.searchParams.get('cafe') ?? '')?.[0]));
    return Response.json({ packs }, { headers: { ...cors, 'Cache-Control': 'public, max-age=60' } });
  }

  // GET /cards (public) → {cards}: the shared Fill the Blank answer cards (apps before /content count them here).
  if (req.method === 'GET' && url.pathname === '/cards') {
    const answers = (await loadContent(db(), 'fill-blank'))[SHARED_PACK]?.answers ?? [];
    return json({ cards: answers.map((text, i) => ({ id: String(i), text })) });
  }

  // The marketing site's forms (public; admins read them in /admin). POST /venue-enquiries {venue, name, area, contact, note?}:
  // a cafe or bar asks for a game night. POST /game-requests {game, players?, how?, email?}: a player asks for a game.
  const form = url.pathname === '/venue-enquiries' ? addEnquiry : url.pathname === '/game-requests' ? addGameRequest : null;
  if (req.method === 'POST' && form) {
    const r = await form(db(), await req.json().catch(() => null));
    return r.ok ? json(r, 201) : json({ error: r.error }, r.status);
  }

  if (url.pathname.startsWith('/signin/api/')) return loginApi(req, env, db, url);

  // Partner cafes. /cafes/api: public; /tables/api: a table's QR and the phones at it; /partner/api: a cafe's admins and staff.
  if (url.pathname.startsWith('/cafes/api/')) return withCors(await cafesApi(req, env, db, url), cors);
  if (url.pathname.startsWith('/tables/api/')) return withCors(await tablesApi(req, env, db, url), cors);
  if (url.pathname.startsWith('/partner/api/')) return withCors(await partnerApi(req, env, db, url), cors);
  /** What a cafe's page address starts with. */
  const cafeBase = (slug: string) => (env.CAFE_DOMAIN ? `${url.protocol}//${slug}.${env.CAFE_DOMAIN}` : url.origin);
  // GET /q/CODE: a cafe's tagged link (links.ts). Never kept by the browser, as what it leads to can change.
  const link = /^\/q\/([^/]*)\/?$/.exec(url.pathname.toLowerCase())?.[1];
  if (req.method === 'GET' && link !== undefined) return new Response(null, { status: 302, headers: { Location: new URL(await linkTarget(db, link, cafeBase), url).href, 'Cache-Control': 'no-store' } });

  // /<slug>, a cafe's address where it has none of its own (/c/<slug> is the older form). The page reads the cafe from the hash, as a static
  // export has no dynamic routes, and puts the short address back. Only real cafes: any other unknown address stays a 404.
  // Our own pages never get here (they win over the Worker), and RESERVED_SLUGS keeps cafes off them.
  const cafe = /^\/(?:c\/)?([a-z0-9-]{3,40})\/?$/.exec(url.pathname.toLowerCase())?.[1];
  if (req.method === 'GET' && cafe && !RESERVED_SLUGS.includes(cafe) && (await db()`SELECT 1 FROM cafes WHERE slug = ${cafe}`).length) return Response.redirect(`${cafeBase(cafe)}/c#${cafe}`, 302);

  // GET /me → {id, phone, name, role, cafes}: who the token belongs to, so the app knows where to send them.
  if (req.method === 'GET' && url.pathname === '/me') {
    const user = await currentUser(req, db);
    return user ? json({ ...user, cafes: await cafesOf(db(), user.id) }) : json({ error: 'sign in' }, 401);
  }

  // /me/*: the signed-in player's own progress and friends (see progress.ts). Every route here needs a sign-in.
  // Not /profile or /friends: the Worker serves the web app's pages at those paths, and a page wins over an API route.
  if (url.pathname.startsWith('/me/')) {
    const user = await currentUser(req, db);
    if (!user) return json({ error: 'sign in' }, 401);
    const body = ['POST', 'PATCH'].includes(req.method) ? await req.json().catch(() => null) : null;
    const out = (r: object) => (isFail(r) ? json({ error: r.error }, r.status) : json(r));
    if (url.pathname === '/me/profile' && req.method === 'GET') return json(await profile(db(), user));
    if (url.pathname === '/me/profile' && req.method === 'PATCH') return out(await setName(db(), user, body));
    if (url.pathname === '/me/results' && req.method === 'POST') return out(await addResults(db(), user, body));
    if (url.pathname === '/me/friends' && req.method === 'POST') return out(await addFriend(db(), user, body));
    if (url.pathname === '/me/friends/qr' && req.method === 'POST') return json(await friendQr(db(), user));
    if (url.pathname === '/me/friends/scan' && req.method === 'POST') return out(await scanFriend(db(), user, body));
    const friend = /^\/me\/friends\/([0-9a-f-]{36})(\/accept)?$/i.exec(url.pathname);
    if (friend?.[2] && req.method === 'POST') return out(await acceptFriend(db(), user, friend[1]!));
    if (friend && !friend[2] && req.method === 'DELETE') return out(await removeFriend(db(), user, friend[1]!));
    return json({ error: 'not found' }, 404);
  }

  // /admin/api/*: only for a signed-in user whose role is admin (see admin.ts).
  if (url.pathname.startsWith('/admin/api/')) {
    const user = await currentUser(req, db);
    if (!user) return json({ error: 'sign in as an admin' }, 401);
    if (user.role !== 'admin') return json({ error: 'this account is not an admin' }, 403);
    const admin = user.phone;
    if (/^\/admin\/api\/cafes(\/|$)/.test(url.pathname)) return withCors(await adminCafes(req, env, db, url, user), cors);
    if (req.method === 'GET' && url.pathname === '/admin/api/games') return json({ admin, games: await gameSettings(db()) });
    if (req.method === 'GET' && url.pathname === '/admin/api/stats') return json(await stats(db()));
    // The switch for every cafe's loyalty programme: {on}.
    if (url.pathname === '/admin/api/loyalty') {
      if (req.method === 'PUT') {
        const on = ((await req.json().catch(() => null)) as { on?: unknown } | null)?.on;
        if (typeof on !== 'boolean') return json({ error: 'send {on: true|false}' }, 400);
        await setLoyaltyOpen(db(), on, admin);
      }
      return json({ on: await isLoyaltyOpen(db()) });
    }
    if (req.method === 'GET' && url.pathname === '/admin/api/inbox') return json(await inbox(db()));
    const game = /^\/admin\/api\/games\/([\w-]{1,64})$/.exec(url.pathname);
    if (req.method === 'PUT' && game) {
      const body = (await req.json().catch(() => null)) as { stage?: unknown } | null;
      if (!STAGES.includes(body?.stage as Stage)) return json({ error: `send {stage: ${STAGES.join('|')}}` }, 400);
      // Exact ids only (not aliases), so each game has one row.
      if (findGame(game[1]!)?.game.id !== game[1]) return json({ error: 'no such game' }, 404);
      return json(await setGame(db(), game[1]!, body!.stage as Stage, admin));
    }
    if (req.method === 'GET' && url.pathname === '/admin/api/checklists') return json({ checklists: await gameChecks(db()) });
    const list = /^\/admin\/api\/checklists\/([\w-]{1,64})$/.exec(url.pathname);
    if (req.method === 'PUT' && list) {
      const edit = parseChecksEdit(await req.json().catch(() => null));
      if (!edit) return json({ error: 'send {item, done} or {note}' }, 400);
      if (findGame(list[1]!)?.game.id !== list[1]) return json({ error: 'no such game' }, 404);
      return json(await editChecks(db(), list[1]!, edit, admin));
    }
    // Content: packs and their items.
    const body = ['POST', 'PATCH'].includes(req.method) ? await req.json().catch(() => null) : null;
    const out = (r: object) => (isFail(r) ? json({ error: r.error }, r.status) : json(r));
    if (url.pathname === '/admin/api/packs') {
      if (req.method === 'GET') return json({ packs: await adminPacks(db()) });
      if (req.method === 'POST') return out(await createPack(db(), body, admin));
    }
    const pack = /^\/admin\/api\/packs\/([a-z0-9-]{1,64})(\/items)?$/.exec(url.pathname);
    if (pack && !pack[2]) {
      if (req.method === 'PATCH') return out(await editPack(db(), pack[1]!, body, admin));
      if (req.method === 'DELETE') return out(await deletePack(db(), pack[1]!));
    }
    if (pack?.[2]) {
      if (req.method === 'GET') {
        const items = await adminItems(db(), pack[1]!);
        return Array.isArray(items) ? json({ items }) : out(items);
      }
      if (req.method === 'POST') return out(await addItems(db(), pack[1]!, body, admin));
    }
    const item = /^\/admin\/api\/items\/(\d{1,12})$/.exec(url.pathname);
    if (item && req.method === 'PATCH') return out(await editItem(db(), Number(item[1]), body, admin));
    if (item && req.method === 'DELETE') return out(await deleteItem(db(), Number(item[1])));
    return json({ error: 'not found' }, 404);
  }

  // GET /nearby/ws: presence + invites among clients on the same network (see nearby.ts).
  if (req.method === 'GET' && url.pathname === '/nearby/ws') {
    if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected websocket' }, 426);
    if (!ourOrigin(req, env)) return json({ error: 'origin not allowed' }, 403);
    const hash = await networkHash(req.headers.get('CF-Connecting-IP'), env.NEARBY_SALT ?? 'cardtable-dev-salt');
    return env.NEARBY.get(env.NEARBY.idFromName(hash)).fetch(new Request(req.url, { headers: { Upgrade: 'websocket' } }));
  }

  const ws = /^\/rooms\/([A-HJ-NP-Z2-9]{6})\/ws$/.exec(url.pathname);
  if (req.method === 'GET' && ws) {
    if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected websocket' }, 426);
    if (!ourOrigin(req, env)) return json({ error: 'origin not allowed' }, 403);
    return env.ROOM.get(env.ROOM.idFromName(ws[1]!)).fetch(req);
  }
  return lostPage(req) ?? json({ error: 'not found' }, 404);
}
