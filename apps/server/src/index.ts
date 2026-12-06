import { AddCards, EditCard, GameDef, MAX_CUSTOM_CARDS } from '@cardtable/schema';
import { resolveGame, withCustomAnswers } from '@cardtable/templates';
import type { Cards, CardsResult } from './cards';
import { type Nearby, networkHash } from './nearby';
import type { Room } from './room';

export { Cards } from './cards';
export { Nearby } from './nearby';
export { Room } from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  NEARBY: DurableObjectNamespace<Nearby>;
  CARDS: DurableObjectNamespace<Cards>;
  /** Key for writes to the shared Fill the Blank cards (`wrangler secret put ADMIN_KEY`); unset = writes refused. */
  ADMIN_KEY?: string;
  /** Secret salt for network hashes (`wrangler secret put NEARBY_SALT`); a fixed dev salt when unset. */
  NEARBY_SALT?: string;
  /** Web app origin allowed by CORS; "*" in dev. */
  ALLOWED_ORIGIN?: string;
}

/** 32 symbols, no 0/O/1/I; 32 divides 256 so `byte & 31` is unbiased. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b & 31]).join('');

/** Admin key check: compares SHA-256 digests in constant time. Fails closed when ADMIN_KEY is unset. */
async function isAdmin(req: Request, env: Env): Promise<boolean> {
  const given = req.headers.get('x-admin-key');
  if (!env.ADMIN_KEY || !given) return false;
  const digest = async (s: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return crypto.subtle.timingSafeEqual(await digest(given), await digest(env.ADMIN_KEY));
}

const cardsStub = (env: Env) => env.CARDS.get(env.CARDS.idFromName('global'));

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN ?? '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-admin-key',
    };
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    // POST /rooms {game, options?, name?, plays?, turnSeconds?, gmTimeoutSeconds?} → {code, gmToken}; the GM then connects with hello{seatToken: gmToken}.
    // The server builds the definition from the game registry: a client can only start a registered game, with valid options.
    if (req.method === 'POST' && url.pathname === '/rooms') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (typeof body?.game !== 'string') return json({ error: 'missing game' }, 400);
      const r = resolveGame(body.game, body.options, 'online');
      if (!r.ok) return json({ error: r.error }, 400);
      let def: GameDef = r.def;
      // Fill the Blank with the shared cards: snapshot today's list into the def, so the game stays stable and everyone renders the same text.
      if (r.sharedAnswers && r.sharedAnswers !== 'pack') {
        const texts = (await cardsStub(env).list()).map((c) => c.text);
        const withShared = GameDef.safeParse(withCustomAnswers(def, r.sharedAnswers, texts));
        if (!withShared.success) return json({ error: 'not enough shared answer cards' }, 400);
        def = withShared.data;
      }
      const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : 'GM';
      const plays = body?.plays !== false;
      const secs = (v: unknown, min: number, dflt: number | null) =>
        v === undefined || v === null ? dflt : Number.isInteger(v) && (v as number) >= min && (v as number) <= 3600 ? (v as number) : undefined;
      const turnSeconds = secs(body?.turnSeconds, 5, null); // null = no turn timer
      const gmTimeoutSeconds = secs(body?.gmTimeoutSeconds, 0, 60);
      if (turnSeconds === undefined || gmTimeoutSeconds === undefined) return json({ error: 'turnSeconds must be 5-3600, gmTimeoutSeconds 0-3600' }, 400);
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        const gmToken = await env.ROOM.get(env.ROOM.idFromName(code)).create(code, def, name, plays, turnSeconds, gmTimeoutSeconds!);
        if (gmToken) return json({ code, gmToken }, 201);
      }
      return json({ error: 'could not allocate a room code' }, 503);
    }

    // Shared Fill the Blank answer cards: GET /cards (public) → {cards}; writes need x-admin-key and answer {cards} (the whole list).
    const card = /^\/cards(?:\/([\w-]{1,64}))?$/.exec(url.pathname);
    if (card) {
      const id = card[1];
      if (req.method === 'GET' && !id) return json({ cards: await cardsStub(env).list() });
      if (!['POST', 'PATCH', 'DELETE'].includes(req.method) || (req.method === 'POST') === !!id) return json({ error: 'not found' }, 404);
      if (!(await isAdmin(req, env))) return json({ error: env.ADMIN_KEY ? 'wrong admin key' : 'card editing is turned off' }, env.ADMIN_KEY ? 401 : 403);
      const body = req.method === 'DELETE' ? null : await req.json().catch(() => null);
      let r: CardsResult;
      if (req.method === 'DELETE') r = await cardsStub(env).remove(id!);
      else if (req.method === 'PATCH') {
        const p = EditCard.safeParse(body);
        if (!p.success) return json({ error: 'a card is 1-150 characters' }, 400);
        r = await cardsStub(env).edit(id!, p.data.text);
      } else {
        const p = AddCards.safeParse(body);
        if (!p.success) return json({ error: `cards are 1-150 characters, at most ${MAX_CUSTOM_CARDS}` }, 400);
        r = await cardsStub(env).add('text' in p.data ? [p.data.text] : p.data.texts);
      }
      return r.ok ? json(r) : json({ error: r.error }, r.status);
    }

    // GET /nearby/ws: presence + invites among clients on the same network (see nearby.ts).
    if (req.method === 'GET' && url.pathname === '/nearby/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected websocket' }, 426);
      const allowed = env.ALLOWED_ORIGIN ?? '*';
      if (allowed !== '*' && req.headers.get('Origin') !== allowed) return json({ error: 'origin not allowed' }, 403);
      const hash = await networkHash(req.headers.get('CF-Connecting-IP'), env.NEARBY_SALT ?? 'cardtable-dev-salt');
      return env.NEARBY.get(env.NEARBY.idFromName(hash)).fetch(new Request(req.url, { headers: { Upgrade: 'websocket' } }));
    }

    const ws = /^\/rooms\/([A-HJ-NP-Z2-9]{6})\/ws$/.exec(url.pathname);
    if (req.method === 'GET' && ws) {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected websocket' }, 426);
      // Only the web app may open sockets; browsers always send Origin on an upgrade.
      const allowed = env.ALLOWED_ORIGIN ?? '*';
      if (allowed !== '*' && req.headers.get('Origin') !== allowed) return json({ error: 'origin not allowed' }, 403);
      return env.ROOM.get(env.ROOM.idFromName(ws[1]!)).fetch(req);
    }
    return json({ error: 'not found' }, 404);
  },
} satisfies ExportedHandler<Env>;
