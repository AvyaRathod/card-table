import { type GameIntent, type RedactedEvent, type SeatId, type Snapshot, type ViewCard, type ZoneRef, counterKey, zoneKey } from '@cardtable/schema';
import { can, isVisible, zoneDef } from '../table/model';

/**
 * Optimistic copy of what the room would send `viewer` for `intent`, or null when it can't be predicted safely.
 * Only intents on cards the viewer already sees (picked by id) are predicted: move, flip, sort, counter.
 * Anything touching hidden cards, rng (shuffle/deal) or turn order stays pending until the room answers.
 * Mirrors the engine's rules for those four (landing faceUp, redaction by destination zone); the room stays the authority.
 */
export function predict(snap: Snapshot, viewer: SeatId, intent: GameIntent): RedactedEvent[] | null {
  const gm = snap.seats.find((s) => s.id === viewer)?.role === 'gm';
  if (snap.phase === 'ended' || (snap.phase === 'paused' && !gm)) return null;
  if (snap.def.turns.enforce && !gm && snap.turn !== viewer && intent.type !== 'counter') return null;
  const env = { seq: snap.seq + 1, at: Date.now(), actor: viewer };
  const cardsOf = (r: ZoneRef) => snap.zones[zoneKey(r)]?.cards;
  // Positions of `ids`, only if every one is a card the viewer sees.
  const find = (r: ZoneRef, ids: string[]) => {
    const cards = cardsOf(r);
    const pos = ids.map((id) => cards?.findIndex((c) => isVisible(c) && c.id === id) ?? -1);
    return pos.includes(-1) || new Set(pos).size !== pos.length ? null : pos;
  };
  const view = (r: ZoneRef, c: { id: string; faceUp: boolean }): ViewCard => {
    const vis = zoneDef(snap.def, r).visibility;
    return c.faceUp || vis === 'all' || (vis === 'owner' && r.seat === viewer) ? c : { hidden: true };
  };
  try {
    switch (intent.type) {
      case 'move': {
        if (!('ids' in intent.cards) || zoneKey(intent.from) === zoneKey(intent.to) || !cardsOf(intent.to)) return null;
        const pos = find(intent.from, intent.cards.ids);
        if (!pos || !can(snap, viewer, intent.from, 'take', pos) || !can(snap, viewer, intent.to, 'put')) return null;
        const landUp = intent.faceUp ?? (zoneDef(snap.def, intent.to).visibility === 'top' ? true : undefined);
        const from = cardsOf(intent.from)!;
        const cards = pos.map((p) => from[p] as { id: string; faceUp: boolean }).map((c) => view(intent.to, { id: c.id, faceUp: landUp ?? c.faceUp }));
        return [{ ...env, kind: 'moved', from: intent.from, to: intent.to, positions: pos, cards }];
      }
      case 'flip': {
        if (!('ids' in intent.cards)) return null;
        const pos = find(intent.zone, intent.cards.ids);
        if (!pos || !can(snap, viewer, intent.zone, 'take', pos)) return null;
        const zc = cardsOf(intent.zone)!;
        const cards = pos.map((p) => zc[p] as { id: string; faceUp: boolean }).map((c) => view(intent.zone, { id: c.id, faceUp: !c.faceUp }));
        return [{ ...env, kind: 'flipped', zone: intent.zone, positions: pos, cards }];
      }
      case 'sort': {
        const cards = cardsOf(intent.zone);
        const perm = find(intent.zone, intent.order);
        if (!cards || !perm || perm.length !== cards.length || !can(snap, viewer, intent.zone, 'reorder')) return null;
        return [{ ...env, kind: 'sorted', zone: intent.zone, perm }];
      }
      case 'counter': {
        const value = snap.counters[counterKey(intent.counter)];
        if (value === undefined || (!gm && intent.counter.seat !== undefined && intent.counter.seat !== viewer)) return null;
        return [{ ...env, kind: 'counter', counter: intent.counter, delta: intent.delta, value: value + intent.delta }];
      }
      default:
        return null;
    }
  } catch {
    return null; // unknown zone etc.: let the room say no
  }
}
