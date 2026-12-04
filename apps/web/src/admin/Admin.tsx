'use client';
import { MAX_CUSTOM_LEN } from '@cardtable/schema';
import { PACKS, cleanAnswers } from '@cardtable/templates';
import { type FormEvent, useEffect, useState } from 'react';
import { type SharedCard, cardsApi } from '../lobby/api';
import { getAdminKey, setAdminKey } from '../profile';

/** Card texts from an export (JSON array of strings, or {cards: [{text}]}) or plain text, one card per line. */
export function parseCards(raw: string): string[] {
  try {
    const j = JSON.parse(raw) as unknown;
    const list = Array.isArray(j) ? j : (j as { cards?: unknown })?.cards;
    if (Array.isArray(list)) return cleanAnswers(list.map((c) => (typeof c === 'string' ? c : typeof c?.text === 'string' ? c.text : '')));
  } catch {} // not JSON: lines
  return cleanAnswers(raw.split('\n'));
}

/**
 * Admin: the shared Fill the Blank answer cards every room can use. Asks for the admin key first (kept on this device
 * only), then lists the cards: add, edit in place, delete, paste many, import a file or a built-in pack, export.
 */
export function Admin() {
  const [key, setKey] = useState<string | null>(null);
  const [draftKey, setDraftKey] = useState('');
  const [cards, setCards] = useState<SharedCard[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [text, setText] = useState('');
  const [paste, setPaste] = useState('');
  const [pack, setPack] = useState('family');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setKey(getAdminKey()), []);
  useEffect(() => {
    if (key) cardsApi().then(setCards, (e: Error) => setNote({ ok: false, text: e.message }));
  }, [key]);

  /** One write; the server answers the whole list. */
  const run = async (method: string, path: string, body: unknown, done: (before: number, after: number) => string) => {
    try {
      const next = await cardsApi(method, path, body, key!);
      setNote({ ok: true, text: done(cards.length, next.length) });
      setCards(next);
      setEdits({});
      return true;
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
      return false;
    }
  };
  const addMany = async (texts: string[]) => {
    const t = cleanAnswers(texts);
    if (!t.length) return setNote({ ok: false, text: 'Nothing to add.' });
    return run('POST', '', { texts: t }, (a, b) => `Added ${b - a}.`);
  };

  if (key === null) return null;
  if (!key)
    return (
      <form
        className="form"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setAdminKey(draftKey.trim());
          setKey(draftKey.trim());
        }}
      >
        <h1>Shared cards</h1>
        <label>
          Admin key
          <input type="password" required value={draftKey} onChange={(e) => setDraftKey(e.target.value)} autoComplete="off" />
        </label>
        <button type="submit" className="primary" disabled={!draftKey.trim()}>
          Continue
        </button>
      </form>
    );

  const exportFile = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(cards.map((c) => c.text), null, 1)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'shared-cards.json' });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="form my-cards">
      <header className="sheet-head">
        <h1>
          Shared cards <small className="muted">{cards.length}</small>
        </h1>
        <button
          type="button"
          className="btn small"
          onClick={() => {
            setAdminKey('');
            setKey('');
          }}
        >
          Forget key
        </button>
      </header>
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      <form
        className="my-cards-row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await addMany([text])) setText('');
        }}
      >
        <input aria-label="New card" placeholder="New card" maxLength={MAX_CUSTOM_LEN} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn" disabled={!text.trim()}>
          Add
        </button>
      </form>
      <ul className="my-cards-list">
        {cards.map((c, i) => (
          <li key={c.id} className="my-cards-row">
            <input
              aria-label={`Card ${i + 1}`}
              maxLength={MAX_CUSTOM_LEN}
              value={edits[c.id] ?? c.text}
              onChange={(e) => setEdits({ ...edits, [c.id]: e.target.value })}
              onBlur={() => {
                const t = edits[c.id]?.trim();
                if (t !== undefined && t !== c.text) void run('PATCH', `/${c.id}`, { text: t }, () => 'Saved.');
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <button type="button" className="btn" aria-label={`Delete card ${i + 1}`} onClick={() => void run('DELETE', `/${c.id}`, undefined, () => 'Deleted.')}>
              ✕
            </button>
          </li>
        ))}
      </ul>
      <label className="my-cards-paste">
        Paste many (one per line)
        <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} />
      </label>
      <button
        type="button"
        className="btn"
        disabled={!paste.trim()}
        onClick={async () => {
          if (await addMany(parseCards(paste))) setPaste('');
        }}
      >
        Add pasted
      </button>
      <div className="my-cards-row">
        <select aria-label="Pack" value={pack} onChange={(e) => setPack(e.target.value)}>
          {Object.entries(PACKS).map(([id, p]) => (
            <option key={id} value={id}>
              {p.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={() => void addMany(PACKS[pack]?.answers ?? [])}>
          Import from {PACKS[pack]?.name}
        </button>
      </div>
      <div className="sheet-buttons">
        <label className="btn">
          Import file
          <input
            type="file"
            accept=".json,.txt,application/json,text/plain"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) await addMany(parseCards(await f.text()));
            }}
          />
        </label>
        <button type="button" className="btn" disabled={!cards.length} onClick={exportFile}>
          Export
        </button>
      </div>
    </div>
  );
}
