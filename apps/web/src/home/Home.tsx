'use client';
import { useDismiss } from '../dismiss';
import { imageUrl, useCafe } from '../cafe/look';
import { goToRoom, nav, useTable } from '../cafe/seat';
import { PoweredBy, TableBar, useAsk } from '../cafe/TableBar';
import { ALL_GAMES, type Game, type GameId, findGame, resolveGame, rulesFor } from '@cardtable/templates';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { normalizeCode } from '../lobby/api';
import { Join } from '../lobby/Join';
import { refreshOffGames } from '../lobby/api';
import { getContent, refreshContent } from '../lobby/content';
import { useSeatHeld } from '../lobby/useSeatHeld';
import { type Events, track } from '../analytics';
import { VariantPicker } from '../lobby/GameOptions';
import { lastVariant, setupLink } from '../lobby/config';
import { BOT_GAMES } from '../bots';
import { isSignedIn } from '../auth/auth';
import { consentPending, onConsent, reopenConsent } from '../consent/consent';
import { getPrefs, getProfile, setName, setPref, usePrefs, useProfile } from '../profile';
import { useXp } from '../progress';
import { XpBar } from '../xp/XpBar';
import { signInHere } from '../xp/XpAward';
import { InstallRow } from '../pwa/InstallPrompt';
import { backdrop } from '../table/backdrop';
import { hueOf, initials } from '../table/model';
import { RulesSheet } from '../table/Rules';
import { CATALOG, CATEGORIES, type Category, type Length, POPULAR, type Vibe, gameOfTheWeek, playersText, skinOf } from './catalog';

/** A game's illustration (public/games/<id>.webp), on its home card and in its sheet. */
export function GameArt({ id }: { id: GameId }) {
  return <img className="game-art game-img" src={`/games/${id}.webp`} alt="" loading="lazy" width={320} height={200} />;
}

export function Avatar({ name, small }: { name: string; small?: boolean }) {
  return (
    <span className={`avatar${small ? ' small' : ''}`} aria-hidden="true" style={{ ['--hue' as string]: hueOf(name || '?') }}>
      {name ? initials(name) : '👤'}
    </span>
  );
}

/** Bottom sheet: closes on Escape or a tap on the backdrop. */
function Sheet({ label, onClose, children, className = '', skin }: { label: string; onClose: () => void; children: ReactNode; className?: string; skin?: string }) {
  useDismiss(onClose);
  return (
    <div className="sheet-backdrop" {...backdrop(onClose)}>
      <div className={`sheet ${className}`} data-skin={skin} role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

/** Signed out, the profile sheet shows this device's XP and the way to keep it: sign in. */
function GuestXp() {
  const xp = useXp();
  return (
    <div className="guest-xp">
      <XpBar xp={xp ?? 0} />
      <a className="btn primary-btn" href={signInHere()}>
        Sign in
      </a>
      <small className="muted">Sign in to save your progress and compete with your friends.</small>
    </div>
  );
}

/** Light or dark on the home page. Until someone chooses, it follows the phone. */
function ThemeRow() {
  const theme = usePrefs()?.theme;
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setSystemDark(m.matches);
    on();
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  const dark = theme === 'dark' || (theme !== 'light' && systemDark);
  return (
    <label className="pref-row option">
      <input type="checkbox" checked={dark} onChange={(e) => setPref('theme', e.target.checked ? 'dark' : 'light')} />
      <span>
        <strong>Dark mode</strong>
        <small>For the home page.</small>
      </span>
    </label>
  );
}

/** Edit the name; `first` = the one-time "What should we call you?" ask, otherwise the full profile with remembered choices. */
export function ProfileSheet({ first = false, onClose }: { first?: boolean; onClose: () => void }) {
  const cafeLook = !!useCafe()?.theme; // one fixed look, light or dark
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
        {!first && <GuestXp />}
        {!first && !cafeLook && <ThemeRow />}
        {!first && <InstallRow />}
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
          <div className="pref-row">
            <span>
              <strong>Cookies</strong>
              <small>Choose what Card Table keeps on this phone.</small>
            </span>
            <button type="button" className="btn small" onClick={() => (reopenConsent(), onClose())}>
              Change
            </button>
          </div>
        )}
        {!first && (
          <label className="pref-row option">
            <input type="checkbox" checked={prefs?.nearbyVisible === true} onChange={(e) => setPref('nearbyVisible', e.target.checked)} />
            <span>
              <strong>Show me to people on this network</strong>
              <small>People using Card Table on the same network can see your name.</small>
            </span>
          </label>
        )}
        <p className="device-note">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="icon">
            <rect x="6" y="2" width="12" height="20" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
            <circle cx="12" cy="18" r="1.2" fill="currentColor" />
          </svg>
          Saved on this device only. No account needed.
        </p>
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

/** A game picked on the home page: what it is, the rules, and the two ways to play it. `room`: picking that room's next game. */
export function GameSheet({ game, room, onClose }: { game: Game<GameId>; room?: string | null; onClose: () => void }) {
  const [rules, setRules] = useState(false);
  // A game with variations has one home card; the variation is picked here (and remembered); the links carry it.
  const [variant, setVariant] = useState(() => lastVariant(game) || (game.variants[0]?.id ?? ''));
  const options = game.variants.length ? { variant } : {};
  const r = resolveGame(game.id, options, game.local ? 'local' : 'online', getContent());
  const def = r.ok ? r.def : game.def;
  const multi = def.players.max > 1;
  const pick = () => setPref('lastGame', game.id);
  const cafe = useCafe();
  // At a cafe's table, everyone plays in the table's room: its host picks there.
  const { seat, table } = useTable();
  const tableRoom = !room && seat ? (table?.roomCode ?? seat.room) : null;
  const { busy, error, ask } = useAsk();
  return (
    <Sheet label={game.name} onClose={onClose} className="game-sheet" skin={skinOf(game.id)}>
      <div className="gs-hero">
        <GameArt id={game.id} />
        <button type="button" className="btn gs-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </div>
      <header className="gs-head">
        <h2>{game.name}</h2>
        {cafe?.games.featured.includes(game.id) && <p className="players-pill">Picked by {cafe.name}</p>}
      </header>
      <div className="game-sheet-top">
        <div>
          <p className="players-pill">{playersText(def)}</p>
          <p className="teaser">{rulesFor(def)?.summary}</p>
          <button type="button" className="btn small" onClick={() => setRules(true)}>
            Full rules
          </button>
        </div>
      </div>
      {game.variants.length > 0 && <VariantPicker game={game} value={variant} onChange={setVariant} />}
      <div className="play-choices">
        {game.local && !room && (
          <a href={setupLink('/play', game, options)} className="choice" onClick={pick}>
            <strong>{multi ? 'Play on this phone' : 'Play now'}</strong>
            <span>{multi ? 'Pass the phone around. No internet needed.' : 'Just you. Works offline.'}</span>
          </a>
        )}
        {BOT_GAMES.has(game.id) && !room && (
          <a href={`${setupLink('/play', game, options)}&vs=bot`} className="choice" onClick={pick}>
            <strong>Play against the computer</strong>
            <span>Easy, medium or hard. Just you, on this phone.</span>
          </a>
        )}
        {game.id === 'klondike' && !room && (
          <a href="/versus" className="choice" onClick={pick}>
            <strong>Versus a friend</strong>
            <span>Same deal, each on your own phone, whenever you like.</span>
          </a>
        )}
        {multi && game.online && tableRoom && !seat?.host && (
          <button type="button" className="choice primary-choice" disabled={busy} onClick={ask(goToRoom)}>
            <strong>Play at your table</strong>
            <span>Everyone at {seat!.label} on their own phone. The host picks the game there.</span>
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        {multi && game.online && tableRoom && seat?.host && (
          <a href={`${setupLink('/create', game, options)}&room=${tableRoom}`} className="choice primary-choice" onClick={pick}>
            <strong>Play at your table</strong>
            <span>Everyone at {seat.label} on their own phone.</span>
          </a>
        )}
        {multi && game.online && !tableRoom && (
          <a href={`${setupLink('/create', game, options)}${room ? `&room=${room}` : ''}`} className="choice primary-choice" onClick={pick}>
            <strong>{room ? 'Play this next' : 'Play online with friends'}</strong>
            <span>{room ? `Everyone in room ${room} stays. No new code needed.` : 'Everyone on their own phone. Invite with a link, QR or code.'}</span>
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

const tileHue = (id: GameId) => (id === 'mafia' ? 'night' : CATEGORIES.indexOf(CATALOG[id].cat) + 1);

/** A game on the home page: its illustration on a category-coloured panel, name, players and pitch. */
function Tile({ g, last, onPick }: { g: Game<GameId>; last: boolean; onPick: (g: Game<GameId>) => void }) {
  const testing = usePrefs()?.testingGames?.includes(g.id); // admins only
  return (
    <button type="button" className={`bt-tile${last ? ' last' : ''}`} onClick={() => onPick(g)}>
      <span className={`bt-art k${tileHue(g.id)}`}>
        <GameArt id={g.id} />
      </span>
      <span className="bt-meta">
        <strong>{g.name}</strong>
        <span>
          {testing && <b>Testing · </b>}
          {playersText(g.def)}
          {last && ' · last played'}
        </span>
        <small>{g.pitch}</small>
      </span>
    </button>
  );
}

const fits = (g: Game<GameId>, n: number) => n >= g.def.players.min && n <= g.def.players.max;

/** "How many are playing?": a stepper and quick picks; the home list then shows only games for that many. */
function CountSheet({ initial, onDone, onClose }: { initial: number; onDone: (n: number | null) => void; onClose: () => void }) {
  const [n, setN] = useState(initial);
  const set = (v: number) => setN(Math.max(1, Math.min(40, v)));
  return (
    <Sheet label="How many are playing?" onClose={onClose} className="bt-sheet">
      <h2>How many are playing?</h2>
      <p className="bt-mu">We’ll show the games that work for your group.</p>
      <div className="bt-step">
        <button type="button" onClick={() => set(n - 1)} aria-label="One fewer player">
          −
        </button>
        <output className="bt-big" aria-live="polite">
          {n}
        </output>
        <button type="button" onClick={() => set(n + 1)} aria-label="One more player">
          +
        </button>
      </div>
      <p className="bt-mu bt-center">players</p>
      <div className="bt-quick">
        {[2, 4, 6, 8, 12].map((v) => (
          <button key={v} type="button" className={`bt-chip${v === n ? ' sel' : ''}`} onClick={() => setN(v)}>
            {v}
          </button>
        ))}
      </div>
      <button type="button" className="bt-pri bt-wide" onClick={() => onDone(n)}>
        Show games
      </button>
      <button type="button" className="bt-link" onClick={() => onDone(null)}>
        Show all games
      </button>
    </Sheet>
  );
}

const DIE: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

/** "Pick for us": a vibe and a length, a roll of the dice, one game. */
function PickSheet({ games, players, onPlay, onClose }: { games: readonly Game<GameId>[]; players: number | null; onPlay: (g: Game<GameId>) => void; onClose: () => void }) {
  const [count, setCount] = useState(players ?? 4);
  const [vibe, setVibe] = useState<Vibe | 'Surprise me'>('Surprise me');
  const [length, setLength] = useState<Length | 'Any'>('Any');
  const [face, setFace] = useState(5);
  const [rolling, setRolling] = useState(false);
  const [picked, setPicked] = useState<Game<GameId> | null>(null);
  const [step, setStep] = useState<'ask' | 'roll'>('ask');
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);
  const roll = () => {
    const v = (g: Game<GameId>) => vibe === 'Surprise me' || CATALOG[g.id].vibe === vibe;
    const l = (g: Game<GameId>) => length === 'Any' || CATALOG[g.id].length === length;
    const fit = games.filter((g) => fits(g, count));
    const pool = [fit.filter((g) => v(g) && l(g)), fit.filter(v), fit].find((p) => p.length) ?? [];
    const pick = pool[Math.floor(Math.random() * pool.length)] ?? null;
    setStep('roll');
    setPicked(null);
    setRolling(true);
    let t = 0;
    clearInterval(timer.current);
    timer.current = setInterval(() => {
      setFace(1 + Math.floor(Math.random() * 6));
      if (++t > 14) {
        clearInterval(timer.current);
        setRolling(false);
        setPicked(pick);
      }
    }, 110);
  };
  const chips = <T extends string>(opts: readonly T[], value: T, set: (v: T) => void) => (
    <div className="bt-quick bt-left">
      {opts.map((o) => (
        <button key={o} type="button" className={`bt-chip${o === value ? ' sel' : ''}`} aria-pressed={o === value} onClick={() => set(o)}>
          {o}
        </button>
      ))}
    </div>
  );
  return (
    <Sheet label="Pick a game for us" onClose={onClose} className="bt-sheet bt-tall">
      <div className="bt-sheet-top">
        {step === 'roll' ? (
          <button type="button" className="bt-link bt-back" onClick={() => (clearInterval(timer.current), setRolling(false), setStep('ask'))}>
            ‹ Change answers
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="bt-chip" onClick={onClose}>
          Close
        </button>
      </div>
      {step === 'ask' ? (
        <>
          <h2>Let’s pick for you</h2>
          <p className="bt-mu">How many are playing?</p>
          <div className="bt-step bt-step-sm">
            <button type="button" onClick={() => setCount((n) => Math.max(1, n - 1))} aria-label="One fewer player">
              −
            </button>
            <output className="bt-big" aria-label="Players" aria-live="polite">
              {count}
            </output>
            <button type="button" onClick={() => setCount((n) => Math.min(40, n + 1))} aria-label="One more player">
              +
            </button>
          </div>
          <p className="bt-mu">What’s the vibe?</p>
          {chips(['Chill', 'Competitive', 'Silly', 'Surprise me'] as const, vibe, setVibe)}
          <p className="bt-mu">How long do you have?</p>
          {chips(['Quick', 'Medium', 'Long', 'Any'] as const, length, setLength)}
          <button type="button" className="bt-pri bt-wide bt-bottom" onClick={roll}>
            🎲 Roll the dice
          </button>
        </>
      ) : (
        <>
          <div className={`bt-stage${picked ? ' done' : ''}`}>
            <div className={`bt-die${rolling ? ' roll' : ''}`} aria-hidden="true">
              {Array.from({ length: 9 }, (_, i) => (
                <i key={i} className={DIE[face]!.includes(i) ? 'p' : ''} />
              ))}
            </div>
            <p className="bt-mu bt-center" aria-live="polite">
              {rolling ? 'Rolling…' : picked ? `For ${count} player${count === 1 ? '' : 's'}, you’re playing…` : 'No games fit. Try another group size.'}
            </p>
          </div>
          {picked && (
            <>
              <div className="bt-pick">
                <Tile g={picked} last={false} onPick={onPlay} />
              </div>
              <div className="bt-row">
                <button type="button" className="bt-sec" onClick={roll}>
                  Roll again
                </button>
                <button type="button" className="bt-pri" onClick={() => onPlay(picked)}>
                  Play this
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

/** A cafe table's QR, `/t#TOKEN`. */
const tableFromScan = (text: string) => text.match(/\/t\/?#([\w-]{22})$/)?.[1];
/** The room code in a scanned link: `/join#CODE` (our QR) or a bare code. */
const codeFromScan = (text: string) => normalizeCode(text.includes('#') ? text.slice(text.lastIndexOf('#') + 1) : text);

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** Scan a room's QR with the camera, where the browser can read QR codes; otherwise say how to use the phone's camera. */
function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [msg, setMsg] = useState('Point the camera at the QR on the host’s phone.');
  useDismiss(onClose);
  useEffect(() => {
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices?.getUserMedia) {
      setMsg('Open your phone’s camera app and point it at the QR. It opens the game for you.');
      return;
    }
    let stream: MediaStream | null = null;
    let stop = false;
    const detector = new BD({ formats: ['qr_code'] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (s) => {
        stream = s;
        if (stop || !video.current) return;
        video.current.srcObject = s;
        await video.current.play();
        while (!stop) {
          const found = await detector.detect(video.current).catch(() => []);
          const table = found.map((f) => tableFromScan(f.rawValue)).find(Boolean);
          if (table) return nav.go(`/t#${table}`);
          const code = found.map((f) => codeFromScan(f.rawValue)).find(Boolean);
          if (code) return onCode(code);
          await new Promise((r) => setTimeout(r, 250));
        }
      })
      .catch(() => setMsg('No camera access. Open your phone’s camera app and point it at the QR instead.'));
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);
  return (
    <div className="bt-scan" role="dialog" aria-modal="true" aria-label="Scan QR code">
      <video ref={video} playsInline muted />
      <div className="bt-vf" />
      <p>{msg}</p>
      <button type="button" className="bt-sec" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

type Theme = 'light' | 'dark';
/** How long the home page offers the way back to the room this phone was last in. */
const LAST_ROOM_MS = 6 * 3_600_000;

/** Landing page: name and join ticket, search, group size, Pick for us, categories, Popular, then every game. */
export function Home({ pick }: { pick?: { playing: number; onGame: (g: Game<GameId>) => void } } = {}) {
  const router = useRouter();
  const profile = useProfile();
  const prefs = usePrefs();
  const [game, setGame] = useState<Game<GameId> | null>(null);
  const [editing, setEditing] = useState(false);
  // How drunk the group is: asked only when someone taps the 🍻 chip.
  const [drunk, setDrunk] = useState(false);
  const [sheet, setSheet] = useState<'count' | 'pick' | 'scan' | null>(null);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<Category | 'All'>('All');
  const [sub, setSub] = useState('All');
  // `/?room=CODE`: the host is picking the next game for people already in a room.
  const [room, setRoom] = useState<string | null>(null);
  useEffect(() => setRoom(normalizeCode(new URLSearchParams(location.search).get('room') ?? '')), []);
  const seated = useSeatHeld(room);
  // For a room, the group is who is at its table, unless the host asks to see other sizes.
  const [roomPlayers, setRoomPlayers] = useState<number | null>();
  const here = seated?.filter((s) => s.plays).length ?? 0;
  const inRoom = pick ? pick.playing : here;
  const players = room || pick ? (roomPlayers === undefined ? (inRoom > 1 ? inRoom : null) : roomPlayers) : typeof prefs?.players === 'number' ? prefs.players : null;
  const setPlayers = (n: number | null) => (room || pick ? setRoomPlayers(n) : setPref('players', n));
  const lastRoom = !room && !pick && prefs?.lastRoom && Date.now() - prefs.lastRoom.at < LAST_ROOM_MS ? prefs.lastRoom.code : null;
  const theme = prefs?.theme === 'light' || prefs?.theme === 'dark' ? (prefs.theme as Theme) : undefined;
  // The cookie banner covers the bottom of the screen: one question at a time.
  const [cookiesOpen, setCookiesOpen] = useState(true);
  useEffect(() => {
    const read = () => setCookiesOpen(consentPending());
    read();
    return onConsent(read);
  }, []);
  // Asked once on a first visit; skipping counts as answered.
  const askName = !pick && !cookiesOpen && !drunk && !!profile && !!prefs && !profile.name && !prefs.askedName;
  // Old Last Card ids (one card each before the variation picker) count as the Last Card card.
  const last = prefs?.lastGame && findGame(prefs.lastGame)?.game.id;
  const open = (from: Events['game_opened']['from']) => (g: Game<GameId>) => {
    setSheet(null);
    track('game_opened', { game_id: g.id, from, for_room: !!room || !!pick });
    if (pick) return pick.onGame(g);
    setGame(g);
  };
  const onCode = useCallback((code: string) => router.push(`/join#${code}`), [router]);

  useEffect(() => void (refreshOffGames(), refreshContent()), []);
  const cafe = useCafe();
  const { seat } = useTable();
  const hidden = cafe?.games.hidden ?? [];
  const featured = (cafe?.games.featured ?? []) as GameId[];
  const off = [...(prefs?.offGames ?? []), ...hidden];
  const listed = ALL_GAMES.filter((g) => !off.includes(g.id) && ((!room && !pick) || g.online));
  const available = featured.length ? [...featured.flatMap((id) => listed.find((g) => g.id === id) ?? []), ...listed.filter((g) => !featured.includes(g.id))] : listed;
  const forGroup = available.filter((g) => (players === null || fits(g, players)));
  const q = query.trim().toLowerCase();
  const shown = forGroup.filter(
    (g) => (cat === 'All' || CATALOG[g.id].cat === cat) && (sub === 'All' || CATALOG[g.id].sub === sub) && (!q || g.name.toLowerCase().includes(q) || g.id.includes(q) || CATALOG[g.id].cat.toLowerCase().includes(q)),
  );
  const subs = cat === 'All' ? [] : ['All', ...new Set(ALL_GAMES.filter((g) => CATALOG[g.id].cat === cat).map((g) => CATALOG[g.id].sub))];
  const popular = cat === 'All' && sub === 'All' && !q ? (featured.length ? featured : POPULAR).map((id) => shown.find((g) => g.id === id)).filter((g) => !!g) : [];
  // Once prefs are read (in the browser): the page is built once, the week moves on.
  const week = prefs && cat === 'All' && !q ? shown.find((g) => g.id === gameOfTheWeek(off)) : undefined;

  return (
    <div className="bt" data-theme={theme}>
      <main className="home landing bt-home">
        {!pick && (
          <header className="landing-head">
            <span className="brand">
              {cafe?.logo ? (
                <img className="cafe-logo" src={imageUrl(cafe.logo)} alt="" />
              ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true" className="brand-mark">
                <rect x="3" y="5" width="11" height="15" rx="2" transform="rotate(-12 8 12)" />
                <rect x="9" y="4" width="11" height="15" rx="2" transform="rotate(10 15 12)" />
              </svg>
              )}
              {cafe ? <span className="cafe-name">{cafe.name}</span> : 'Card Table'}
            </span>
            <button type="button" className="bt-chip drunk-chip" onClick={() => setDrunk(true)} aria-label="How drunk is the group? Change">
              🍻 {typeof prefs?.drunk === 'number' ? `${prefs.drunk}/10` : 'Level?'}
            </button>
            <button type="button" className="bt-chip bt-profile" onClick={() => (isSignedIn() ? router.push('/profile') : setEditing(true))} aria-label="Your profile">
              <Avatar name={profile?.name ?? ''} small />
              <span>{profile?.name || 'Add your name'}</span>
            </button>
          </header>
        )}
        {!pick && !room && <TableBar back />}
        {!pick && cafe?.welcome && <p className="cafe-welcome">{cafe.welcome}</p>}
        {pick ? null : room ? (
          <section className="bt-ticket" aria-label="Next game">
            <p>Pick the next game for room {room}. Everyone there stays at the table.</p>
            <a className="bt-scanbtn bt-toroom" href={`/room#${room}`}>
              Back to the room
            </a>
          </section>
        ) : (
        <section className="bt-ticket" aria-label="Join a game">
          <p>Already have a code? Enter it to join.</p>
          <Join compact onJoin={(c) => router.push(`/room#${c}`)} />
          <button type="button" className="bt-scanbtn" onClick={() => setSheet('scan')}>
            Scan QR to join
          </button>
        </section>
        )}
        {lastRoom && lastRoom !== seat?.room && (
          <a className="bt-back-room" href={`/room#${lastRoom}`}>
            <span>
              You were in room <strong>{lastRoom}</strong>
            </span>
            <span className="bt-go">Go back ›</span>
          </a>
        )}
        {!room && !pick && !seat && (
          <a className="bt-night" href="/night">
            <span>
              <strong>Game night</strong>
              <small>Make a room first, then play game after game with the same friends. We count the wins.</small>
            </span>
            <span className="bt-go">Start ›</span>
          </a>
        )}
        <input className="bt-search" type="search" placeholder="Search games…" aria-label="Search games" autoComplete="off" value={query} onChange={(e) => (setQuery(e.target.value), e.target.scrollIntoView?.({ block: 'start' }))} />
        <div className="bt-chips" role="group" aria-label="Filters">
          <button type="button" className="bt-chip pick" onClick={() => setSheet('pick')}>
            🎲 Pick for us
          </button>
          <button type="button" className={`bt-chip${players === null ? ' sel' : ''}`} aria-pressed={players === null} onClick={() => setPlayers(null)}>
            All games
          </button>
          <button type="button" className={`bt-chip${players !== null ? ' sel' : ''}`} onClick={() => setSheet('count')}>
            {players !== null ? `For ${players} players ▾` : 'Filter by group size'}
          </button>
        </div>
        <div className="bt-chips" role="group" aria-label="Categories">
          {(['All', ...CATEGORIES] as const).map((c) => (
            <button key={c} type="button" className={`bt-chip${c === cat ? ' sel' : ''}`} aria-pressed={c === cat} onClick={() => (setCat(c), setSub('All'))}>
              {c}
            </button>
          ))}
        </div>
        {subs.length > 0 && (
          <div className="bt-chips bt-subs" role="group" aria-label="Kinds">
            {subs.map((s) => (
              <button key={s} type="button" className={`bt-chip sub${s === sub ? ' sel' : ''}`} aria-pressed={s === sub} onClick={() => setSub(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {shown.length === 0 ? (
          <div className="bt-empty">
            <strong>No games match</strong>
            <p className="bt-mu">Try another search, or change the group size.</p>
            <a className="bt-sec" href={`/about${q ? `?ask=${encodeURIComponent(query.trim().slice(0, 80))}` : ''}#ask`}>
              {q ? `Ask us to add “${query.trim().slice(0, 30)}”` : 'Ask us to add a game'}
            </a>
          </div>
        ) : (
          <>
            {week && (
              <button type="button" className="bt-week" onClick={() => open('week')(week)} aria-label={`Game of the week: ${week.name}`}>
                <span className={`bt-art k${tileHue(week.id)}`}>
                  <GameArt id={week.id} />
                </span>
                <span className="bt-meta">
                  <em>Game of the week</em>
                  <strong>{week.name}</strong>
                  <span>{playersText(week.def)}</span>
                  <small>{week.pitch}</small>
                </span>
              </button>
            )}
            {popular.length > 0 && (
              <>
                <h2 className="bt-sec-title">{cafe && featured.length ? `Picked by ${cafe.name}` : 'Popular right now'}</h2>
                <div className="bt-pop">
                  {popular.map((g) => (
                    <Tile key={g.id} g={g} last={false} onPick={open('popular')} />
                  ))}
                </div>
                <h2 className="bt-sec-title">All games</h2>
              </>
            )}
            <ul className="bt-grid">
              {shown.map((g) => (
                <li key={g.id}>
                  <Tile g={g} last={last === g.id} onPick={open('list')} />
                </li>
              ))}
            </ul>
          </>
        )}
        {!pick && (
          <footer className="bt-foot">
            <nav aria-label="More">
              {prefs && <a href={isSignedIn() ? '/profile' : '/signin'}>{isSignedIn() ? 'Your profile' : 'Sign in'}</a>}
              <a href="/about">About</a>
              <a href="/about#ask">Ask for a game</a>
              <a href="/venues">For cafes and bars</a>
              <a href="/privacy">Privacy</a>
            </nav>
            <details>
              <summary className="bt-more">How to play every game</summary>
              <ul>
                {ALL_GAMES.filter((g) => !hidden.includes(g.id)).map((g) => (
                  <li key={g.id}>
                    <a href={`/games/${g.id}`}>{g.name}</a>
                  </li>
                ))}
              </ul>
            </details>
            <PoweredBy />
          </footer>
        )}
        {game && <GameSheet game={game} room={room} onClose={() => setGame(null)} />}
        {drunk && <DrunkSheet onClose={() => setDrunk(false)} />}
        {(editing || askName) && <ProfileSheet first={!editing} onClose={() => setEditing(false)} />}
        {sheet === 'count' && <CountSheet initial={players ?? 6} onClose={() => setSheet(null)} onDone={(n) => (setPlayers(n), setSheet(null))} />}
        {sheet === 'pick' && <PickSheet games={available} players={players} onPlay={open('pick')} onClose={() => setSheet(null)} />}
        {sheet === 'scan' && <Scanner onCode={onCode} onClose={() => setSheet(null)} />}
      </main>
    </div>
  );
}
