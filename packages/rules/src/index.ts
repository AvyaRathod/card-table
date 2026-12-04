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
  bidPoints,
  hookBan,
  CHALLENGE_SECONDS,
  HAND_SIZE,
  JUDGE_SECONDS,
  RANDO,
  SUBMIT_SECONDS,
  NEXT_ROUND_SECONDS,
  PICK_SECONDS,
  deadline,
  defaultPartners,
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
export { type RuleIntent, type RulesState, teamOf, trickWinner } from './eval';
export { minDeadwood, teenPattiScore } from './forms';
export { Amount, CardOrder, Cond, Effect, Rule, TurnDef } from '@cardtable/schema';
