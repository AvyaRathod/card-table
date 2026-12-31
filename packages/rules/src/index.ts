// Rules engine (Lane I): turn patterns as phase machines (I1) and the rule-block evaluator with Block/Warn/Note (I2).
// The vocabulary (Zod) lives in @cardtable/schema (src/rules.ts) to avoid a package cycle; this package evaluates it.
export {
  type Allowed,
  type Pattern,
  type RulesIntent,
  type RulesIntentResult,
  type RulesOut,
  type Verdict,
  type AuctionDef,
  type BidsDef,
  NEXT_ROUND_SECONDS,
  deadline,
  actionOf,
  afterEvent,
  skipTurn,
  viewOf,
  allowedIntents,
  applyRulesIntent,
  checkIntent,
  hasLegalPlay,
  initRules,
  notesOf,
  patternOf,
  startRules,
} from './machine';
export { strength } from './cards';
export { SCAT_REVEAL_SECONDS, scatBest, scatPoints } from './patterns/scat';
export { HAND_SIZE, JUDGE_SECONDS, RANDO, SUBMIT_SECONDS } from './patterns/judge';
export { OPTIONS, REDRAWS, spinResult } from './patterns/spin';
export { mafiaCounts } from './patterns/mafia';
export { imposterCounts } from './patterns/imposter';
export { DEAD_SECONDS } from './patterns/lobbyist';
export { bingoCard, bingoLines, housieTicket, prizeNumbers } from './patterns/housie';
export { VOTE_SECONDS, tally } from './patterns/mlt';
export { nextGuesser } from './patterns/guess';
export { npatPoints, normalAnswer } from './patterns/npat';
export { HOTSEAT_SECONDS } from './patterns/hotseat';
export { TT_VOTE_SECONDS } from './patterns/twotruths';
export { triviaRight } from './patterns/trivia';
export { GUESS_MAX } from './patterns/draw';
export { SPEED_FLIP_SECONDS, SPEED_HAND, SPEED_IDLE_SECONDS, speedFits } from './patterns/speed';
export { elevensLocked, elevensTakes } from './patterns/elevens';
export { GOLF_FLIPS, golfPairs, golfPoints, golfScore } from './patterns/golf';
export { BEATEN, TEN_COUNT_SECONDS, TEN_DROP_SECONDS, tenPair } from './patterns/ten';
export { boomFits } from './patterns/boom';
export { GEESE, GOOSE_END, goosePath, twoDice } from './patterns/goose';
export { BAGH_EATEN, BAGH_GOATS, type BaghMove, type BaghSide, baghAfter, baghLegal, baghMoves, baghSide, baghTrapped } from './patterns/bagh';
export { REVERSI_MIDDLE, REVERSI_SIZE, reversiCatch, reversiMoves } from './patterns/reversi';
export { MANSION_CRIMES, MANSION_END, MANSION_SENDS, MANSION_VICES, MANSION_VIRTUES } from './patterns/mansion';
export { type LatBoard, LAT_QUIET, LAT_SIZE, LAT_SOLDIERS, latAgain, latAll, latHeld, latLeft, latMoves, latStep } from './patterns/latrunculi';
export * from './patterns/krieg';
export { FOUR_COLS, FOUR_ROWS, fourLine } from './patterns/four';
export { BATTLE_SHIPS, BATTLE_SIZE, fleetProblem, shipArea, shipCells } from './patterns/battle';
export { SAME_LOCK_MS, SAME_SECONDS, sameMatch, sameSymbols } from './patterns/same';
export { WHO_FACES, WHO_TRAITS, type WhoFace } from './whoFaces';
export { IOUS, LAND_HAND, LAND_PLAYS, LAND_SETS, landPayment, landRent, landValue } from './patterns/land';
export { CABO_PENALTY, CABO_KAMIKAZE, caboAction, caboValue } from './patterns/cabo';
export * as Klondike from './klondike';
export {
  type CardName,
  type CardPattern,
  type PartyName,
  type PartyPattern,
  type TrickContract,
  CHALLENGE_SECONDS,
  NO_CLOCK,
  PICK_SECONDS,
  bidPoints,
  cardFor,
  defaultPartners,
  hookBan,
  isParty,
  partyFor,
} from './patterns';
export { type RuleIntent, type RulesState, teamOf, trickWinner } from './eval';
export { minDeadwood, teenPattiScore } from './forms';
export { Amount, CardOrder, Cond, Effect, Rule, TurnDef } from '@cardtable/schema';
export { playsToLast } from './eval';
