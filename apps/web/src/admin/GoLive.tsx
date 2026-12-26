'use client';
import { ALL_GAMES, type GameId } from '@cardtable/templates';
import { useEffect, useState } from 'react';
import { playersText } from '../home/catalog';
import { GameArt } from '../home/Home';
import { type GameChecks, type GameSetting, type Stage, adminApi } from '../lobby/api';
import { checksFor } from './checklist';

const STAGE_TEXT: Record<Stage, string> = { live: 'Live', testing: 'Testing', off: 'Off' };
const EMPTY = { done: [] as string[], note: '' };

/** Every game with its testing checklist. A tick saves straight away; a game can be rolled out from here once all of its checks are ticked. */
export function GoLive({ settings, busy, onLive }: { settings: Record<string, GameSetting>; busy: boolean; onLive: (id: GameId, name: string) => void }) {
  const [rows, setRows] = useState<Record<string, { done: string[]; note: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    adminApi<{ checklists: GameChecks[] }>('GET', '/checklists').then((r) => setRows(Object.fromEntries(r.checklists.map((c) => [c.gameId, c]))), (e: Error) => setError(`The checklists did not load: ${e.message}`));
  }, []);
  if (!rows) return error ? <p role="alert">{error}</p> : <p className="muted">Loading…</p>;

  const mark = (id: string, item: string, done: boolean) =>
    setRows((all) => {
      const row = all![id] ?? EMPTY;
      const rest = row.done.filter((x) => x !== item);
      return { ...all, [id]: { ...row, done: done ? [...rest, item] : rest } };
    });
  const tick = async (id: string, name: string, item: string, done: boolean) => {
    setError(null);
    mark(id, item, done);
    try {
      await adminApi('PUT', `/checklists/${id}`, { item, done });
    } catch (e) {
      mark(id, item, !done);
      setError(`${name}: that tick was not saved. ${(e as Error).message}`);
    }
  };
  const saveNote = async (id: string, note: string) => {
    await adminApi('PUT', `/checklists/${id}`, { note });
    setRows((all) => ({ ...all, [id]: { ...(all![id] ?? EMPTY), note } }));
  };

  const games = ALL_GAMES.map((g) => {
    const checks = checksFor(g);
    const row = rows[g.id] ?? EMPTY;
    return { g, checks, row, left: checks.filter((c) => !row.done.includes(c.id)).length, stage: settings[g.id]?.stage ?? 'live' };
  });
  return (
    <>
      <p className="lead">Play each game with friends and tick what worked. When every check is ticked, the game can go live.</p>
      <p>
        <strong>
          {games.filter((x) => !x.left).length} of {games.length} games fully tested
        </strong>
      </p>
      {error && <p role="alert">{error}</p>}
      <ul className="admin-games admin-checks">
        {games.map(({ g, checks, row, left, stage }) => (
          <li key={g.id}>
            <details>
              <summary>
                <GameArt id={g.id} />
                <span className="admin-game">
                  <strong>{g.name}</strong>
                  <small>
                    {playersText(g.def)} · {STAGE_TEXT[stage]}
                  </small>
                </span>
                <span className={`admin-count${left ? '' : ' all'}`}>{left ? `${checks.length - left} of ${checks.length}` : 'Tested ✓'}</span>
              </summary>
              <ul aria-label={`${g.name} checks`}>
                {checks.map((c) => (
                  <li key={c.id}>
                    <label>
                      <input type="checkbox" checked={row.done.includes(c.id)} onChange={(e) => void tick(g.id, g.name, c.id, e.target.checked)} />
                      {c.text}
                    </label>
                  </li>
                ))}
              </ul>
              <Note saved={row.note} onSave={(note) => saveNote(g.id, note)} />
              {stage === 'live' ? (
                <p className="muted">Everyone can already play this game. To hide it while you test, set it to Testing in the Games tab.</p>
              ) : (
                <>
                  <button type="button" className="btn primary-btn" disabled={left > 0 || busy} onClick={() => onLive(g.id, g.name)}>
                    Go live with {g.name}
                  </button>
                  {left > 0 && <p className="muted">{left === 1 ? '1 check' : `${left} checks`} left before it can go live.</p>}
                </>
              )}
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}

function Note({ saved, onSave }: { saved: string; onSave: (note: string) => Promise<void> }) {
  const [note, setNote] = useState(saved);
  const [state, setState] = useState<'saving' | 'saved' | { error: string } | null>(null);
  const save = () => {
    setState('saving');
    onSave(note).then(() => setState('saved'), (e: Error) => setState({ error: e.message }));
  };
  return (
    <div className="admin-note">
      <label>
        Problems found
        <textarea rows={3} maxLength={2000} value={note} disabled={state === 'saving'} onChange={(e) => (setNote(e.target.value), setState(null))} />
      </label>
      {note !== saved && (
        <button type="button" className="btn small" disabled={state === 'saving'} onClick={save}>
          Save note
        </button>
      )}
      {state === 'saved' && <span role="status">Note saved</span>}
      {state && typeof state === 'object' && <p role="alert">The note was not saved: {state.error}</p>}
    </div>
  );
}
