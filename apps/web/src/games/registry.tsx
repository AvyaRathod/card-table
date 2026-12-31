'use client';
import type { DrawOp, GameDef, Rng, RulesIntent, Seat, SeatId, Snapshot } from '@cardtable/schema';
import { GOLF_FLIPS } from '@cardtable/rules';
import { type Game, type GameId, LAST_CARD, gameById, gameOfDef, isContentGame } from '@cardtable/templates';
import { type ComponentType, type ReactNode, lazy } from 'react';
import {
  FillBlankOptions,
  JudgementOptions,
  HeartsOptions,
  SpadesOptions,
  ScatOptions,
  CaboOptions,
  KaaliTeeriOptions,
  LastCardOptions,
  MafiaRoles,
  ImposterOptions,
  LobbyistOptions,
  ForeheadOptions,
  CharadesOptions,
  SecretWordOptions,
  FishbowlOptions,
  DrawGuessOptions,
  HotSeatOptions,
  TwoTruthsOptions,
  TriviaOptions,
  HousieOptions,
  NameplaceOptions,
  MostLikelyToOptions,
  SolitaireOptions,
  FourOptions,
  BaghChalOptions,
  ReversiOptions,
  LatrunculiOptions,
  SeaBattleOptions,
  WhoIsItOptions,
  SameSameOptions,
  type OptionsProps,
  PackPicker,
  fillBlankBlocked,
} from '../lobby/GameOptions';
import { winnableRng } from '../solitaire/deal';

/**
 * The web side of each registered game (the rest is in packages/templates registry.ts): its home-card art, setup
 * controls, its own screen (else the card table), its game-over panel and, for pass-and-play, who gets the phone.
 * Keyed by every GameId: a game registered without an entry here does not compile. Screens load on first use.
 */

/** nhie-pattern games pass the phone to the asker, then each player still to answer. */
const nhieHandoff = (snap: Snapshot): SeatId | null => {
  const t = snap.rules?.nhie;
  if (!t) return null;
  return t.step === 'pick' ? t.asker : (snap.seats.find((s) => s.plays && !t.answered.includes(s.id))?.id ?? null);
};

/** A game's picture on its home card: cards fanned with the table's own faces ("" = face down), two lines of text, or the bottle. */
export type Art = { cards: string[] } | { text: [string, string] } | 'bottle';
/**
 * `turnAt`: server ms when the running clock runs out (null = nothing ticking), for countdowns. `drawing`/`sendDraw`:
 * Draw & Guess's drawing channel.
 */
export type ScreenProps = {
  snap: Snapshot;
  viewer: SeatId;
  sendRules?: (i: RulesIntent) => void;
  hostMenu?: ReactNode;
  turnAt?: number | null;
  drawing?: { turn: number; ops: DrawOp[] } | null;
  sendDraw?: (turn: number, op: DrawOp) => void;
  /** Local play only (/play): undo, restart, a new deal (with these options), back to the setup screen. */
  local?: LocalControls;
};
export type LocalControls = { undoCount: number; undo: (n: number) => void; restart: () => void; newGame: (options: Record<string, unknown>) => void; home: () => void; /** The other player is the computer. */ bot?: boolean; /** Solitaire versus: one fixed deal, so no new game, restart or level; `finish` ends it as it stands. */ versus?: { finish: () => void } };
export type ResultProps = { snap: Snapshot; viewer: SeatId };

interface GameUi<O> {
  art: Art;
  /** Setup controls; none = the game has no options. */
  Options?: ComponentType<OptionsProps<O>>;
  /** Why these options can't start a room yet (shown, and Create is disabled); null = fine. */
  blocked?: (o: O, shared: number | null) => string | null;
  /** Its own screen instead of the card table. */
  Screen?: ComponentType<ScreenProps>;
  /** Shown in the game-over box (games with rounds also get the score sheet). */
  Result?: ComponentType<ResultProps>;
  /** Pass-and-play: the screen runs the passing itself (secrets stay covered), so no "Phone is with" picker. */
  ownPass?: true;
  /** Pass-and-play: who the phone goes to next (null = whoever holds it). */
  handoff?: (snap: Snapshot) => SeatId | null;
  /** The game times its own turns (from its options): Create hides the room's turn timer, which it would ignore. */
  ownClock?: true;
  /** The pack is picked on its own screen, after the settings. */
  packsNext?: true;
  /** Local play saves the game on this device after every move; the setup screen offers Continue. */
  saves?: true;
  /** Local play: the shuffle to deal with (e.g. one known to be winnable); none = a random one. */
  dealRng?: (def: GameDef, seats: Seat[]) => Rng | undefined;
}

/** The same, for callers holding only a game id and raw options (parsed by the game first). */
export interface RegisteredUi extends Omit<GameUi<unknown>, 'Options' | 'blocked'> {
  Options: (p: OptionsProps<Record<string, unknown>>) => ReactNode;
  blocked: (input: Record<string, unknown>, shared: number | null) => string | null;
  /** The game has something to choose before it starts (options or a pack). */
  setup: boolean;
}

function ui<O extends Record<string, unknown>>(game: Game<GameId, O>, { Options, blocked, ...rest }: GameUi<O>): RegisteredUi {
  return {
    ...rest,
    setup: !!Options || isContentGame(game.id),
    Options({ value, onChange, shared }) {
      const p = game.parseOptions(value);
      return (
        <>
          {isContentGame(game.id) && !rest.packsNext && <PackPicker game={game} value={value} onChange={onChange} />}
          {p.ok && Options && <Options value={p.options} onChange={onChange} {...(shared !== undefined ? { shared } : {})} />}
        </>
      );
    },
    blocked(input, shared) {
      const p = game.parseOptions(input);
      return p.ok ? (blocked?.(p.options, shared) ?? null) : p.error;
    },
  };
}

/** A named export of a module, loaded on first render. */
const load = <P,>(get: () => Promise<ComponentType<P>>) => lazy(() => get().then((c) => ({ default: c })));

export const GAME_UI: Record<GameId, RegisteredUi> = {
  scat: ui(gameById('scat'), {
    art: { cards: ['AH', 'KH', '10H'] },
    Options: ScatOptions,
    Screen: load(() => import('../table/Scat').then((m) => m.Scat)),
    Result: load(() => import('../table/Scat').then((m) => m.ScatStandings)),
  }),
  bluff: ui(gameById('bluff'), { art: { cards: ['', '', 'KS'] } }),
  cabo: ui(gameById('cabo'), {
    art: { cards: ['', 'KH', ''] },
    Options: CaboOptions,
    Screen: load(() => import('../table/Cabo').then((m) => m.Cabo)),
    Result: load(() => import('../table/Cabo').then((m) => m.CaboStandings)),
  }),
  'kaali-teeri': ui(gameById('kaali-teeri'), {
    art: { cards: ['AH', '3S', 'KD'] },
    Options: KaaliTeeriOptions,
    // Ended before the first score: the bid and who won it.
    Result: load(() => import('../table/KaaliTeeri').then((m) => m.AuctionOutcome)),
  }),
  elevens: ui(gameById('elevens'), {
    art: { cards: ['4C', '7H', 'JS'] },
    Screen: load(() => import('../table/Elevens').then((m) => m.Elevens)),
    Result: load(() => import('../table/Elevens').then((m) => m.ElevensStandings)),
  }),
  judgement: ui(gameById('judgement'), { art: { cards: ['QC', 'AS', 'KS', '10D'] }, Options: JudgementOptions }),
  hearts: ui(gameById('hearts'), { art: { cards: ['QS', 'AH', '2C'] }, Options: HeartsOptions }),
  spades: ui(gameById('spades'), { art: { cards: ['AS', 'KS', 'QS'] }, Options: SpadesOptions }),
  'go-boom': ui(gameById('go-boom'), {
    art: { cards: ['7H', '7S', 'KH'] },
    Screen: load(() => import('../table/GoBoom').then((m) => m.GoBoom)),
    Result: load(() => import('../table/GoBoom').then((m) => m.GoBoomStandings)),
  }),
  'german-whist': ui(gameById('german-whist'), {
    art: { cards: ['9D', 'QH', 'AS'] },
    Result: load(() => import('../table/Whist').then((m) => m.WhistStandings)),
  }),
  speed: ui(gameById('speed'), {
    art: { cards: ['7H', '8S', '9D'] },
    ownClock: true,
    Screen: load(() => import('../table/Speed').then((m) => m.Speed)),
    Result: load(() => import('../table/Speed').then((m) => m.SpeedStandings)),
  }),
  golf: ui(gameById('golf'), {
    art: { cards: ['KH', '2C', 'KS'] },
    Screen: load(() => import('../table/Golf').then((m) => m.Golf)),
    Result: load(() => import('../table/Golf').then((m) => m.GolfStandings)),
    // Turning up the first two cards, then turns.
    handoff: (snap) => {
      const g = snap.rules?.golf;
      return (g?.step === 'flip' ? g.order.find((s) => g.grids[s]!.filter(Boolean).length < GOLF_FLIPS) : g?.turn) ?? null;
    },
  }),
  'ten-rush': ui(gameById('ten-rush'), {
    art: { cards: ['7S', '3H'] },
    ownClock: true,
    Screen: load(() => import('../table/TenRush').then((m) => m.TenRush)),
    Result: load(() => import('../table/TenRush').then((m) => m.TenRushStandings)),
  }),
  'land-grab': ui(gameById('land-grab'), {
    art: { text: ['That’s 8 rent, please.', 'No Way!'] },
    Screen: load(() => import('../table/LandGrab').then((m) => m.LandGrab)),
    Result: load(() => import('../table/LandGrab').then((m) => m.LandStandings)),
  }),
  'land-grab-cut-throat': ui(gameById('land-grab-cut-throat'), {
    art: { text: ['Your whole bank, please.', 'You owe me one.'] },
    Screen: load(() => import('../table/LandGrab').then((m) => m.LandGrab)),
    Result: load(() => import('../table/LandGrab').then((m) => m.LandStandings)),
  }),
  'four-in-a-row': ui(gameById('four-in-a-row'), {
    art: { text: ['Three in a row…', '…four!'] },
    Options: FourOptions,
    Screen: load(() => import('../table/FourInARow').then((m) => m.FourInARow)),
    Result: load(() => import('../table/FourInARow').then((m) => m.FourStandings)),
    handoff: (snap) => snap.rules?.four?.turn ?? null,
  }),
  goose: ui(gameById('goose'), {
    art: { text: ['A goose! Fly on…', '…into the well.'] },
    Screen: load(() => import('../table/Goose').then((m) => m.Goose)),
    Result: load(() => import('../table/Goose').then((m) => m.GooseStandings)),
    handoff: (snap) => snap.rules?.goose?.turn ?? null,
  }),
  'bagh-chal': ui(gameById('bagh-chal'), {
    art: { text: ['Four tigers.', 'Twenty goats.'] },
    Options: BaghChalOptions,
    Screen: load(() => import('../table/BaghChal').then((m) => m.BaghChal)),
    Result: load(() => import('../table/BaghChal').then((m) => m.BaghStandings)),
    handoff: (snap) => snap.rules?.bagh?.turn ?? null,
  }),
  reversi: ui(gameById('reversi'), {
    art: { text: ['I’m winning 40 to 3!', '…and now I’m not.'] },
    Options: ReversiOptions,
    Screen: load(() => import('../table/Reversi').then((m) => m.Reversi)),
    Result: load(() => import('../table/Reversi').then((m) => m.ReversiStandings)),
    handoff: (snap) => snap.rules?.reversi?.turn ?? null,
  }),
  latrunculi: ui(gameById('latrunculi'), {
    art: { text: ['You’re surrounded.', 'So are you.'] },
    Options: LatrunculiOptions,
    Screen: load(() => import('../table/Latrunculi').then((m) => m.Latrunculi)),
    Result: load(() => import('../table/Latrunculi').then((m) => m.LatrunculiStandings)),
    handoff: (snap) => snap.rules?.latrunculi?.turn ?? null,
  }),
  'sea-battle': ui(gameById('sea-battle'), {
    art: { text: ['B7?', 'Hit!'] },
    Options: SeaBattleOptions,
    Screen: load(() => import('../table/SeaBattle').then((m) => m.SeaBattle)),
    Result: load(() => import('../table/SeaBattle').then((m) => m.SeaBattleResult)),
  }),
  kriegsspiel: ui(gameById('kriegsspiel'), {
    art: { text: ['Dust near the bridge…', '…how many of them?'] },
    Screen: load(() => import('../table/Kriegsspiel').then((m) => m.Kriegsspiel)),
    Result: load(() => import('../table/Kriegsspiel').then((m) => m.KriegResult)),
  }),
  'who-is-it': ui(gameById('who-is-it'), {
    art: { text: ['Do they wear glasses?', 'Is it Asha?'] },
    Options: WhoIsItOptions,
    Screen: load(() => import('../table/WhoIsIt').then((m) => m.WhoIsIt)),
    Result: load(() => import('../table/WhoIsIt').then((m) => m.WhoStandings)),
  }),
  'mansion-of-happiness': ui(gameById('mansion-of-happiness'), {
    art: { text: ['Only the guilty…', '…are punished.'] },
    Screen: load(() => import('../table/Mansion').then((m) => m.Mansion)),
    Result: load(() => import('../table/Mansion').then((m) => m.MansionStandings)),
    handoff: (snap) => snap.rules?.mansion?.turn ?? null,
  }),
  'same-same': ui(gameById('same-same'), {
    art: { text: ['Where is it…', 'Kite!'] },
    Options: SameSameOptions,
    Screen: load(() => import('../table/SameSame').then((m) => m.SameSame)),
    Result: load(() => import('../table/SameSame').then((m) => m.SameStandings)),
  }),
  [LAST_CARD]: ui(gameById(LAST_CARD), { art: { cards: ['t5', 'r5', 'W4'] }, Options: LastCardOptions }),
  'fill-blank': ui(gameById('fill-blank'), {
    art: { text: ['Lunch was ruined by ____.', 'A very confused llama.'] },
    Options: FillBlankOptions,
    blocked: fillBlankBlocked,
    Screen: load(() => import('../table/FillBlank').then((m) => m.FillBlank)),
    Result: load(() => import('../table/FillBlank').then((m) => m.FillBlankStandings)),
  }),
  'truth-or-dare': ui(gameById('truth-or-dare'), {
    art: 'bottle',
    Screen: load(() => import('../table/TruthOrDare').then((m) => m.TruthOrDare)),
    // The screen follows whoever acts next (answerer, then asker).
    handoff: (snap) => snap.turn,
  }),
  'never-have-i-ever': ui(gameById('never-have-i-ever'), {
    art: { text: ['Never have I ever…', 'I have!'] },
    Screen: load(() => import('../table/NeverHaveIEver').then((m) => m.NeverHaveIEver)),
    handoff: nhieHandoff,
  }),
  'would-you-rather': ui(gameById('would-you-rather'), {
    art: { text: ['Would you rather…', 'This or that?'] },
    Screen: load(() => import('../table/WouldYouRather').then((m) => m.WouldYouRather)),
    handoff: nhieHandoff,
  }),
  forehead: ui(gameById('forehead'), {
    art: { text: ['Everyone knows the word…', '…except you.'] },
    Options: ForeheadOptions,
    Screen: load(() => import('../table/Forehead').then((m) => m.Forehead)),
    Result: load(() => import('../table/Forehead').then((m) => m.ForeheadStandings)),
    ownClock: true,
  }),
  charades: ui(gameById('charades'), {
    art: { text: ['Two words. Sounds like…', 'No talking!'] },
    Options: CharadesOptions,
    Screen: load(() => import('../table/Forehead').then((m) => m.Forehead)),
    Result: load(() => import('../table/Forehead').then((m) => m.ForeheadStandings)),
    ownClock: true,
  }),
  'secret-word': ui(gameById('secret-word'), {
    art: { text: ['Describe “beach”…', 'without “sand” or “sea”.'] },
    Options: SecretWordOptions,
    Screen: load(() => import('../table/Forehead').then((m) => m.Forehead)),
    Result: load(() => import('../table/Forehead').then((m) => m.ForeheadStandings)),
    ownClock: true,
  }),
  fishbowl: ui(gameById('fishbowl'), {
    art: { text: ['Describe it. One word.', 'Now act it!'] },
    Options: FishbowlOptions,
    Screen: load(() => import('../table/Forehead').then((m) => m.Forehead)),
    Result: load(() => import('../table/Forehead').then((m) => m.ForeheadStandings)),
    ownClock: true,
  }),
  'draw-guess': ui(gameById('draw-guess'), {
    art: { text: ['Is it… a cat?', 'A tiger! ✓'] },
    Options: DrawGuessOptions,
    Screen: load(() => import('../table/DrawGuess').then((m) => m.DrawGuess)),
    Result: load(() => import('../table/DrawGuess').then((m) => m.DrawGuessStandings)),
    ownClock: true,
  }),
  'name-place-animal-thing': ui(gameById('name-place-animal-thing'), {
    art: { text: ['N: Neha. P: Paris…', 'Stop! Pens down.'] },
    Options: NameplaceOptions,
    Screen: load(() => import('../table/Nameplace').then((m) => m.Nameplace)),
    Result: load(() => import('../table/Nameplace').then((m) => m.NameplaceStandings)),
    ownClock: true,
  }),
  'hot-seat': ui(gameById('hot-seat'), {
    art: { text: ['What would Asha pick?', 'Everyone guesses.'] },
    Options: HotSeatOptions,
    Screen: load(() => import('../table/HotSeat').then((m) => m.HotSeat)),
    Result: load(() => import('../table/HotSeat').then((m) => m.HotSeatStandings)),
    ownClock: true,
  }),
  'two-truths': ui(gameById('two-truths'), {
    art: { text: ['I’ve met a celebrity.', 'Truth or lie?'] },
    Options: TwoTruthsOptions,
    Screen: load(() => import('../table/TwoTruths').then((m) => m.TwoTruths)),
    Result: load(() => import('../table/TwoTruths').then((m) => m.TwoTruthsStandings)),
    ownClock: true,
  }),
  trivia: ui(gameById('trivia'), {
    art: { text: ['Capital of Australia?', 'A, B, C or D?'] },
    Options: TriviaOptions,
    Screen: load(() => import('../table/Trivia').then((m) => m.Trivia)),
    Result: load(() => import('../table/Trivia').then((m) => m.TriviaStandings)),
    ownClock: true,
  }),
  'most-likely-to': ui(gameById('most-likely-to'), {
    art: { text: ['Who is most likely to…', 'Everyone points at you.'] },
    Options: MostLikelyToOptions,
    Screen: load(() => import('../table/MostLikelyTo').then((m) => m.MostLikelyTo)),
    Result: load(() => import('../table/MostLikelyTo').then((m) => m.MostLikelyToStandings)),
  }),
  imposter: ui(gameById('imposter'), {
    art: { text: ['Your word is “Sky”', '…or is it?'] },
    Options: ImposterOptions,
    Screen: load(() => import('../table/Imposter').then((m) => m.Imposter)),
    Result: load(() => import('../table/Imposter').then((m) => m.ImposterStandings)),
    ownClock: true,
    ownPass: true,
    packsNext: true,
    // Looking goes round the table; a caught Mr. White guesses; the rest is the host's phone.
    handoff: (snap) => {
      const t = snap.rules?.imposter;
      if (!t) return null;
      if (t.step === 'look') return t.alive.find((s) => !t.seen.includes(s)) ?? null;
      if (t.step === 'guess') return t.last?.seat ?? null;
      return snap.seats.find((s) => s.role === 'gm')?.id ?? null;
    },
  }),
  'the-lobbyist': ui(gameById('the-lobbyist'), {
    art: { text: ['You said yes.', 'Now argue for no.'] },
    Options: LobbyistOptions,
    Screen: load(() => import('../table/Lobbyist').then((m) => m.Lobbyist)),
    Result: load(() => import('../table/Lobbyist').then((m) => m.LobbyistStandings)),
    ownClock: true,
  }),
  mafia: ui(gameById('mafia'), {
    art: { text: ['Night falls.', 'Who is the mafia?'] },
    Options: MafiaRoles,
    Screen: load(() => import('../table/Mafia').then((m) => m.Mafia)),
    Result: load(() => import('../table/Mafia').then((m) => m.MafiaWinner)),
  }),
  housie: ui(gameById('housie'), {
    art: { text: ['Number 47!', 'Full house!'] },
    Options: HousieOptions,
    Screen: load(() => import('../table/Housie').then((m) => m.Housie)),
    Result: load(() => import('../table/Housie').then((m) => m.HousieWinners)),
  }),
  klondike: ui(gameById('klondike'), {
    art: { cards: ['KS', 'QH', 'JC', '10H'] },
    Options: SolitaireOptions,
    Screen: load(() => import('../solitaire/Solitaire').then((m) => m.Solitaire)),
    saves: true,
    dealRng: (def, seats) => winnableRng(def, seats),
  }),
};

/** The web side of the game a definition belongs to; null for a custom definition (it plays on the card table). */
export function uiOfDef(def: Pick<GameDef, 'id'>): RegisteredUi | null {
  const g = gameOfDef(def.id);
  return g ? GAME_UI[g.id] : null;
}
