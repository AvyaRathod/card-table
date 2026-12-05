'use client';
import type { GameDef, ViewCard } from '@cardtable/schema';
import { LAST_CARD, type LastCardVariant, lastCardDef, rulesFor, templates } from '@cardtable/templates';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Join } from '../lobby/Join';
import { VariantPicker, gameId } from '../lobby/GameOptions';
import { drunkAsked, getPrefs, getProfile, setDrunkAsked, setName, setPref, usePrefs, useProfile } from '../profile';
import { CardFace } from '../table/Card';
import { hueOf, initials } from '../table/model';
import { RulesSheet } from '../table/Rules';
import { Bottle } from '../table/TruthOrDare';

/** One line per built-in game for its card on the home page; other games fall back to the rules summary. */
const PITCH: Record<string, string> = {
  'teen-patti': 'Three cards, bold bets, steady nerves.',
  'rummy-13': 'Draw, discard, and build your sets first.',
  bluff: 'Lie with a straight face. Catch the liars.',
  'kaali-teeri': 'Bid, pick trump, find your secret partners.',
  judgement: 'Call your tricks exactly. Not one more.',
  'fill-blank': 'Fill in the blank. Funniest card wins.',
  'truth-or-dare': 'Spin the bottle. Truth or dare? Adults only.',
  'never-have-i-ever': 'I have or I have not? Everyone answers, then all is revealed.',
  mafia: 'Secret roles. Kill by night, vote by day. Find the mafia.',
  housie: 'Tambola: the host calls, you mark your ticket. Shout when you win!',
  klondike: 'Classic patience: just you and the deck.',
  [LAST_CARD]: 'Match colour or number. Empty your hand first.',
};
/** Cards fanned on each game's card ("" = face down). Drawn with the table's own card faces. */
const ART: Record<string, string[]> = {
  'teen-patti': ['AS', 'AH', 'AD'],
  'rummy-13': ['6H', '7H', '8H', '9H'],
  bluff: ['', '', 'KS'],
  'kaali-teeri': ['AH', '3S', 'KD'],
  judgement: ['QC', 'AS', 'KS', '10D'],
  klondike: ['KS', 'QH', 'JC', '10H'],
  [LAST_CARD]: ['t5', 'r5', 'W4'],
};
const playersText = (d: GameDef) => (d.players.min === d.players.max ? `${d.players.min} player` : `${d.players.min}–${d.players.max} players`);

export function GameArt({ id }: { id: string }) {
  if (id === 'fill-blank')
    return (
      <div className="game-art fb-art" aria-hidden="true">
        <span className="fb-art-prompt">Lunch was ruined by ____.</span>
        <span className="fb-art-answer">A very confused llama.</span>
      </div>
    );
  if (id === 'never-have-i-ever')
    return (
      <div className="game-art fb-art" aria-hidden="true">
        <span className="fb-art-prompt">Never have I ever…</span>
        <span className="fb-art-answer">I have!</span>
      </div>
    );
  if (id === 'housie')
    return (
      <div className="game-art fb-art" aria-hidden="true">
        <span className="fb-art-prompt">Number 47!</span>
        <span className="fb-art-answer">Full house!</span>
      </div>
    );
  if (id === 'mafia')
    return (
      <div className="game-art fb-art" aria-hidden="true">
        <span className="fb-art-prompt">Night falls.</span>
        <span className="fb-art-answer">Who is the mafia?</span>
      </div>
    );
  if (id === 'truth-or-dare')
    return (
      <div className="game-art tod-art" aria-hidden="true">
        <Bottle />
      </div>
    );
  const cards = ART[id] ?? ['', 'AS', ''];
  return (
    <div className="game-art" aria-hidden="true">
      {cards.map((c, i) => (
        <span key={i} className="card static art-card" style={{ ['--a' as string]: i - (cards.length - 1) / 2 }}>
          <CardFace card={(c ? { id: `${c}#0`, faceUp: true } : { hidden: true }) as ViewCard} />
        </span>
      ))}
    </div>
  );
}

export function Avatar({ name, small }: { name: string; small?: boolean }) {
  return (
    <span className={`avatar${small ? ' small' : ''}`} aria-hidden="true" style={{ ['--hue' as string]: hueOf(name || '?') }}>
      {initials(name)}
    </span>
  );
}

/** Bottom sheet: closes on Escape or a tap on the backdrop. */
function Sheet({ label, onClose, children, className = '' }: { label: string; onClose: () => void; children: ReactNode; className?: string }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className={`sheet ${className}`} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

/** Edit the name; `first` = the one-time "What should we call you?" ask, otherwise the full profile with remembered choices. */
export function ProfileSheet({ first = false, onClose }: { first?: boolean; onClose: () => void }) {
  const profile = useProfile();
  const prefs = usePrefs();
  const [name, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  // Once loaded: later storage events must not overwrite what is being typed.
  useEffect(() => setDraft(getProfile().name), [profile?.id]);
  useEffect(() => input.current?.focus(), []);
  const close = () => {
    setPref('askedName', true);
    onClose();
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    setName(name);
    close();
  };
  return (
    <Sheet label={first ? 'What should we call you?' : 'Your profile'} onClose={close} className="profile-sheet">
      <form className="form" onSubmit={save}>
        <header className="sheet-head">
          <h2>{first ? 'What should we call you?' : 'Your profile'}</h2>
        </header>
        {first && <p className="muted">Friends see this name at the table. You can change it any time.</p>}
        <div className="profile-row">
          <Avatar name={name} />
          <label className="grow">
            Your name
            <input ref={input} maxLength={40} value={name} onChange={(e) => setDraft(e.target.value)} autoComplete="nickname" placeholder="e.g. Asha" />
          </label>
        </div>
        {!first && prefs?.upright && (
          <div className="pref-row">
            <span>
              <strong>Rotate prompt is off</strong>
              <small>You chose “Play upright anyway”.</small>
            </span>
            <button type="button" className="btn small" onClick={() => setPref('upright', false)}>
              Show it again
            </button>
          </div>
        )}
        {!first && (
          <label className="pref-row option">
            <span>
              <strong>Show me to people on this network</strong>
              <small>People using Card Table on the same network can see your name.</small>
            </span>
            <input type="checkbox" checked={prefs?.nearbyVisible !== false} onChange={(e) => setPref('nearbyVisible', e.target.checked)} />
          </label>
        )}
        <p className="device-note">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
            <rect x="6" y="2" width="12" height="20" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
            <circle cx="12" cy="18" r="1.2" fill="currentColor" />
          </svg>
          Saved on this device only. No account needed.
        </p>
        {!first && (
          <a href="/admin" className="back-link">
            Edit shared cards (admin)
          </a>
        )}
        <div className="sheet-buttons">
          <button type="button" className="secondary" onClick={close}>
            {first ? 'Skip for now' : 'Cancel'}
          </button>
          <button type="submit" className="primary" disabled={first && !name.trim()}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}

/** A game picked on the home page: what it is, the rules, and the two ways to play it. */
export function GameSheet({ def: family, onClose }: { def: GameDef; onClose: () => void }) {
  const [rules, setRules] = useState(false);
  // Last Card: one card on the home page, the variation is picked here (and remembered).
  const [lc, setLc] = useState(() => (getPrefs().lastCardVariant as LastCardVariant | undefined) ?? 'classic');
  const def = family.id === LAST_CARD ? lastCardDef(lc) : family;
  const multi = def.players.max > 1;
  // Hidden hands for everyone at once: no passing one phone around.
  const local = def.id !== 'fill-blank' && def.id !== 'mafia' && def.id !== 'housie';
  const pick = () => setPref('lastGame', family.id);
  return (
    <Sheet label={family.name} onClose={onClose} className="game-sheet">
      <header className="sheet-head">
        <h2>{family.name}</h2>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </header>
      <div className="game-sheet-top">
        <GameArt id={family.id} />
        <div>
          <p className="players-pill">{playersText(def)}</p>
          <p className="teaser">{rulesFor(def)?.summary}</p>
          <button type="button" className="btn small" onClick={() => setRules(true)}>
            Full rules
          </button>
        </div>
      </div>
      {family.id === LAST_CARD && <VariantPicker value={lc} onChange={setLc} />}
      <div className="play-choices">
        {local && (
          <a href={`/play?t=${family.id}`} className="choice" onClick={pick}>
            <strong>{multi ? 'Play on this phone' : 'Play now'}</strong>
            <span>{multi ? 'Pass the phone around. No internet needed.' : 'Just you. Works offline.'}</span>
          </a>
        )}
        {multi && (
          <a href={`/create?t=${family.id}`} className="choice primary-choice" onClick={pick}>
            <strong>Play online with friends</strong>
            <span>Everyone on their own phone. Invite with a link, QR or code.</span>
          </a>
        )}
      </div>
      {rules && <RulesSheet def={def} onClose={() => setRules(false)} />}
    </Sheet>
  );
}

const DRUNK_WORDS = ['Stone-cold sober', 'Sober', 'One drink in', 'Warming up', 'Tipsy', 'Merry', 'Buzzing', 'Properly drunk', 'Very drunk', 'Hammered', 'Absolutely wasted'];

/** The home page's first question, to whoever opened the app: how drunk is the group, 0–10, or skip. */
export function DrunkSheet({ onClose }: { onClose: () => void }) {
  const [pick, setPick] = useState<number | null>(() => getPrefs().drunk ?? null);
  const done = (v: number | null | undefined) => {
    if (v !== undefined) setPref('drunk', v);
    setDrunkAsked();
    onClose();
  };
  return (
    <Sheet label="How drunk is the group?" onClose={() => done(undefined)} className="drunk-sheet">
      <header className="sheet-head">
        <h2>How drunk is the group?</h2>
      </header>
      <p className="muted">0 = everyone sober, 10 = absolutely wasted. Tap a number.</p>
      <div className="drunk-scale" role="radiogroup" aria-label="How drunk, 0 to 10">
        {DRUNK_WORDS.map((_, n) => (
          <button key={n} type="button" role="radio" aria-checked={pick === n} className={`btn drunk-n${pick === n ? ' picked' : ''}`} style={{ ['--level' as string]: n }} onClick={() => setPick(n)}>
            {n}
          </button>
        ))}
      </div>
      <p className="drunk-word" aria-live="polite">
        {pick === null ? '\u00a0' : `${pick}: ${DRUNK_WORDS[pick]}`}
      </p>
      <div className="sheet-buttons">
        <button type="button" className="btn" onClick={() => done(undefined)}>
          Skip
        </button>
        <button type="button" className="btn primary-btn" disabled={pick === null} onClick={() => done(pick)}>
          Done
        </button>
      </div>
    </Sheet>
  );
}

/** Landing page: your profile, join by code, and a card per game. */
export function Home() {
  const router = useRouter();
  const profile = useProfile();
  const prefs = usePrefs();
  const [game, setGame] = useState<GameDef | null>(null);
  const [editing, setEditing] = useState(false);
  // First question on each visit to the home page (not for joiners: see setDrunkAsked). Read after mount: sessionStorage.
  const [drunk, setDrunk] = useState(false);
  useEffect(() => setDrunk(!drunkAsked()), []);
  // Asked once on a first visit, after the drunk question; skipping counts as answered.
  const askName = !drunk && !!profile && !!prefs && !profile.name && !prefs.askedName;
  // Old Last Card ids (one card each before the variation picker) count as the Last Card card.
  const last = prefs?.lastGame && gameId(prefs.lastGame);
  return (
    <main className="home landing">
      <header className="landing-head">
        <span className="brand">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="brand-mark">
            <rect x="3" y="5" width="11" height="15" rx="2" transform="rotate(-12 8 12)" />
            <rect x="9" y="4" width="11" height="15" rx="2" transform="rotate(10 15 12)" />
          </svg>
          Card Table
        </span>
        <button type="button" className="profile-chip drunk-chip" onClick={() => setDrunk(true)} aria-label="How drunk is the group? Change">
          🍻 {typeof prefs?.drunk === 'number' ? `${prefs.drunk}/10` : '?'}
        </button>
        <button type="button" className="profile-chip" onClick={() => setEditing(true)} aria-label="Your profile">
          <Avatar name={profile?.name ?? ''} small />
          <span>{profile?.name || 'Add your name'}</span>
        </button>
      </header>
      <section className="join-card" aria-label="Join a game">
        <h2>Join a game</h2>
        <Join compact onJoin={(c) => router.push(`/room#${c}`)} />
      </section>
      <h2 className="grid-title">Start a game</h2>
      <ul className="game-grid">
        {templates.map((def) => (
          <li key={def.id}>
            <button type="button" className={`game-card${last === def.id ? ' last' : ''}`} onClick={() => (setGame(def), setPref('lastGame', def.id))}>
              <GameArt id={def.id} />
              <strong>{def.name}</strong>
              <small>
                {playersText(def)}
                {last === def.id && ' · last played'}
              </small>
              <span>{PITCH[def.id] ?? rulesFor(def)?.summary}</span>
            </button>
          </li>
        ))}
      </ul>
      {game && <GameSheet def={game} onClose={() => setGame(null)} />}
      {drunk && <DrunkSheet onClose={() => setDrunk(false)} />}
      {(editing || askName) && <ProfileSheet first={!editing} onClose={() => setEditing(false)} />}
    </main>
  );
}
