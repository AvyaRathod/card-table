import { GameDef } from '@cardtable/schema';
import { type Nearby, networkHash } from './nearby';
import type { Room } from './room';

export { Nearby } from './nearby';
export { Room } from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  NEARBY: DurableObjectNamespace<Nearby>;
  /** Secret salt for network hashes (`wrangler secret put NEARBY_SALT`); a fixed dev salt when unset. */
  NEARBY_SALT?: string;
  /** Web app origin allowed by CORS; "*" in dev. */
  ALLOWED_ORIGIN?: string;
}

/** 32 symbols, no 0/O/1/I; 32 divides 256 so `byte & 31` is unbiased. */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b & 31]).join('');

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN ?? '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    // POST /rooms {def, name?, plays?, turnSeconds?, gmTimeoutSeconds?} → {code, gmToken}; the GM then connects with hello{seatToken: gmToken}.
    if (req.method === 'POST' && url.pathname === '/rooms') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      const def = GameDef.safeParse(body?.def);
      if (!def.success) return json({ error: 'invalid game definition', issues: def.error.issues }, 400);
      const name = typeof body?.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : 'GM';
      const plays = body?.plays !== false;
      const secs = (v: unknown, min: number, dflt: number | null) =>
        v === undefined || v === null ? dflt : Number.isInteger(v) && (v as number) >= min && (v as number) <= 3600 ? (v as number) : undefined;
      const turnSeconds = secs(body?.turnSeconds, 5, null); // null = no turn timer
      const gmTimeoutSeconds = secs(body?.gmTimeoutSeconds, 0, 60);
      if (turnSeconds === undefined || gmTimeoutSeconds === undefined) return json({ error: 'turnSeconds must be 5-3600, gmTimeoutSeconds 0-3600' }, 400);
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        const gmToken = await env.ROOM.get(env.ROOM.idFromName(code)).create(code, def.data, name, plays, turnSeconds, gmTimeoutSeconds!);
        if (gmToken) return json({ code, gmToken }, 201);
      }
      return json({ error: 'could not allocate a room code' }, 503);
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
