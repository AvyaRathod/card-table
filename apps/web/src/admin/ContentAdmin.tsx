'use client';
import { CONTENT, type ContentGame, type ItemFormat, type ItemKind, ITEM_MAX, PACK_ABOUT_MAX, PACK_NAME_MAX, SHARED_PACK, cleanItem, formatOf, gameById, itemProblem } from '@cardtable/templates';
import { type FormEvent, createContext, useContext, useEffect, useState } from 'react';
import { userApi } from '../lobby/api';

export type AdminPack = { id: string; gameId: string; name: string; about: string; builtin: boolean; enabled: boolean; items: number; on: number; updatedAt: string; updatedBy: string };
export type AdminItem = { id: number; packId: string; kind: ItemKind; text: string; enabled: boolean };
type Note = { ok: boolean; text: string } | null;

const GAMES = Object.keys(CONTENT) as ContentGame[];
const kindsOf = (game: ContentGame): ItemKind[] => (formatOf(game, 'answer') ? ['prompt', 'answer'] : ['prompt']);
/** Where the packs live: the shared ones, or one cafe's own (`/partner/api/:cafeId`). */
const Base = createContext('/admin/api');
const useApi = () => {
  const base = useContext(Base);
  return <T,>(method: Parameters<typeof userApi>[0], path: string, body?: unknown) => userApi<T>(method, `${base}${path}`, body);
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * The question-and-answer games' text: pick a game, then a pack; switch packs and items on and off, edit, add and
 * delete them. Every change saves straight away; games started afterwards use it (phones pick it up within a minute).
 */
export function ContentAdmin({ api: base }: { api?: string }) {
  return base ? (
    <Base value={base}>
      <Packs own />
    </Base>
  ) : (
    <Packs />
  );
}

function Packs({ own }: { own?: boolean }) {
  const api = useApi();
  const [packs, setPacks] = useState<AdminPack[] | null>(null);
  const [game, setGame] = useState<ContentGame>(GAMES[0]!);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    api<{ packs: AdminPack[] }>('GET', '/packs').then(
      (r) => setPacks(r.packs),
      (e) => setNote({ ok: false, text: errorText(e) }),
    );
  }, []);
  const replace = (p: AdminPack) => setPacks((all) => all?.map((x) => (x.id === p.id ? p : x)) ?? null);
  const pack = packs?.find((p) => p.id === open);

  return (
    <section aria-label="Content">
      {note && (
        <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'muted' : undefined}>
          {note.text}
        </p>
      )}
      {packs && pack ? (
        <PackEditor pack={pack} onBack={() => setOpen(null)} onPack={replace} onNote={setNote} />
      ) : (
        packs && (
          <PackList
            game={game}
            onGame={setGame}
            own={own}
            packs={packs.filter((p) => p.gameId === game)}
            onOpen={(id) => (setNote(null), setOpen(id))}
            onPack={replace}
            onAdded={(p) => (setPacks((all) => [...(all ?? []), p]), setOpen(p.id))}
            onDeleted={(id) => setPacks((all) => all?.filter((p) => p.id !== id) ?? null)}
            onNote={setNote}
          />
        )
      )}
    </section>
  );
}

function PackList({
  game,
  onGame,
  own,
  packs,
  onOpen,
  onPack,
  onAdded,
  onDeleted,
  onNote,
}: {
  game: ContentGame;
  onGame: (g: ContentGame) => void;
  own?: boolean;
  packs: AdminPack[];
  onOpen: (id: string) => void;
  onPack: (p: AdminPack) => void;
  onAdded: (p: AdminPack) => void;
  onDeleted: (id: string) => void;
  onNote: (n: Note) => void;
}) {
  const api = useApi();
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    onNote(null);
    try {
      await what();
    } catch (e) {
      onNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const p = await api<AdminPack>('POST', '/packs', { game, name, about });
      setName('');
      setAbout('');
      onAdded({ ...p, items: 0, on: 0 });
    });
  };
  return (
    <>
      <label className="admin-field">
        Game{' '}
        <select value={game} onChange={(e) => onGame(GAMES.find((g) => g === e.target.value) ?? game)}>
          {GAMES.map((g) => (
            <option key={g} value={g}>
              {gameById(g).name}
            </option>
          ))}
        </select>
      </label>
      {own && !packs.length && <p className="muted">No packs of your own for {gameById(game).name} yet. Make one below, then add to it.</p>}
      <ul className="admin-games">
        {packs.map((p) => (
          <li key={p.id} className={p.enabled ? undefined : 'off'}>
            <span className="admin-game">
              <strong>
                {p.name}
                {p.builtin && <span className="badge">Built-in</span>}
              </strong>
              <small>
                {p.on} of {p.items} items on{p.about ? ` · ${p.about}` : ''}
              </small>
            </span>
            <button type="button" className="btn small" onClick={() => onOpen(p.id)}>
              Edit
            </button>
            {!p.builtin && (
              <button
                type="button"
                className="btn small"
                aria-label={`Delete ${p.name}`}
                disabled={busy}
                onClick={() =>
                  confirm(`Delete the ${p.name} pack and its ${p.items} items? This can't be undone.`) &&
                  void run(async () => {
                    await api('DELETE', `/packs/${p.id}`);
                    onDeleted(p.id);
                    onNote({ ok: true, text: `${p.name} deleted.` });
                  })
                }
              >
                ✕
              </button>
            )}
            <Switch
              label={p.name}
              on={p.enabled}
              disabled={busy}
              onChange={(enabled) =>
                void run(async () => {
                  onPack(await api<AdminPack>('PATCH', `/packs/${p.id}`, { enabled }));
                  onNote({ ok: true, text: `${p.name} is ${enabled ? 'on' : 'off'}.${enabled ? '' : ' Players can’t pick it.'}` });
                })
              }
            />
          </li>
        ))}
      </ul>
      <form className="form admin-add" onSubmit={add}>
        <h2>New {gameById(game).name} pack</h2>
        <label>
          Name
          <input value={name} maxLength={PACK_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="e.g. Friends" />
        </label>
        <label>
          Description (optional)
          <input value={about} maxLength={PACK_ABOUT_MAX} onChange={(e) => setAbout(e.target.value)} placeholder="One line players see when picking it" />
        </label>
        <button type="submit" className="btn" disabled={busy || !name.trim()}>
          Create pack
        </button>
      </form>
    </>
  );
}

/** Fewer than this and a pack soon repeats: a game goes through 10 or so. */
const ENOUGH = 20;

function PackEditor({ pack, onBack, onPack, onNote }: { pack: AdminPack; onBack: () => void; onPack: (p: AdminPack) => void; onNote: (n: Note) => void }) {
  const api = useApi();
  const game = pack.gameId as ContentGame;
  const kinds = pack.id === SHARED_PACK ? (['answer'] as ItemKind[]) : kindsOf(game);
  const [kind, setKind] = useState<ItemKind>(kinds[0]!);
  const [items, setItems] = useState<AdminItem[] | null>(null);
  const [search, setSearch] = useState('');
  const [name, setName] = useState(pack.name);
  const [about, setAbout] = useState(pack.about);
  const format = formatOf(game, kind)!;

  const load = () =>
    api<{ items: AdminItem[] }>('GET', `/packs/${pack.id}/items`).then(
      (r) => setItems(r.items),
      (e) => onNote({ ok: false, text: errorText(e) }),
    );
  useEffect(() => void load(), [pack.id]);
  // The pack's counts follow item changes.
  const recount = (next: AdminItem[]) => (setItems(next), onPack({ ...pack, items: next.length, on: next.filter((i) => i.enabled).length }));

  const savePack = async (patch: { name?: string; about?: string }) => {
    try {
      onPack(await api<AdminPack>('PATCH', `/packs/${pack.id}`, patch));
      onNote({ ok: true, text: 'Saved.' });
    } catch (e) {
      onNote({ ok: false, text: errorText(e) });
    }
  };
  const shown = (items ?? []).filter((i) => i.kind === kind && i.text.toLowerCase().includes(search.trim().toLowerCase()));
  const count = (items ?? []).filter((i) => i.kind === kind);
  const on = count.filter((i) => i.enabled).length;

  return (
    <>
      <button type="button" className="linkish back-link" onClick={onBack}>
        ← {gameById(game).name} packs
      </button>
      <div className="form admin-pack-head">
        <label>
          Pack name
          <input value={name} maxLength={PACK_NAME_MAX} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() !== pack.name && void savePack({ name })} />
        </label>
        <label>
          Description
          <input value={about} maxLength={PACK_ABOUT_MAX} onChange={(e) => setAbout(e.target.value)} onBlur={() => about.trim() !== pack.about && void savePack({ about })} />
        </label>
      </div>
      {kinds.length > 1 && (
        <div className="admin-tabs" role="tablist" aria-label="Item kind">
          {kinds.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={k === kind} onClick={() => (setKind(k), setSearch(''))}>
              {formatOf(game, k)!.label}
            </button>
          ))}
        </div>
      )}
      <AddItems
        format={format}
        game={game}
        kind={kind}
        onAdd={async (texts) => {
          try {
            const r = await api<{ added: number; skipped: number }>('POST', `/packs/${pack.id}/items`, { kind, texts });
            onNote({ ok: true, text: `Added ${r.added}.${r.skipped ? ` ${r.skipped} already there.` : ''}` });
            const all = await api<{ items: AdminItem[] }>('GET', `/packs/${pack.id}/items`);
            recount(all.items);
            return true;
          } catch (e) {
            onNote({ ok: false, text: errorText(e) });
            return false;
          }
        }}
      />
      <label className="admin-field">
        Search{' '}
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Find a ${format.one}`} />
      </label>
      <p className="muted">
        {on} of {count.length} {format.label.toLowerCase()} on
        {format.hint ? ` · ${format.hint}` : ''}
      </p>
      {items !== null && kind === 'prompt' && on > 0 && on < ENOUGH && (
        <p>
          Only {on} {on === 1 ? 'is' : 'are'} on, so players will see the same ones again within a game or two. {ENOUGH} or more keeps it fresh.
        </p>
      )}
      {items === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <ul className="admin-items">
          {shown.map((i) => (
            <ItemRow
              key={i.id}
              item={i}
              format={format}
              game={game}
              onSaved={(next) => recount(items.map((x) => (x.id === next.id ? next : x)))}
              onDeleted={() => recount(items.filter((x) => x.id !== i.id))}
              onNote={onNote}
            />
          ))}
        </ul>
      )}
    </>
  );
}

/** Add one item part by part (e.g. a trivia question and its answers), or many plain ones, one per line. */
function AddItems({ format, game, kind, onAdd }: { format: ItemFormat; game: ContentGame; kind: ItemKind; onAdd: (texts: string[]) => Promise<boolean> }) {
  const parts = format.parts;
  const [values, setValues] = useState<string[]>([]);
  const [lines, setLines] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => (setValues([]), setLines('')), [kind]);
  const texts = parts ? [cleanItem(parts.map((_, n) => (values[n] ?? '').replace(/\|/g, '/')).join('|'))] : lines.split('\n').map(cleanItem).filter(Boolean);
  const problem = texts.length ? texts.map((t) => itemProblem(game, kind, t)).find(Boolean) : null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await onAdd(texts)) (setValues([]), setLines(''));
    setBusy(false);
  };
  const filled = parts ? parts.every((_, n) => values[n]?.trim()) : texts.length > 0;
  return (
    <form className="form admin-add" onSubmit={submit}>
      {parts ? (
        parts.map((label, n) => (
          <label key={`${kind}-${n}`}>
            {label}
            <input value={values[n] ?? ''} maxLength={ITEM_MAX} onChange={(e) => setValues((v) => Object.assign([...v], { [n]: e.target.value }))} />
          </label>
        ))
      ) : (
        <label>
          New {format.label.toLowerCase()}, one per line
          <textarea rows={3} value={lines} onChange={(e) => setLines(e.target.value)} placeholder={format.hint ?? ''} />
        </label>
      )}
      {filled && problem && <p role="alert">{problem}</p>}
      <button type="submit" className="btn" disabled={busy || !filled || !!problem}>
        Add {parts || texts.length < 2 ? `a ${format.one}` : `${texts.length} ${format.label.toLowerCase()}`}
      </button>
    </form>
  );
}

function ItemRow({ item, format, game, onSaved, onDeleted, onNote }: { item: AdminItem; format: ItemFormat; game: ContentGame; onSaved: (i: AdminItem) => void; onDeleted: () => void; onNote: (n: Note) => void }) {
  const api = useApi();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const split = (t: string) => (format.parts ? t.split('|') : [t]);
  const save = async (patch: { text?: string; enabled?: boolean }) => {
    setBusy(true);
    try {
      onSaved(await api<AdminItem>('PATCH', `/items/${item.id}`, patch));
      setDraft(null);
    } catch (e) {
      onNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const text = draft ? cleanItem(draft.map((p) => p.replace(/\|/g, '/')).join('|')) : item.text;
  const problem = draft ? itemProblem(game, item.kind, text) : null;
  const shown = format.parts ? item.text.split('|').join(' · ') : item.text;
  return (
    <li className={item.enabled ? undefined : 'off'}>
      {draft ? (
        <form
          className="admin-item-edit"
          onSubmit={(e) => {
            e.preventDefault();
            if (!problem) void save({ text });
          }}
        >
          {draft.map((v, n) => (
            <input key={n} aria-label={format.parts?.[n] ?? format.one} value={v} maxLength={ITEM_MAX} onChange={(e) => setDraft(Object.assign([...draft], { [n]: e.target.value }))} />
          ))}
          {problem && <p role="alert">{problem}</p>}
          <span className="sheet-buttons">
            <button type="button" className="btn small" onClick={() => setDraft(null)}>
              Cancel
            </button>
            <button type="submit" className="btn small" disabled={busy || !!problem}>
              Save
            </button>
          </span>
        </form>
      ) : (
        <button type="button" className="admin-item-text" aria-label={`Edit: ${shown}`} onClick={() => setDraft(split(item.text))}>
          {shown}
        </button>
      )}
      <button
        type="button"
        className="btn small"
        aria-label={`Delete: ${shown}`}
        disabled={busy}
        onClick={async () => {
          if (!confirm(`Delete “${shown}”? This can't be undone. To keep it for later, switch it off instead.`)) return;
          setBusy(true);
          try {
            await api('DELETE', `/items/${item.id}`);
            onDeleted();
          } catch (e) {
            onNote({ ok: false, text: errorText(e) });
            setBusy(false);
          }
        }}
      >
        ✕
      </button>
      <Switch label={shown} on={item.enabled} disabled={busy} onChange={(enabled) => void save({ enabled })} />
    </li>
  );
}

export function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" disabled={disabled} onClick={() => onChange(!on)}>
      <span aria-hidden="true">{on ? 'On' : 'Off'}</span>
    </button>
  );
}
