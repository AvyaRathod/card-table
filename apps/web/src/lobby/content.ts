'use client';
import type { Content, ContentPack } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { SERVER_URL } from '../net/ws';

// The question-and-answer games' packs as the server last sent them (GET /content), kept on this device so games on
// one phone and offline use the admin's list. Undefined until loaded once: the games then use the built-in packs.

const KEY = 'cardtable.content';
const EVENT = 'cardtable:content';
let memo: { raw: string; content: Content } | null = null;

export function getContent(): Content | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return undefined;
    if (memo?.raw !== raw) memo = { raw, content: Object.fromEntries((JSON.parse(raw) as ContentPack[]).map((p) => [p.id, p])) };
    return memo.content;
  } catch {
    return undefined;
  }
}

const isPack = (p: unknown): p is ContentPack =>
  typeof p === 'object' && p !== null && typeof (p as ContentPack).id === 'string' && typeof (p as ContentPack).game === 'string' && Array.isArray((p as ContentPack).prompts) && Array.isArray((p as ContentPack).answers);

/** Loads the packs; offline (or a bad answer) keeps the last copy. */
export async function refreshContent(server = SERVER_URL): Promise<void> {
  const r = (await fetch(`${server}/content`).then((res) => (res.ok ? res.json() : null), () => null).catch(() => null)) as { packs?: unknown } | null;
  if (!Array.isArray(r?.packs) || !r.packs.every(isPack)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(r.packs));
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
    return () => window.removeEventListener(EVENT, read);
  }, []);
  return content;
}
