'use client';
import type { Content, ContentPack } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { packsCafe } from '../cafe/look';
import { onCafeChange } from '../cafe/seat';
import { SERVER_URL } from '../net/ws';

// The question-and-answer games' packs as the server last sent them (GET /content), kept on this device so games on
// one phone and offline use the admin's list. Undefined until loaded once: the games then use the built-in packs.

const KEY = 'cardtable.content';
/** At a partner cafe: the shared packs plus the cafe's own, kept apart so they are gone when the guest leaves: {cafe, packs}. */
const CAFE_KEY = 'cardtable.content.cafe';
const EVENT = 'cardtable:content';
let memo: { raw: string; content: Content } | null = null;

export function getContent(): Content | undefined {
  try {
    const cafe = packsCafe();
    const own = cafe && localStorage.getItem(CAFE_KEY);
    // Another cafe's copy, or none yet: the shared packs.
    const raw = own && own.startsWith(`{"cafe":${JSON.stringify(cafe)},`) ? own : localStorage.getItem(KEY);
    if (!raw) return undefined;
    if (memo?.raw !== raw) {
      const kept = JSON.parse(raw) as ContentPack[] | { packs: ContentPack[] };
      memo = { raw, content: Object.fromEntries((Array.isArray(kept) ? kept : kept.packs).map((p) => [p.id, p])) };
    }
    return memo.content;
  } catch {
    return undefined;
  }
}

const isPack = (p: unknown): p is ContentPack =>
  typeof p === 'object' && p !== null && typeof (p as ContentPack).id === 'string' && typeof (p as ContentPack).game === 'string' && Array.isArray((p as ContentPack).prompts) && Array.isArray((p as ContentPack).answers);

/** Loads the packs; offline (or a bad answer) keeps the last copy. */
export async function refreshContent(server = SERVER_URL): Promise<void> {
  const cafe = packsCafe();
  const r = (await fetch(`${server}/content${cafe ? `?cafe=${cafe}` : ''}`).then((res) => (res.ok ? res.json() : null), () => null).catch(() => null)) as { packs?: unknown } | null;
  if (!Array.isArray(r?.packs) || !r.packs.every(isPack)) return;
  try {
    if (cafe) localStorage.setItem(CAFE_KEY, JSON.stringify({ cafe, packs: r.packs }));
    else localStorage.setItem(KEY, JSON.stringify(r.packs));
  } catch {
    return; // storage full or blocked: the built-in packs stay in use
  }
  window.dispatchEvent(new Event(EVENT));
}

/** The packs, re-rendering when a newer copy arrives. Undefined until mounted or loaded. */
export function useContent(): Content | undefined {
  const [content, setContent] = useState<Content | undefined>(undefined);
  useEffect(() => {
    const read = () => setContent(getContent());
    read();
    window.addEventListener(EVENT, read);
    const off = onCafeChange(read);
    return () => (off(), window.removeEventListener(EVENT, read));
  }, []);
  return content;
}
