'use client';
import { CONTENT, type ContentGame, type ItemFormat, type ItemKind, ITEM_MAX, PACK_ABOUT_MAX, PACK_NAME_MAX, SHARED_PACK, cleanItem, formatOf, gameById, itemProblem } from '@cardtable/templates';
import { type FormEvent, createContext, useContext, useEffect, useState } from 'react';
import { refreshOffGames, userApi } from '../lobby/api';
import { usePrefs } from '../profile';

/** `own` false: one of Card Table's, in a cafe's list; `enabled` then says whether that cafe's guests get it. `answers`: how many of the ones that are on are answers. */
export type AdminPack = { id: string; gameId: string; name: string; about: string; builtin: boolean; own: boolean; enabled: boolean; items: number; on: number; answers: number; updatedAt: string; updatedBy: string };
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

/** What a pack still lacks before anyone can pick it, like "3 more truths and 5 more dares"; null when it is ready. */
export function lacking(p: Pick<AdminPack, 'id' | 'gameId' | 'on' | 'answers'>): string | null {
  if (p.id === SHARED_PACK) return null;
  const game = p.gameId as ContentGame;
  const need = kindsOf(game).flatMap((k) => {
    const f = formatOf(game, k)!;
    const n = f.min - (k === 'answer' ? p.answers : p.on - p.answers);
    return n > 0 ? [`${n} more ${n === 1 ? f.one : f.label.toLowerCase()}`] : [];
  });
  return need.join(' and ') || null;
}
const plays = (p: AdminPack) => p.enabled && p.id !== SHARED_PACK && !lacking(p);

/**
 * The question-and-answer games' text: pick a game, then a pack; switch packs and items on and off, edit, add and
 * delete them. A cafe (`api`) also sees Card Table's packs, to look inside, copy, and show or hide. Every change saves straight away; games started afterwards use it (phones pick it up within a minute).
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
  const prefs = usePrefs();
  const [packs, setPacks] = useState<AdminPack[] | null>(null);
  const [game, setGame] = useState<ContentGame>(GAMES[0]!);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  useEffect(() => {
    if (own) void refreshOffGames();
    api<{ packs: AdminPack[] }>('GET', '/packs').then(
      (r) => setPacks(r.packs),
      (e) => setNote({ ok: false, text: errorText(e) }),
    );
  }, []);
  const replace = (p: AdminPack) => setPacks((all) => all?.map((x) => (x.id === p.id ? p : x)) ?? null);
  const pack = packs?.find((p) => p.id === open);
  // A cafe isn't shown games that aren't open to everyone yet.
  const away = own ? [...(prefs?.offGames ?? []), ...(prefs?.testingGames ?? [])] : [];
  const games = GAMES.filter((g) => !away.includes(g));
  const pick = (g: ContentGame) => (setGame(g), setOpen(null), setNote(null));

  return (
    <section aria-label="Content" className="pk">
      {!packs ? (
        note ? <NoteText note={note} /> : <p className="muted">Loading…</p>
      ) : (
        <>
          <label className="admin-field pk-pick">
            Game{' '}
            <select value={game} onChange={(e) => pick(games.find((g) => g === e.target.value) ?? game)}>
              {games.map((g) => (
                <option key={g} value={g}>
                  {gameById(g).name}
                </option>
              ))}
            </select>
          </label>
          <ul className="pk-games" aria-label="All question games">
            {games.map((g) => {
              const on = packs.filter((p) => p.gameId === g && plays(p)).length;
              return (
                <li key={g}>
                  <button type="button" aria-current={g === game} onClick={() => pick(g)}>
                    {gameById(g).name}
                    <small>{on ? `${on} on` : 'none on'}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="pk-main">
            <NoteText note={note} />
            {pack ? (
              pack.own ? (
                <PackEditor key={pack.id} pack={pack} cafe={own} onBack={() => (setNote(null), setOpen(null))} onPack={replace} onNote={setNote} />
              ) : (
                <PackInside key={pack.id} pack={pack} onBack={() => (setNote(null), setOpen(null))} />
              )
            ) : (
              <PackList
                key={game}
                game={game}
                cafe={own}
                packs={packs.filter((p) => p.gameId === game)}
                onOpen={(id) => (setNote(null), setOpen(id))}
                onPack={replace}
                onAdded={(p) => (setPacks([...packs, p]), setOpen(p.id))}
                onDeleted={(id) => setPacks(packs.filter((p) => p.id !== id))}
                onNote={setNote}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}

const NoteText = ({ note }: { note: Note }) =>
  note && (
    <p role={note.ok ? 'status' : 'alert'} className="toast">
      {note.text}
    </p>
  );

function PackList({
  game,
  cafe,
  packs,
  onOpen,
  onPack,
  onAdded,
  onDeleted,
  onNote,
}: {
  game: ContentGame;
  cafe?: boolean;
  packs: AdminPack[];
  onOpen: (id: string) => void;
  onPack: (p: AdminPack) => void;
  onAdded: (p: AdminPack) => void;
  onDeleted: (id: string) => void;
  onNote: (n: Note) => void;
}) {
  const api = useApi();
  /** The pack being made: what it starts from ('' = nothing). */
  const [making, setMaking] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const title = gameById(game).name;
  const who = cafe ? 'Guests' : 'Players';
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
    void run(async () => onAdded(await api<AdminPack>('POST', '/packs', { game, name, about, ...(making && { copy: making }) })));
  };
  const copy = (p: AdminPack) => (onNote(null), setMaking(p.id), setName(''), setAbout(p.about));
  const row = (p: AdminPack) => {
    const short = lacking(p);
    return (
      <li key={p.id} className={p.enabled ? undefined : 'off'}>
        <span className="admin-game">
          <strong>
            {p.name}
            {!cafe && p.builtin && <span className="badge">Built-in</span>}
          </strong>
          {p.about && <small>{p.about}</small>}
          <small>
            {p.on === p.items ? `${p.items} in it` : `${p.on} of ${p.items} on`}
            {!p.enabled && ` · ${who} don’t see it`}
          </small>
          {short && p.enabled && (
            <small className="pk-short">
              Not ready: add {short}, then {who.toLowerCase()} can pick it.
            </small>
          )}
        </span>
        <span className="pc-buttons">
          <button type="button" className="btn small" aria-label={`${p.own ? 'Edit' : 'See inside'} ${p.name}`} onClick={() => onOpen(p.id)}>
            {p.own ? 'Edit' : 'See inside'}
          </button>
          {p.id !== SHARED_PACK && (
            <button type="button" className="btn small" aria-label={`Copy ${p.name}`} onClick={() => copy(p)}>
              Copy
            </button>
          )}
          {p.own && !p.builtin && (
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
              Delete
            </button>
          )}
        </span>
        <Switch
          label={p.name}
          on={p.enabled}
          disabled={busy}
          onChange={(enabled) =>
            void run(async () => {
              onPack(await api<AdminPack>('PATCH', `/packs/${p.id}`, { enabled }));
              onNote({ ok: true, text: `${p.name} is ${enabled ? 'on' : 'off'}.${enabled ? '' : ` ${who} can’t pick it.`}` });
            })
          }
        />
      </li>
    );
  };
  const mine = packs.filter((p) => p.own);
  const theirs = packs.filter((p) => !p.own);
  return (
    <>
      <div className="pk-head">
        <h3>{title}</h3>
        {making === null && (
          <button type="button" className="btn primary-btn" onClick={() => (setMaking(''), setName(''), setAbout(''))}>
            New pack
          </button>
        )}
      </div>
      {!packs.some(plays) && <p className="pc-warn">No pack is on and ready, so nobody can start {title}. Switch one on, or make a new one.</p>}
      {making !== null && (
        <form className="form admin-add" onSubmit={add}>
          <h4>New {title} pack</h4>
          <label>
            Name
            <input autoFocus value={name} maxLength={PACK_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder={cafe ? 'e.g. Quiz night' : 'e.g. Friends'} />
          </label>
          <label>
            Description (optional)
            <input value={about} maxLength={PACK_ABOUT_MAX} onChange={(e) => setAbout(e.target.value)} placeholder={`One line ${who.toLowerCase()} see when picking it`} />
          </label>
          <label>
            Start with
            <select value={making} onChange={(e) => setMaking(e.target.value)}>
              <option value="">Nothing: I’ll write my own</option>
              {packs
                .filter((p) => p.id !== SHARED_PACK && p.on > 0)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    A copy of {p.name} ({p.on})
                  </option>
                ))}
            </select>
          </label>
          <span className="sheet-buttons">
            <button type="button" className="btn" onClick={() => setMaking(null)}>
              Cancel
            </button>
            <button type="submit" className="btn primary-btn" disabled={busy || !name.trim()}>
              Create pack
            </button>
          </span>
        </form>
      )}
      {cafe && <h4>Your own packs</h4>}
      {cafe && !mine.length && <p className="muted">None for {title} yet. Tap New pack to write one, or Copy on a pack below to start from it.</p>}
      {mine.length > 0 && (
        <ul className="admin-games" aria-label={cafe ? 'Your own packs' : 'Packs'}>
          {mine.map(row)}
        </ul>
      )}
      {theirs.length > 0 && (
        <>
          <h4>Card Table’s packs</h4>
          <ul className="admin-games" aria-label="Card Table’s packs">
            {theirs.map(row)}
          </ul>
        </>
      )}
    </>
  );
}

/** One of Card Table's packs, to read. */
function PackInside({ pack, onBack }: { pack: AdminPack; onBack: () => void }) {
  const api = useApi();
  const game = pack.gameId as ContentGame;
  const [items, setItems] = useState<AdminItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ items: AdminItem[] }>('GET', `/packs/${pack.id}/items`).then(
      (r) => setItems(r.items.filter((i) => i.enabled)),
      (e) => setError(errorText(e)),
    );
  }, [pack.id]);
  return (
    <>
      <button type="button" className="linkish back-link" onClick={onBack}>
        ← {gameById(game).name} packs
      </button>
      <h3>{pack.name}</h3>
      <p className="muted">Card Table’s own pack. To change it, go back and make a copy.</p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <p className="muted">Loading…</p>
      ) : (
        kindsOf(game).map((k) => {
          const f = formatOf(game, k)!;
          const some = items.filter((i) => i.kind === k);
          return (
            <section key={k}>
              <h4>
                {some.length} {f.label.toLowerCase()}
              </h4>
              <ul className="pk-inside" aria-label={f.label}>
                {some.map((i) => (
                  <li key={i.id}>{i.text.split('|').join(' · ')}</li>
                ))}
              </ul>
            </section>
          );
        })
      )}
    </>
  );
}

/** Fewer than this and a pack soon repeats: a game goes through 10 or so. */
const ENOUGH = 20;

function PackEditor({ pack, cafe, onBack, onPack, onNote }: { pack: AdminPack; cafe?: boolean; onBack: () => void; onPack: (p: AdminPack) => void; onNote: (n: Note) => void }) {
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
  const recount = (next: AdminItem[]) => (setItems(next), onPack({ ...pack, items: next.length, on: next.filter((i) => i.enabled).length, answers: next.filter((i) => i.enabled && i.kind === 'answer').length }));
  const short = lacking(pack);
  const who = cafe ? 'guests' : 'players';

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
      {items && pack.id !== SHARED_PACK && (short ? <p className="pc-warn">Add {short}, then {who} can pick this pack.</p> : <p className="pk-ready">✓ Ready: {who} {pack.enabled ? 'can pick this pack' : 'can pick this pack once you switch it on'}.</p>)}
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
      <div className="pk-cols">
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
      <div>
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
      </div>
      </div>
    </>
  );
}

/** Lines as typed, or rows copied from a spreadsheet: its columns arrive with tabs between them. */
const rowsOf = (text: string) => text.split('\n').map((l) => cleanItem(l.replace(/\t/g, '|'))).filter(Boolean);

/** Add one item part by part (e.g. a trivia question and its answers), or many at once, one per line. */
function AddItems({ format, game, kind, onAdd }: { format: ItemFormat; game: ContentGame; kind: ItemKind; onAdd: (texts: string[]) => Promise<boolean> }) {
  const [many, setMany] = useState(false);
  const parts = many ? undefined : format.parts;
  const [values, setValues] = useState<string[]>([]);
  const [lines, setLines] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => (setValues([]), setLines(''), setMany(false)), [kind]);
  const texts = parts ? [cleanItem(parts.map((_, n) => (values[n] ?? '').replace(/\|/g, '/')).join('|'))] : format.parts ? rowsOf(lines) : lines.split('\n').map(cleanItem).filter(Boolean);
  const problems = texts.map((t) => itemProblem(game, kind, t));
  const bad = problems.findIndex(Boolean);
  const problem = bad < 0 ? null : texts.length > 1 ? `Line ${bad + 1}, “${texts[bad]!.slice(0, 40)}”: ${problems[bad]}` : problems[bad]!;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    if (await onAdd(texts)) (setValues([]), setLines(''));
    setBusy(false);
  };
  const filled = parts ? parts.every((_, n) => values[n]?.trim()) : texts.length > 0;
  return (
    <form className="form admin-add" onSubmit={submit}>
      <h4>Add {format.label.toLowerCase()}</h4>
      {format.parts && (
        <div className="admin-periods" role="group" aria-label="How to add">
          <button type="button" aria-pressed={!many} onClick={() => setMany(false)}>
            One at a time
          </button>
          <button type="button" aria-pressed={many} onClick={() => setMany(true)}>
            Paste a list
          </button>
        </div>
      )}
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
          {format.parts && <small className="muted">Copy rows from a spreadsheet with these columns: {format.parts.join(', ')}. Or type them with | between.</small>}
          <textarea rows={8} value={lines} onChange={(e) => setLines(e.target.value)} placeholder={format.parts ? format.parts.join(' | ') : (format.hint ?? '')} />
        </label>
      )}
      {filled && problem && <p role="alert">{problem}</p>}
      <button type="submit" className="btn primary-btn" disabled={busy || !filled || !!problem}>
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
