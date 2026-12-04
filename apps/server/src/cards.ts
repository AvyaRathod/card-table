import { DurableObject } from 'cloudflare:workers';
import { MAX_CUSTOM_CARDS } from '@cardtable/schema';
import type { Env } from './index';

export type SharedCard = { id: string; text: string };
/** A write's outcome: the whole list after it, or why it was refused. */
export type CardsResult = { ok: true; cards: SharedCard[] } | { ok: false; status: number; error: string };

const fail = (status: number, error: string): CardsResult => ({ ok: false, status, error });
const key = (t: string) => t.toLowerCase();

/**
 * The shared Fill the Blank answer cards: one instance (idFromName('global')), the list kept in durable storage so it
 * survives restarts. Texts arrive already validated (index.ts); this keeps them unique ignoring case and at most
 * MAX_CUSTOM_CARDS.
 */
export class Cards extends DurableObject<Env> {
  async list(): Promise<SharedCard[]> {
    return (await this.ctx.storage.get<SharedCard[]>('cards')) ?? [];
  }

  /** Adds the texts not already there (ignoring case); refuses the whole batch if it would pass the limit. */
  async add(texts: string[]): Promise<CardsResult & { added?: number }> {
    const cards = await this.list();
    const seen = new Set(cards.map((c) => key(c.text)));
    const fresh = texts.filter((t) => !seen.has(key(t)) && seen.add(key(t)));
    if (cards.length + fresh.length > MAX_CUSTOM_CARDS) return fail(400, `at most ${MAX_CUSTOM_CARDS} cards`);
    const next = [...cards, ...fresh.map((text) => ({ id: crypto.randomUUID(), text }))];
    await this.ctx.storage.put('cards', next);
    return { ok: true, cards: next, added: fresh.length };
  }

  async edit(id: string, text: string): Promise<CardsResult> {
    const cards = await this.list();
    const i = cards.findIndex((c) => c.id === id);
    if (i < 0) return fail(404, 'no such card');
    if (cards.some((c) => c.id !== id && key(c.text) === key(text))) return fail(409, 'that card is already there');
    cards[i] = { id, text };
    await this.ctx.storage.put('cards', cards);
    return { ok: true, cards };
  }

  async remove(id: string): Promise<CardsResult> {
    const cards = await this.list();
    const next = cards.filter((c) => c.id !== id);
    if (next.length === cards.length) return fail(404, 'no such card');
    await this.ctx.storage.put('cards', next);
    return { ok: true, cards: next };
  }
}
