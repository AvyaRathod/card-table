'use client';
import type { GameDef } from '@cardtable/schema';
import { type AnswerMode, LAST_CARD, LAST_CARD_VARIANTS, type LastCardVariant, MIN_ANSWERS, fillBlankDef, mafiaDef, neverHaveIEverDef, truthOrDareDef, judgementDef, kaaliTeeriDef, lastCardDef, type MafiaOptions, solitaire, templates } from '@cardtable/templates';
import { type GameOpts, getPrefs, setPref } from '../profile';

export const DEFAULT_OPTS: GameOpts = { rounds: 5, decks: 1, jd: { rounds: 'taash', maxCards: 7, scoring: 'taash' } };

/** Old Last Card ids (one home card each before the variation picker) → the Last Card family. */
export const gameId = (id: string) => (['last-card', 'last-card-stack', 'last-card-draw'].includes(id) ? LAST_CARD : id);

/** A Last Card variation's def by its def id ("last-card-colour-liar"), for rooms that name it. */
export const lastCardById = (id: string | undefined) => LAST_CARD_VARIANTS.map((v) => lastCardDef(v.id)).find((d) => d.id === id);

/** Options with this device's last Last Card variation (a pref shared by the home sheet, create and pass-and-play). */
export const withVariant = (o: GameOpts): GameOpts => {
  const lc = getPrefs().lastCardVariant;
  return LAST_CARD_VARIANTS.some((v) => v.id === lc) ? { ...o, lc: lc as LastCardVariant } : o;
};

/** Last Card: pick a variation; each says in one line what it changes. Remembered on this device. */
export function VariantPicker({ value, onChange }: { value: LastCardVariant; onChange: (v: LastCardVariant) => void }) {
  return (
    <fieldset className="variants" role="radiogroup" aria-label="Variation">
      <legend>Variation</legend>
      {LAST_CARD_VARIANTS.map((v) => (
        <label key={v.id} className={`option variant${value === v.id ? ' picked' : ''}`}>
          <input
            type="radio"
            name="lc-variant"
            checked={value === v.id}
            onChange={() => {
              setPref('lastCardVariant', v.id);
              onChange(v.id);
            }}
          />
          <span>
            <strong>{v.name}</strong>
            <small>{v.adds}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The def to play: the template with the chosen options. Unknown ids fall back to Solitaire. */
export function defFor(id: string, o: GameOpts): GameDef {
  if (gameId(id) === LAST_CARD) return lastCardDef(o.lc);
  if (id === 'judgement') return judgementDef(o.jd);
  if (id === 'fill-blank') return fillBlankDef(o.fb);
  if (id === 'truth-or-dare') return truthOrDareDef(o.tod);
  if (id === 'never-have-i-ever') return neverHaveIEverDef(o.nhie);
  if (id === 'mafia') return mafiaDef(o.mafia);
  if (id === 'kaali-teeri') return kaaliTeeriDef({ decks: o.decks, rounds: o.rounds, partners: o.partners || undefined });
  const t = templates.find((x) => x.id === id) ?? solitaire;
  return t.rounds ? { ...t, rounds: o.rounds } : t;
}

/** Fill the Blank on shared cards only, and too few of them (or not loaded) to deal 3 players a hand plus a spare: Create is blocked. */
export const tooFewCards = (id: string, o: GameOpts, shared: number | null) => id === 'fill-blank' && o.fb?.answers === 'shared' && (shared ?? 0) < MIN_ANSWERS;

/**
 * The options a game has (rounds, decks, Judgement setup); renders nothing for games without any. Used by Create and
 * pass-and-play. `shared` = how many shared Fill the Blank cards the server has (null: loading or offline); only
 * Create passes it, so only online rooms offer them.
 */
export function GameOptions({ id, opts, onChange, shared }: { id: string; opts: GameOpts; onChange: (o: GameOpts) => void; shared?: number | null }) {
  const template = templates.find((t) => t.id === id);
  const { rounds, decks, jd } = opts;
  const set = (p: Partial<GameOpts>) => onChange({ ...opts, ...p });
  const setJd = (p: Partial<GameOpts['jd']>) => set({ jd: { ...jd, ...p } });
  const fb = opts.fb ?? {};
  const setFb = (p: Partial<NonNullable<GameOpts['fb']>>) => set({ fb: { ...fb, ...p } });
  return (
    <>
      {id === LAST_CARD && <VariantPicker value={opts.lc ?? 'classic'} onChange={(lc) => set({ lc })} />}
      {id === 'kaali-teeri' && (
        <fieldset className="kt-setup">
          <legend>Kaali Teeri setup</legend>
          <div className="kt-decks" role="radiogroup" aria-label="Decks">
            <label className="option">
              <input type="radio" name="decks" checked={decks === 1} onChange={() => set({ decks: 1 })} />
              <span>
                <strong>1 deck</strong> <small>4–8 players · 250 points · opening bid 125</small>
              </span>
            </label>
            <label className="option">
              <input type="radio" name="decks" checked={decks === 2} onChange={() => set({ decks: 2 })} />
              <span>
                <strong>2 decks</strong> <small>6–8 players · 500 points · opening bid 250</small>
              </span>
            </label>
          </div>
          <div className="kt-decks" role="radiogroup" aria-label="Partners the bid winner calls">
            <span className="rounds-label">
              Partners the bid winner calls
              <small>Auto: 1 with 4 players, 2 with 5–7, 3 with 8.</small>
            </span>
            {[0, 1, 2, 3].map((n) => (
              <label className="option" key={n}>
                <input type="radio" name="partners" checked={(opts.partners ?? 0) === n} onChange={() => set({ partners: n })} />
                <span>
                  <strong>{n ? `${n} partner${n > 1 ? 's' : ''}` : 'Auto'}</strong>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {template?.rounds !== undefined && (
        <div className="rounds-step" role="group" aria-label="Rounds">
          <span className="rounds-label">
            Rounds
            <small>Scores add up. You can play more at the end.</small>
          </span>
          <button type="button" className="btn small" aria-label="Fewer rounds" disabled={rounds <= 1} onClick={() => set({ rounds: rounds - 1 })}>
            −
          </button>
          <output className="rounds-n" aria-live="polite">
            {rounds}
          </output>
          <button type="button" className="btn small" aria-label="More rounds" disabled={rounds >= 50} onClick={() => set({ rounds: rounds + 1 })}>
            +
          </button>
        </div>
      )}
      {id === 'fill-blank' && (
        <fieldset className="jd-setup">
          <legend>Fill the Blank setup</legend>
          <label>
            Cards{' '}
            <select value={fb.pack ?? 'family'} onChange={(e) => setFb({ pack: e.target.value as 'family' | 'spicy' | 'nsfw' })}>
              <option value="family">Family</option>
              <option value="spicy">Spicy (adults)</option>
              <option value="nsfw">Filthy (18+): explicit and crude, adults only</option>
            </select>
          </label>
          {shared !== undefined && (
            <label>
              Answer cards{' '}
              <select value={fb.answers ?? 'pack'} onChange={(e) => setFb({ answers: e.target.value as AnswerMode })}>
                <option value="pack">Built-in pack</option>
                <option value="shared">Shared cards only{shared !== null ? ` (${shared})` : ''}</option>
                <option value="both">Built-in + shared cards</option>
              </select>
            </label>
          )}
          {tooFewCards(id, opts, shared ?? null) && <p role="alert">{shared === null ? 'Shared cards not loaded.' : `Need at least ${MIN_ANSWERS} shared cards (${shared} now).`}</p>}
          <label>
            Points to win{' '}
            <select value={fb.target ?? 7} onChange={(e) => setFb({ target: Number(e.target.value) })}>
              {[5, 7, 10].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="option">
            <input type="checkbox" checked={!!fb.vote} onChange={(e) => setFb({ vote: e.target.checked })} />
            Everyone votes (no judge)
          </label>
          <label className="option">
            <input type="checkbox" checked={!!fb.rando} onChange={(e) => setFb({ rando: e.target.checked })} />
            Add Rando (plays random cards)
          </label>
        </fieldset>
      )}
      {id === 'never-have-i-ever' && (
        <fieldset className="variants" role="radiogroup" aria-label="Statements">
          <legend>Statements</legend>
          {(
            [
              ['mild', 'Party', 'Embarrassing, silly, fine for most groups.'],
              ['spicy', 'Spicy (18+)', 'Sex, dating and hookups. Adults only.'],
            ] as const
          ).map(([m, label, about]) => (
            <label key={m} className={`option variant${(opts.nhie ?? 'mild') === m ? ' picked' : ''}`}>
              <input type="radio" name="nhie-mode" checked={(opts.nhie ?? 'mild') === m} onChange={() => set({ nhie: m })} />
              <span>
                <strong>{label}</strong>
                <small>{about}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {id === 'mafia' && <MafiaRoles value={opts.mafia ?? { mafia: 1, police: 1, doctor: 1 }} onChange={(mafia) => set({ mafia })} />}
      {id === 'truth-or-dare' && (
        <fieldset className="variants" role="radiogroup" aria-label="Mode">
          <legend>Mode (adults only)</legend>
          {(
            [
              ['couples', 'Couples', 'Flirty, with your own partner only.'],
              ['singles', 'Singles', 'Spicy: kisses, lap dances, 7 minutes in heaven. Willing players only.'],
            ] as const
          ).map(([m, label, about]) => (
            <label key={m} className={`option variant${(opts.tod ?? 'couples') === m ? ' picked' : ''}`}>
              <input type="radio" name="tod-mode" checked={(opts.tod ?? 'couples') === m} onChange={() => set({ tod: m })} />
              <span>
                <strong>{label}</strong>
                <small>{about}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {id === 'judgement' && (
        <fieldset className="jd-setup">
          <legend>Judgement setup</legend>
          <label>
            Rounds{' '}
            <select value={jd.rounds} onChange={(e) => setJd({ rounds: e.target.value as typeof jd.rounds })}>
              <option value="taash">{jd.maxCards} → 1, then a blind round (taash.in)</option>
              <option value="down">{jd.maxCards} → 1</option>
              <option value="downUp">
                {jd.maxCards} → 1 → {jd.maxCards}
              </option>
            </select>
          </label>
          <label>
            Most cards{' '}
            <select value={jd.maxCards} onChange={(e) => setJd({ maxCards: Number(e.target.value) })}>
              {Array.from({ length: 11 }, (_, i) => i + 3).map((n) => (
                <option key={n} value={n}>
                  {n}
                  {n > 7 ? ` (up to ${Math.floor(52 / n)} players)` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Scoring{' '}
            <select value={jd.scoring} onChange={(e) => setJd({ scoring: e.target.value as typeof jd.scoring })}>
              <option value="taash">Exact bid: 10, or 10 × bid from 2 up · miss: −5 / −10 / −10 × bid</option>
              <option value="tenPlusBid">Exact bid: 10 + bid · miss: 0</option>
            </select>
          </label>
        </fieldset>
      )}
    </>
  );
}

/** Mafia: how many of each special role; everyone else is a civilian. */
function MafiaRoles({ value, onChange }: { value: MafiaOptions; onChange: (v: MafiaOptions) => void }) {
  const rows = [
    ['mafia', 'Mafia', 'Kill one player each night.', 1, 6],
    ['police', 'Police', 'Suspect one player each night.', 0, 4],
    ['doctor', 'Doctors', 'Save one player each night.', 0, 4],
  ] as const;
  return (
    <fieldset className="jd-setup mafia-setup">
      <legend>Roles</legend>
      {rows.map(([k, label, about, min, max]) => (
        <div key={k} className="rounds-step" role="group" aria-label={label}>
          <span className="rounds-label">
            {label}
            <small>{about}</small>
          </span>
          <button type="button" className="btn small" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value[k] <= min} onClick={() => onChange({ ...value, [k]: value[k] - 1 })}>
            −
          </button>
          <output className="rounds-n" aria-live="polite">
            {value[k]}
          </output>
          <button type="button" className="btn small" aria-label={`More ${label.toLowerCase()}`} disabled={value[k] >= max} onClick={() => onChange({ ...value, [k]: value[k] + 1 })}>
            +
          </button>
        </div>
      ))}
      <p className="hint">Everyone else is a civilian. Rule of thumb: 1 mafia for every 4 players. Too many roles for the group? The game lowers them.</p>
    </fieldset>
  );
}
