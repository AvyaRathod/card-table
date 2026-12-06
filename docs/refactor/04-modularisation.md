# Modularisation: final report

Start of this task: 53 test files, 455 tests (after refactor v1, `03-final-report.md`). Now: **54 files, 469 tests, all pass**. `pnpm typecheck` is clean and `next build` passes. Nothing is committed or deployed.

## 1. Summary
- **Stage 1 (frontend registry):** Home, Create, pass-and-play, the live table and the play page now read every per-game piece from the web registry `apps/web/src/games/registry.tsx`, keyed by `GameId`. That covers art, options, the validation block, the screen, the result panel and hand-off. Instructions come from the game registry and follow explicit variation inheritance.
- **Stage 2 (rules pattern registry):** the card patterns are now modules behind a typed contract with declared capabilities: free, draw-discard, play-or-draw, play-and-claim, trick, and the auction and bids contracts. `machine.ts` has no pattern lists left (about 1200 → 730 lines).
- **Stage 3 (shared party UI):** eight primitives in `apps/web/src/table/party.tsx`. All five party screens use them, with identical markup and classes.
- **Stage 4 (Most Likely To):** built only through the registries and contracts. No server, room, WebSocket or persistence code changed.

## 2. Validation
- `npx vitest run` and `pnpm typecheck` ran after every migration step. `next build` ran at the end of Stages 1 and 4.
- Behaviour guards, all unchanged and passing:
  - existing card-game suites: Kaali Teeri, Judgement, Last Card, Crazy Eights, the library fixtures;
  - server room tests;
  - e2e simulations;
  - party screen tests.
- **Browser QA (2026-12-06):** done in Chrome on three simulated 390 px phones (separate origins) against a local Worker and the production build; no physical phones. Covered:
  - lazy loading;
  - the variation picker;
  - Most Likely To end to end, including reconnect, timeout, removal and ties;
  - Truth or Dare hand-off.
  - It found two bugs, both fixed: "You wins" grammar, and a removed player shown as "s2" in the standings. Results and the method are in `docs/new-game-checklist.md`.

## 3. Files
| Area | Files |
|---|---|
| Web registry | new `games/registry.tsx` and `games/registry.test.ts`. Removed `table/screens.tsx` and its test. Updated `LiveTable`, `play/page`, `Home`, `Create`, `PlaySetup`, `lobby/config.ts`, `lobby/GameOptions.tsx`, `profile.ts`, `KaaliTeeri.tsx` (`AuctionOutcome`) |
| Instructions | `templates/src/howToPlay.ts` (the `HELP` map); `registry.ts` (`help`, `variantHelp` with `'inherit'`, `oldDefHelp`, `defineGame` exported) |
| Rules | `eval.ts` (`Flow`, `ledCard`, `othersThan`); `machine.ts`; `patterns/contract.ts` (`CardPattern`, `TrickContract`, clocks); `patterns/index.ts` (`CARD`, `CONTRACTS`, `CARD_CLOCKS`). New pattern files: `free`, `drawDiscard`, `playOrDraw`, `playAndClaim`, `trick`, `auction`, `bids`, `mlt` |
| Party UI | new `table/party.tsx`. Migrated `TruthOrDare`, `NeverHaveIEver`, `FillBlank`, `Mafia`, `Housie` |
| Most Likely To | `schema/src/rules.ts`; `templates/src/{mostLikelyTo,games,howToPlay,registry}.ts`; `rules/src/{machine,eval,index}.ts` and `patterns/{contract,index,mlt}.ts`; `web/games/registry.tsx`, `lobby/GameOptions.tsx`, new `table/MostLikelyTo.tsx` |
| Tests | new: `rules/test/mlt.test.ts`. Extended: `pattern-registry` (card registry, capabilities, clocks, deterministic replay), `templates/registry` (instruction coverage in both directions), `server/privacy` (three-phone Most Likely To), `web/table/Party` (Most Likely To screen) |

## 4. Architecture now
- **One game, two registries.**
  - `templates/src/registry.ts` holds the rules-side facts: metadata, availability, options schema with defaults, builder, variations, aliases, packs, instructions.
  - `web/games/registry.tsx` holds the UI-side facts: art, Options, the validation block, Screen (lazy), Result (lazy), hand-off.
  - Both are `Record<GameId, …>`, so a game missing from either does not compile.
- **Instructions:** every variation must either give its own sheet or say `'inherit'`, or `defineGame` throws. A missing sheet throws an explicit error naming the game and the definition.
- **Rules:** the machine keeps the shared flow (turns, rounds, rule firing, enforcement, scoring sheets) and calls per-pattern hooks.
  - Card pattern hooks: `allowed`, `refusal`, `start`, `firstLead`, `beforeRules`, `afterRules`, `afterMove`, `intent`, `timeout`.
  - Trick contract hooks: `allowed`, `intent`, `score`, `timeout`.
  - Capabilities each pattern declares: `unrestricted`, `failOpen`, `stuck`, `clock`.
  - Patterns reach the shared flow through `run.flow`, which the machine injects, so pattern modules never import the machine (no import cycle).

## 5. Removed duplication and lists
- **Removed from `machine.ts`:**
  - the `p.pattern === …` branches in `allowedIntents`, `patternViolation`, `defaultZones`, `startTurn`, `firstLead`, `beginRound` and `onPlayerMove`;
  - the hard-coded clocks in `deadline` (window, pick);
  - the timeout branches in `skipTurn`;
  - the auction and bids intent cases;
  - the `if (rs.auction) … if (rs.bids)` scoring.
- `PARTY_SCREENS`, the separate `GAME_OPTIONS` and `ART` maps, and Home's hard-coded Last Card variation picker are gone. Any game that declares variations now gets the picker, and the saved preference is stored per game.
- Party screens: the rules-sheet state, top bar, player chips, status line, prompt card, answer cards, action dock, vote list, standings and recap now each exist once.

## 6. Preserved behaviour
- **Event order:** code was moved verbatim, and hooks run where the old branches ran.
- **Determinism:** no `Math.random`. A new test replays Kaali Teeri through the bid, trump and partner timeouts twice and gets identical events and state. Most Likely To prompt order is replay-stable.
- **Privacy:** per-seat fields are still declared on the schema; the new `ballots` field is one more `perSeat` declaration.
- **Player departure, host change and deadlines:** existing tests pass unchanged. Most Likely To removes a departed player's vote, and any vote cast for them. The host's Next button follows `isGm`, so it moves with a host change.

## 7. Most Likely To
- **Flow:** a prompt from the original 60-prompt pack. Everyone secretly votes for one other player: no self-votes, one vote per round, server-validated. When all have voted, or the clock runs out (`turnSeconds ?? 60`), every vote is shown. The most votes win the round, and ties share it. The host moves on. After the configured number of rounds (3–30, default 10), the most rounds won takes the game.
- **Prompts:** dealt from a seeded shuffle, with no repeats until the pack runs out.
- **Public view:** prompt, step, who has voted (and so the count), whether the round is revealed, scores. Your own ballot goes to your phone only.
- **What it needed:** no new intent types. It reuses `target` (already secret in `RULES_ACTIONS`) and `done`. No server code, hard-coded ids outside the registries, pattern lists or privacy key lists.
- **Online only:** secret votes need one phone each.

## 8. Deviations and decisions
- **No JudgingPanel and no shared hooks.** Only Fill the Blank judges, and the per-screen effects are one line each, so neither met the "only where genuinely reused" bar.
- **The answer-submission primitive is `ChoiceCard` plus `ActionDock`,** not one component, because the submit flows differ per game.
- **Auction and bids are `TrickContract` modules plugged into `trick`,** not separate patterns, because in the schema they are options of `trick`.
- **Three inventory tests had to be updated for the new game:** the registry id list, the party pattern list and the per-seat key list. They exist to catch missed registrations.

## 9. Remaining technical debt
- **`patternOf` still parses each schema turn shape,** and the `Pattern` union, the `RulesState` slice and `PartyName` are written by hand. Each new pattern means four small edits that the compiler enforces. They could be derived from the schema's `TurnDef` later.
- **Most Likely To gaps from QA:** no countdown during the vote (party screens get no event log), and play continues below 3 players after a removal.
- **Carried over from v1:**
  - `bet-round` has no machine;
  - timing-based lobby tests that can fail under full-suite load ("removed mid-game"; in the last run, "Copy link shows Copied ✓"). Both pass when run alone (3 of 3 runs) and are not related to this work;
  - test-only exports in templates.

## 10. Adding the next game
**Using an existing pattern** (for example a new text-deck party game, or a card game on `trick`): **4–6 files, all TypeScript.**
1. `packages/templates/src/<pack>.ts`: its content pack (text games only).
2. `packages/templates/src/games.ts`: the definition builder.
3. `packages/templates/src/howToPlay.ts`: one `HowToPlay` sheet, added to `HELP`.
4. `packages/templates/src/registry.ts`: one `defineGame({…})`.
5. `apps/web/src/games/registry.tsx`: one entry with art, plus Options, Screen and Result if it has them.
6. `apps/web/src/lobby/GameOptions.tsx`: an options component, only if it has options.
7. Plus one line in the id list in `templates/test/registry.test.ts`.

Steps 4 and 5 fail to compile until both are present. The registry tests check that the definition parses, that its help covers every zone in both directions, and that links round-trip.

**With a new pattern** (what Most Likely To took): **15 files: 11 modified and 4 new.**
- Source, 10 modified (all TypeScript):
  - `schema/src/rules.ts`: turn shape, view slice, and `perSeat` for any secret field;
  - rules: `machine.ts` (union and `patternOf` case), `eval.ts` (state slice), `patterns/contract.ts` (name), `patterns/index.ts` (registration);
  - templates: `games.ts`, `howToPlay.ts`, `registry.ts`;
  - web: `games/registry.tsx`, `lobby/GameOptions.tsx`.
- Source, 3 new: `templates/src/<pack>.ts`, `rules/src/patterns/<name>.ts`, `web/src/table/<Name>.tsx`.
- Tests: one new rules test file, plus additions to the server privacy test, the web screen test and the three inventory lists.
- Not touched: the server, room, transport, persistence, engine and redaction code.
