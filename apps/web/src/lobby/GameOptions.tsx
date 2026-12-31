'use client';
/** Each game's setup controls (registered per game in games/registry.tsx). */
import { type Game, type GameId, LAST_CARD, LAST_CARD_VARIANTS, MIN_ANSWERS, type OptionsOf, SOLITAIRE_LEVELS, type SolitaireLevel, gameById, packChoice, packsFor } from '@cardtable/templates';
import type { ReactNode } from 'react';
import { setLastVariant } from './config';
import { useContent } from './content';

/** What a game's options UI gets. `shared` = shared Fill the Blank cards on the server (null: loading/offline); only Create passes it. */
export type OptionsProps<O> = { value: O; onChange: (o: O) => void; shared?: number | null };

/** Fill the Blank on shared cards only, and too few of them (or not loaded) to deal 3 players a hand plus a spare. */
export const fillBlankBlocked = (o: OptionsOf<'fill-blank'>, shared: number | null) =>
  o.answers !== 'shared' || (shared ?? 0) >= MIN_ANSWERS ? null : shared === null ? 'Shared cards not loaded.' : `Need at least ${MIN_ANSWERS} shared cards (${shared} now).`;

export function LastCardOptions({ value, onChange }: OptionsProps<OptionsOf<typeof LAST_CARD>>) {
  const game = gameById(LAST_CARD);
  return <VariantPicker game={game} value={value.variant} onChange={(id) => onChange({ variant: LAST_CARD_VARIANTS.find((v) => v.id === id)?.id ?? value.variant })} />;
}

/**
 * The pack a question-and-answer game plays: the built-in ones and those added in /admin (as last loaded on this
 * phone). Hidden when there's only the one pack and it's the one picked.
 */
export function PackPicker({ game, value, onChange }: { game: Game<GameId>; value: Record<string, unknown>; onChange: (o: Record<string, unknown>) => void }) {
  const packs = packsFor(game.id, useContent());
  const parsed = game.parseOptions(value);
  const asked = parsed.ok ? (game.packOf(parsed.options) ?? '') : '';
  // As the game itself does: nothing picked and the usual pack is off, so the first one plays.
  const current = value.pack === undefined && !packs.some((p) => p.id === asked) ? (packs[0]?.id ?? '') : asked;
  if (packs.length === 1 && packs[0]!.id === current) return null;
  const pictures = game.id === 'imposter' ? (id: string) => <span className="mode-emoji">{IMPOSTER_PACK_ART[id] ?? '🃏'}</span> : undefined;
  return <Modes legend="Pack" name={`${game.id}-pack`} value={current} onChange={(id) => onChange({ ...value, ...packChoice(id) })} modes={packs.map((p) => [p.id, p.name, p.about] as const)} art={pictures} />;
}

/** The step after the settings, for games registered with `packsNext`: which words to play with. */
export const PackStep = ({ onBack, ...p }: Parameters<typeof PackPicker>[0] & { onBack: () => void }) => (
  <>
    <button type="button" className="back-link" onClick={onBack}>
      ← Settings
    </button>
    <h1>Pick your words</h1>
    <PackPicker {...p} />
  </>
);

/** A game's variations (from its registration); each says in one line what it changes. The pick is remembered on this device. */
export function VariantPicker({ game, value, onChange }: { game: Game<GameId>; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="variants" role="radiogroup" aria-label="Variation">
      <legend>Variation</legend>
      {game.variants.map((v) => (
        <label key={v.id} className={`option variant${value === v.id ? ' picked' : ''}`}>
          <input
            type="radio"
            name={`${game.id}-variant`}
            checked={value === v.id}
            onChange={() => {
              setLastVariant(game.id, v.id);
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

const IMPOSTER_PACK_ART: Record<string, string> = { 'imposter-mixed': '🎁', 'imposter-nature': '🦁', 'imposter-food': '🍕', 'imposter-daily': '⏰' };

/** A radio list of modes, each with a one-line description; with `art`, tiles with a picture. */
function Modes<M extends string>({ legend, name, value, onChange, modes, art }: { art?: ((m: M) => ReactNode) | undefined; legend: string; name: string; value: M; onChange: (m: M) => void; modes: readonly (readonly [M, string, string])[] }) {
  return (
    <fieldset className={`variants${art ? ' mode-tiles' : ''}`} role="radiogroup" aria-label={legend.replace(/ \(.*/, '')}>
      <legend>{legend}</legend>
      {modes.map(([m, label, about]) => (
        <label key={m} className={`option variant${value === m ? ' picked' : ''}`}>
          <input type="radio" name={name} checked={value === m} onChange={() => onChange(m)} />
          {art && (
            <span className="mode-art" aria-hidden="true">
              {art(m)}
            </span>
          )}
          <span>
            <strong>{label}</strong>
            {about && <small>{about}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** A − n + stepper. */
function Stepper({ label, about, value, min, max, onChange, noun, show }: { /** What to print for the value. */ show?: string; label: string; about: string; value: number; min: number; max: number; onChange: (n: number) => void; noun: string }) {
  return (
    <div className="rounds-step" role="group" aria-label={label}>
      <span className="rounds-label">
        {label}
        <small>{about}</small>
      </span>
      <button type="button" className="btn small" aria-label={`Fewer ${noun}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <output className="rounds-n" aria-live="polite">
        {show ?? value}
      </output>
      <button type="button" className="btn small" aria-label={`More ${noun}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

export const ScatOptions = ({ value, onChange }: OptionsProps<OptionsOf<'scat'>>) => (
  <Stepper label="Lives" about="The lowest hand each round loses one. Last player left wins." noun="lives" value={value.lives} min={1} max={5} onChange={(lives) => onChange({ lives })} />
);

export function KaaliTeeriOptions({ value, onChange }: OptionsProps<OptionsOf<'kaali-teeri'>>) {
  const set = (p: Partial<OptionsOf<'kaali-teeri'>>) => onChange({ ...value, ...p });
  return (
    <>
      <fieldset className="kt-setup">
        <legend>Kaali Teeri setup</legend>
        <div className="kt-decks" role="radiogroup" aria-label="Decks">
          <label className="option">
            <input type="radio" name="decks" checked={value.decks === 1} onChange={() => set({ decks: 1 })} />
            <span>
              <strong>1 deck</strong> <small>4–8 players · 250 points · opening bid 125</small>
            </span>
          </label>
          <label className="option">
            <input type="radio" name="decks" checked={value.decks === 2} onChange={() => set({ decks: 2 })} />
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
              <input type="radio" name="partners" checked={value.partners === n} onChange={() => set({ partners: n })} />
              <span>
                <strong>{n ? `${n} partner${n > 1 ? 's' : ''}` : 'Auto'}</strong>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Stepper label="Rounds" about="Scores add up. You can play more at the end." noun="rounds" value={value.rounds} min={1} max={50} onChange={(rounds) => set({ rounds })} />
    </>
  );
}

export function HeartsOptions({ value, onChange }: OptionsProps<OptionsOf<'hearts'>>) {
  return (
    <Modes
      legend="Game ends at"
      name="hearts-target"
      value={String(value.target)}
      onChange={(t) => onChange({ target: t === '50' ? 50 : 100 })}
      modes={[
        ['100', '−100 points', 'The classic. About 6–10 rounds.'],
        ['50', '−50 points', 'A shorter game.'],
      ]}
    />
  );
}

/** Cabo: cards each (you look at half) and whether the app keeps showing what you have seen. */
export function CaboOptions({ value, onChange }: OptionsProps<OptionsOf<'cabo'>>) {
  return (
    <>
      <Modes
        legend="Cards each"
        name="cabo-cards"
        value={String(value.cards)}
        onChange={(n) => onChange({ ...value, cards: n === '6' ? 6 : 4 })}
        modes={[
          ['4', '4 cards', 'The classic. You look at 2.'],
          ['6', '6 cards', 'You look at 3. More to remember, great for 2 players.'],
        ]}
      />
      <Modes
        legend="Memory"
        name="cabo-memory"
        value={value.easy ? 'easy' : 'classic'}
        onChange={(m) => onChange({ ...value, easy: m === 'easy' })}
        modes={[
          ['classic', 'Classic', 'Cards you look at turn back down. Remember them!'],
          ['easy', 'Easy', 'Cards you have seen stay face up for you. Good for learning.'],
        ]}
      />
    </>
  );
}

export function SpadesOptions({ value, onChange }: OptionsProps<OptionsOf<'spades'>>) {
  return (
    <Modes
      legend="Game to"
      name="spades-target"
      value={String(value.target)}
      onChange={(t) => onChange({ target: t === '300' ? 300 : 500 })}
      modes={[
        ['500', '500 points', 'The classic.'],
        ['300', '300 points', 'A shorter game.'],
      ]}
    />
  );
}

export function JudgementOptions({ value: jd, onChange }: OptionsProps<OptionsOf<'judgement'>>) {
  const set = (p: Partial<OptionsOf<'judgement'>>) => onChange({ ...jd, ...p });
  return (
    <fieldset className="jd-setup">
      <legend>Judgement setup</legend>
      <label>
        Rounds{' '}
        <select value={jd.rounds} onChange={(e) => set({ rounds: e.target.value === 'down' ? 'down' : e.target.value === 'downUp' ? 'downUp' : 'taash' })}>
          <option value="taash">{jd.maxCards} → 1, then a blind round (taash.in)</option>
          <option value="down">{jd.maxCards} → 1</option>
          <option value="downUp">
            {jd.maxCards} → 1 → {jd.maxCards}
          </option>
        </select>
      </label>
      <label>
        Most cards{' '}
        <select value={jd.maxCards} onChange={(e) => set({ maxCards: Number(e.target.value) })}>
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
        <select value={jd.scoring} onChange={(e) => set({ scoring: e.target.value === 'tenPlusBid' ? 'tenPlusBid' : 'taash' })}>
          <option value="taash">Exact bid: 10, or 10 × bid from 2 up · miss: −5 / −10 / −10 × bid</option>
          <option value="tenPlusBid">Exact bid: 10 + bid · miss: 0</option>
        </select>
      </label>
    </fieldset>
  );
}

export function FillBlankOptions({ value: fb, onChange, shared }: OptionsProps<OptionsOf<'fill-blank'>>) {
  const set = (p: Partial<OptionsOf<'fill-blank'>>) => onChange({ ...fb, ...p });
  const problem = fillBlankBlocked(fb, shared ?? null);
  return (
    <fieldset className="jd-setup">
      <legend>Fill the Blank setup</legend>
      {shared !== undefined && (
        <label>
          Answer cards{' '}
          <select value={fb.answers} onChange={(e) => set({ answers: e.target.value === 'shared' ? 'shared' : e.target.value === 'both' ? 'both' : 'pack' })}>
            <option value="pack">Built-in pack</option>
            <option value="shared">Shared cards only{shared !== null ? ` (${shared})` : ''}</option>
            <option value="both">Built-in + shared cards</option>
          </select>
        </label>
      )}
      {shared !== undefined && problem && <p role="alert">{problem}</p>}
      <label>
        Points to win{' '}
        <select value={fb.target} onChange={(e) => set({ target: Number(e.target.value) })}>
          {[5, 7, 10].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label className="option">
        <input type="checkbox" checked={fb.vote} onChange={(e) => set({ vote: e.target.checked })} />
        Everyone votes (no judge)
      </label>
      <label className="option">
        <input type="checkbox" checked={fb.rando} onChange={(e) => set({ rando: e.target.checked })} />
        Add Rando (plays random cards)
      </label>
    </fieldset>
  );
}

const CLOCKS = [90, 180, 360] as const;
export function ImposterOptions({ value, onChange }: OptionsProps<OptionsOf<'imposter'>>) {
  const set = (o: Partial<OptionsOf<'imposter'>>) => onChange({ ...value, ...o });
  const clock = CLOCKS.indexOf(value.seconds);
  return (
    <div className="st-setup">
      <Modes
        legend="Game mode"
        name="imposter-mode"
        value={value.white ? 'white' : 'classic'}
        onChange={(m) => set(m === 'white' ? { white: 1, imposters: 0 } : { white: 0, imposters: 1 })}
        modes={[
          ['classic', 'Classic', 'The Imposter gets only a hint.'],
          ['white', 'Mr. White', 'No word, no hint. Pure bluff.'],
        ]}
        art={(m) => <img src={`/imposter/${m === 'white' ? 'white' : 'imposter'}.svg`} width={300} height={340} alt="" />}
      />
      <fieldset>
        <legend>Game settings</legend>
        <Stepper label="Imposters" about={value.white ? 'Added on top, for bigger groups.' : 'They don’t get the word.'} noun="imposters" value={value.imposters} min={value.white ? 0 : 1} max={6} onChange={(imposters) => set({ imposters })} />
        {value.white > 0 && <Stepper label="Mr. White" about="Can win by guessing the word." noun="Mr. White" value={value.white} min={1} max={3} onChange={(white) => set({ white })} />}
        {value.imposters > 0 && (
          <label className="rounds-step hint-switch">
            <span className="rounds-label">
              Hint for Imposters
              <small>A loose clue about the word.</small>
            </span>
            <input type="checkbox" role="switch" checked={value.hints} onChange={(e) => set({ hints: e.target.checked })} />
          </label>
        )}
        <Stepper label="Rounds" about="A new word each round." noun="rounds" value={value.rounds} min={1} max={10} onChange={(rounds) => set({ rounds })} />
        <Stepper label="Discussion" about="Time for clues and arguing, each vote." noun="minutes" value={clock} min={0} max={CLOCKS.length - 1} onChange={(i) => set({ seconds: CLOCKS[i]! })} show={['1½ min', '3 min', '6 min'][clock]!} />
      </fieldset>
      <p className="hint">Too many hidden players for the group? The game lowers them.</p>
    </div>
  );
}

export function LobbyistOptions({ value, onChange }: OptionsProps<OptionsOf<'the-lobbyist'>>) {
  return (
    <fieldset className="st-setup">
      <legend>Game settings</legend>
      <Stepper label="Rounds" about="One question and one Lobbyist a round." noun="rounds" value={value.rounds} min={1} max={20} onChange={(rounds) => onChange({ ...value, rounds })} />
      <Stepper label="Debate minutes" about="Per round. The host can end it early." noun="minutes" value={value.minutes} min={1} max={5} onChange={(minutes) => onChange({ ...value, minutes })} />
    </fieldset>
  );
}

/** Mafia: how many of each special role; everyone else is a civilian. */
export function MafiaRoles({ value, onChange }: OptionsProps<OptionsOf<'mafia'>>) {
  const rows = [
    ['mafia', 'Mafia', 'Kill one player each night.', 1, 6],
    ['police', 'Police', 'Suspect one player each night.', 0, 4],
    ['doctor', 'Doctors', 'Save one player each night.', 0, 4],
  ] as const;
  return (
    <fieldset className="jd-setup mafia-setup st-setup">
      <legend>Roles</legend>
      {rows.map(([k, label, about, min, max]) => (
        <Stepper key={k} label={label} about={about} noun={label.toLowerCase()} value={value[k]} min={min} max={max} onChange={(n) => onChange({ ...value, [k]: n })} />
      ))}
      <p className="hint">Everyone else is a civilian. Rule of thumb: 1 mafia for every 4 players. Too many roles for the group? The game lowers them.</p>
    </fieldset>
  );
}

export function ForeheadOptions({ value, onChange }: OptionsProps<OptionsOf<'forehead'>>) {
  return (
    <>
      <Stepper label="Turns each" about="How many times everyone guesses." noun="turns" value={value.rounds} min={1} max={5} onChange={(rounds) => onChange({ ...value, rounds })} />
      <Modes
        legend="Turn length"
        name="forehead-timer"
        value={value.timer}
        onChange={(timer) => onChange({ ...value, timer })}
        modes={[
          ['short', '30 seconds', 'Quick and frantic.'],
          ['normal', '60 seconds', 'The classic.'],
          ['long', '90 seconds', 'Time for harder clues.'],
        ]}
      />
    </>
  );
}

/** Charades and Secret Word: same options; `verb` = what the player up does. */
function teamWordOptions(verb: string, name: string) {
  return function TeamWordOptions({ value, onChange }: OptionsProps<OptionsOf<'charades'>>) {
    return <TeamWord verb={verb} name={name} value={value} onChange={onChange} />;
  };
}
export const CharadesOptions = teamWordOptions('acts', 'charades-timer');
export const SecretWordOptions = teamWordOptions('describes', 'secret-word-timer');

function TeamWord({ value, onChange, verb, name, timerOnly }: OptionsProps<OptionsOf<'charades'>> & { verb: string; name: string; timerOnly?: true }) {
  return (
    <>
      {!timerOnly && <Stepper label="Turns each" about={`How many times everyone ${verb}.`} noun="turns" value={value.rounds} min={1} max={5} onChange={(rounds) => onChange({ ...value, rounds })} />}
      <Modes
        legend="Turn length"
        name={name}
        value={value.timer}
        onChange={(timer) => onChange({ ...value, timer })}
        modes={[
          ['short', '45 seconds', 'Quick and frantic.'],
          ['normal', '60 seconds', 'The classic.'],
          ['long', '90 seconds', 'Time for harder words.'],
        ]}
      />
    </>
  );
}

export function FishbowlOptions({ value, onChange }: OptionsProps<OptionsOf<'fishbowl'>>) {
  return (
    <>
      <Stepper label="Words each" about="How many words go in the bowl per player." noun="words" value={value.words} min={2} max={8} onChange={(words) => onChange({ ...value, words })} />
      <TeamWord verb="plays" name="fishbowl-timer" value={{ rounds: 1, timer: value.timer }} onChange={(v) => onChange({ ...value, timer: v.timer })} timerOnly />
    </>
  );
}

export function DrawGuessOptions({ value, onChange }: OptionsProps<OptionsOf<'draw-guess'>>) {
  return (
    <>
      <Stepper label="Turns each" about="How many times everyone draws." noun="turns" value={value.rounds} min={1} max={3} onChange={(rounds) => onChange({ ...value, rounds })} />
      <Modes
        legend="Turn length"
        name="draw-timer"
        value={value.timer}
        onChange={(timer) => onChange({ ...value, timer })}
        modes={[
          ['short', '60 seconds', 'Quick sketches.'],
          ['normal', '80 seconds', 'The classic.'],
          ['long', '2 minutes', 'Time for detail.'],
        ]}
      />
    </>
  );
}

export function NameplaceOptions({ value, onChange }: OptionsProps<OptionsOf<'name-place-animal-thing'>>) {
  return (
    <>
      <Stepper label="Rounds" about="One letter a round." noun="rounds" value={value.rounds} min={3} max={15} onChange={(rounds) => onChange({ ...value, rounds })} />
      <Modes
        legend="Writing time"
        name="npat-timer"
        value={value.timer}
        onChange={(timer) => onChange({ ...value, timer })}
        modes={[
          ['short', '60 seconds', 'Fast and frantic.'],
          ['normal', '90 seconds', 'The usual.'],
          ['long', '2 minutes', 'Time to think.'],
        ]}
      />
    </>
  );
}

export function HotSeatOptions({ value, onChange }: OptionsProps<OptionsOf<'hot-seat'>>) {
  return <Stepper label="Turns each" about="How many times everyone takes the hot seat." noun="turns" value={value.rounds} min={1} max={5} onChange={(rounds) => onChange({ rounds })} />;
}

export function TwoTruthsOptions({ value, onChange }: OptionsProps<OptionsOf<'two-truths'>>) {
  return (
    <Modes
      legend="Writing time"
      name="two-truths-timer"
      value={value.timer}
      onChange={(timer) => onChange({ timer })}
      modes={[
        ['short', '2 minutes', 'Quick thinkers.'],
        ['normal', '3 minutes', 'Time for a good lie.'],
        ['long', '5 minutes', 'No rush.'],
      ]}
    />
  );
}

export function TriviaOptions({ value, onChange }: OptionsProps<OptionsOf<'trivia'>>) {
  return (
    <>
      <Stepper label="Questions" about="How many questions in the game." noun="questions" value={value.rounds} min={5} max={30} onChange={(rounds) => onChange({ ...value, rounds })} />
      <Modes
        legend="Answer time"
        name="trivia-timer"
        value={value.timer}
        onChange={(timer) => onChange({ ...value, timer })}
        modes={[
          ['short', '10 seconds', 'Fastest fingers.'],
          ['normal', '20 seconds', 'Time to think.'],
          ['long', '30 seconds', 'Relaxed.'],
        ]}
      />
    </>
  );
}

export function HousieOptions({ value, onChange }: OptionsProps<OptionsOf<'housie'>>) {
  return (
    <Modes
      legend="Game"
      name="housie-variant"
      value={value.variant}
      onChange={(variant) => onChange({ variant })}
      modes={[
        ['housie', 'Housie (90 balls)', 'Tickets of 15 numbers. Lines, corners and three full houses.'],
        ['bingo', 'Bingo (75 balls)', '5×5 cards with a free centre. Any row, column or diagonal is a Bingo.'],
      ]}
    />
  );
}

export function MostLikelyToOptions({ value, onChange }: OptionsProps<OptionsOf<'most-likely-to'>>) {
  return <Stepper label="Rounds" about="One prompt a round. Most rounds won wins." noun="rounds" value={value.rounds} min={3} max={30} onChange={(rounds) => onChange({ rounds })} />;
}

export function SolitaireOptions({ value, onChange }: OptionsProps<OptionsOf<'klondike'>>) {
  const levels = Object.entries(SOLITAIRE_LEVELS) as [SolitaireLevel, (typeof SOLITAIRE_LEVELS)[SolitaireLevel]][];
  return (
    <Modes
      legend="Level"
      name="solitaire-level"
      value={value.level}
      onChange={(l) => onChange({ level: levels.find(([k]) => k === l)?.[0] ?? 'easy' })}
      modes={levels.map(([k, l]) => [k, l.name, l.about])}
    />
  );
}

const Wins = ({ value, onChange }: { value: number; onChange: (wins: number) => void }) => (
  <Stepper label="Play to" about="Rounds to win the game." noun="wins" value={value} min={1} max={5} onChange={onChange} />
);
export const FourOptions = ({ value, onChange }: OptionsProps<OptionsOf<'four-in-a-row'>>) => <Wins value={value.wins} onChange={(wins) => onChange({ wins })} />;
export function ReversiOptions({ value, onChange }: OptionsProps<OptionsOf<'reversi'>>) {
  return (
    <Modes
      legend="Start"
      name="reversi-start"
      value={value.start}
      onChange={(start) => onChange({ start })}
      modes={[
        ['standard', 'Standard', 'Two discs each are already in the middle.'],
        ['london', 'The old London way', 'An empty board. Take turns filling the four middle squares, with 32 discs each.'],
      ]}
    />
  );
}
export const WhoIsItOptions = ({ value, onChange }: OptionsProps<OptionsOf<'who-is-it'>>) => <Wins value={value.wins} onChange={(wins) => onChange({ wins })} />;

export function SameSameOptions({ value, onChange }: OptionsProps<OptionsOf<'same-same'>>) {
  return (
    <Modes
      legend="Length"
      name="same-same-length"
      value={value.length}
      onChange={(length) => onChange({ length })}
      modes={[
        ['short', 'Short', 'Play for 20 cards. A few minutes.'],
        ['full', 'Full', 'Play for the whole pack of 57 cards.'],
      ]}
    />
  );
}

export const BaghChalOptions = ({ value, onChange }: OptionsProps<OptionsOf<'bagh-chal'>>) => (
  <Modes
    legend="Games"
    name="bagh-games"
    value={value.games === 1 ? 'one' : 'two'}
    onChange={(m) => onChange({ games: m === 'one' ? 1 : 2 })}
    modes={[
      ['two', 'Two games, swap sides', 'Whoever’s tigers eat more goats wins.'],
      ['one', 'One game', 'The first player has the goats.'],
    ]}
  />
);

export function LatrunculiOptions({ value, onChange }: OptionsProps<OptionsOf<'latrunculi'>>) {
  return (
    <Modes
      legend="Rules"
      name="latrunculi-rules"
      value={value.simple ? 'simple' : 'full'}
      onChange={(m) => onChange({ simple: m === 'simple' })}
      modes={[
        ['full', 'Full', 'Trapped soldiers are taken prisoner. Save them before your turn is over. Soldiers can jump over friends.'],
        ['simple', 'Simple', 'A trapped soldier leaves the board at once. No rescues, no jumps.'],
      ]}
    />
  );
}
export function SeaBattleOptions({ value, onChange }: OptionsProps<OptionsOf<'sea-battle'>>) {
  return (
    <Modes
      legend="Shots"
      name="sea-battle-shots"
      value={value.salvo ? 'salvo' : 'classic'}
      onChange={(m) => onChange({ salvo: m === 'salvo' })}
      modes={[
        ['classic', 'Classic', 'One shot a turn. A hit fires again.'],
        ['salvo', 'Salvo', 'One shot for each ship you have afloat. Faster.'],
      ]}
    />
  );
}
