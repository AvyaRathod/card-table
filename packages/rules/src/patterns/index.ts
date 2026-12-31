import type { RulesState } from '../eval';
import type { Pattern } from '../machine';
import { auction } from './auction';
import { bagh } from './bagh';
import { battle } from './battle';
import { boom } from './boom';
import { cabo } from './cabo';
import { bids } from './bids';
import { hearts } from './hearts';
import type { CardName, CardPattern, Clock, PartyDef, PartyName, PartyPattern, TrickContract } from './contract';
import { drawDiscard } from './drawDiscard';
import { elevens } from './elevens';
import { four } from './four';
import { free } from './free';
import { goose } from './goose';
import { golf } from './golf';
import { krieg } from './krieg';
import { land } from './land';
import { whist } from './whist';
import { who } from './who';
import { reversi } from './reversi';
import { same } from './same';
import { hotseat } from './hotseat';
import { draw } from './draw';
import { klondike } from './klondike';
import { trivia } from './trivia';
import { twotruths } from './twotruths';
import { housie } from './housie';
import { judge } from './judge';
import { imposter } from './imposter';
import { latrunculi } from './latrunculi';
import { lobbyist } from './lobbyist';
import { mafia } from './mafia';
import { guess } from './guess';
import { mansion } from './mansion';
import { mlt } from './mlt';
import { nhie } from './nhie';
import { npat } from './npat';
import { playAndClaim } from './playAndClaim';
import { playOrDraw } from './playOrDraw';
import { speed } from './speed';
import { scat } from './scat';
import { spin } from './spin';
import { ten } from './ten';
import { trick } from './trick';

/** Every party pattern, by name. A name in PartyName without a pattern here does not compile. */
const PARTY: { [N in PartyName]: PartyPattern<N> } = { scat, judge, spin, nhie, mafia, housie, mlt, guess, npat, hotseat, twotruths, trivia, draw, klondike, speed, elevens, golf, ten, boom, four, battle, who, same, land, cabo, imposter, lobbyist, goose, bagh, reversi, mansion, latrunculi, krieg };
const ALL = Object.values(PARTY);

export const isParty = (p: Pattern): p is PartyDef<PartyName> => Object.hasOwn(PARTY, p.pattern);
export const partyFor = <N extends PartyName>(name: N): PartyPattern<N> => PARTY[name];
/** The party pattern this rules state belongs to, if any. */
export const partyOf = (rs: RulesState) => ALL.find((m) => m.owns(rs)) ?? null;

/** Every card pattern, by name (same rule). */
const CARD: { [N in CardName]: CardPattern<N> } = { free, 'draw-discard': drawDiscard, 'play-or-draw': playOrDraw, 'play-and-claim': playAndClaim, trick };
export const cardFor = <N extends CardName>(name: N): CardPattern<N> => CARD[name];

/** A trick game's contracts; at most one owns a rules state. */
const CONTRACTS: readonly TrickContract[] = [auction, bids, hearts, whist];
export const contractOf = (rs: RulesState) => CONTRACTS.find((c) => c.owns(rs)) ?? null;

/** The clocks card patterns and contracts declare (each reads only its own state; party clocks go through partyOf). */
export const CARD_CLOCKS: readonly Clock[] = [...Object.values(CARD), ...CONTRACTS].flatMap((m) => (m.clock ? [m.clock] : []));

export { type CardName, type CardPattern, type PartyName, type PartyPattern, type TrickContract, CHALLENGE_SECONDS, NO_CLOCK } from './contract';
export { PICK_SECONDS, defaultPartners } from './auction';
export { bidPoints, hookBan } from './bids';
