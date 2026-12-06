# Stages 2–4: privacy, intents, game registry, configuration

## Stage 2 (safety)
- Per-seat privacy is declared on the schema: `perSeat(...)` marks a `RulesView` field; `redactRulesView` keeps only the viewer's entry of every marked field. `ownSecret` (hard-coded key list) is gone. A test fails if a new top-level record is not marked.
- Server intent routing uses `ROOM_INTENT_TYPES` / `RULES_INTENT_TYPES`, derived from the zod unions.
- Action visibility is one table, `RULES_ACTIONS` (schema): what others see of each rules intent and whether it gets a log line. `actionOf` (server) and `describe` (web log) both read it.
- Items 4–5 (unknown ids, server allow-list) needed the registry and landed in Stage 3.

## Stage 3 (registry) — `packages/templates/src/registry.ts`
- `GAMES`: one `defineGame` per game: id, name, pitch, category, online/local availability, zod options (strict, all defaulted), build, variants (option `variant`), aliases (old ids), legacy link params, shared answer cards, packs, table hints, version. `GameId` and `OptionsOf<Id>` are derived types.
- `resolveGame(id, options, mode)`: the only way from id + options to a definition. Unknown id, wrong mode (Solitaire online; Fill the Blank / Mafia / Housie on one phone) and invalid options are errors. No fallback game.
- `gameOfDef`, `knownDef`, `rulesFor`, `packFor`: exact ids (game, variation, alias) only; prefix matching removed.
- Server: `POST /rooms {game, options, …}`; the definition is built on the server. Client-sent definitions are ignored. Custom definitions (tests, simulation) go straight to the Durable Object's `create`, which no client can reach.
- Web: `GAME_OPTIONS: Record<GameId, …>` (options UI + create blockers) and Home `ART: Record<GameId, …>`; a registered game without either does not compile. Hints come from the game's `tableHints`; text from `packFor`.

## Stage 4 (configuration) — `apps/web/src/lobby/config.ts`
- Create, pass-and-play, the home sheet and old `?p=` links all resolve through `resolveGame`.
- Links: `?t=<game>&o=<json>` for any game (only non-default options); old Judgement / Kaali Teeri / Last Card parameters still read. Unreadable or invalid link options are shown as errors.
- Saved prefs: new `options` per game; the old flat `opts` is converted per game. Saved options a newer version rejects start from defaults (device leftovers, not a user request) — the one deliberate non-error.

## Behaviour changes
- Solitaire is no longer offered in online Create (one player; the server refuses it).
- Unknown game ids show an error with a link home instead of opening Solitaire.
- `/play` with no game and no last game shows "No game picked."

## Stage 5 (rules patterns) — `packages/rules/src/patterns/`
- `contract.ts`: `PartyPattern<N>`: name, zones, `owns(rs)`, `moveHint`, `start`, `allowed`, `event`, `intent`, `view`, and two capabilities, `deadline` (its clock, `NO_CLOCK`, or null = the machine's default) and `timeout`.
- `judge.ts`, `spin.ts`, `nhie.ts`, `mafia.ts`, `housie.ts`: each pattern's code moved out of `machine.ts` unchanged (judge's `submit`/`pick` moved from the machine's switch into `judge.intent`).
- `index.ts`: `{ [N in PartyName]: PartyPattern<N> }` (a missing module does not compile), `isParty`, `partyFor`, `partyOf`.
- `machine.ts` (1897 → ~1190 lines) no longer lists party patterns in `defaultZones`, `allowedIntents`, `patternZones`, `patternViolation`, `beginRound`, `afterEvent`, `deadline`, `viewOf`, `skipTurn`, `applyRulesIntent`. Only `patternOf` (reading the schema's turn shape) names them.
- Shared helpers the patterns need moved to `eval.ts`: `isGm`, `slots`, `refill`, and `Run.giveTurn` (the machine's turn hand-off, supplied by `newRun`, so patterns never import the machine).
- Card patterns (`free`, `draw-discard`, `play-or-draw`, `play-and-claim`, `trick`) stay in the machine: they share the turn flow and the rule evaluator.

## Stage 6 (UI and content registration)
- `apps/web/src/table/screens.tsx`: `{ [N in PartyName]: PartyScreen }`: each party pattern's screen, game-over result and pass-and-play hand-off (`follow`). `LiveTable` and `/play` look it up; the five `isX` pattern helpers, the screen if-chain, the result panels by rules slice and the hand-off by pattern name are gone.
- Text packs: `packFor(def)` (the game's declared packs) replaced `PACKS ?? TOD_PACKS ?? NHIE_PACKS`.
- Home pitch → registry `pitch`; art → `ART: Record<GameId, …>`; the `local` deny list → registry `local`; Create's Fill the Blank checks → registry `sharedCards` and the options UI's `blocked`; Room → `knownDef`; hints → `tableHints`.
- Old saved prefs: each game converts its own (`legacyPrefs` beside `legacyParams`).
- Left on purpose: counter ids (`chips`, `pot`, `score`) in `Table.tsx` are table conventions any definition can use, not game ids; card-pattern helpers in `model.ts` (`claimPattern`, `trickPattern`, `liarPattern`) read a definition's turn shape, which custom definitions also have.

## Stage 7 (cleanup)
- `bet-round`: `patternOf` handles every schema pattern by name (no `default`, so a new schema pattern without a machine case does not compile). `bet-round` still plays as free play (it has no machine; rule-library fixture 01 uses it), but `startRules` now logs "betting turns are not built yet…" instead of running silently. No registered game uses it, and the server only starts registered games.
- Removed the unused default-option constants `lastCardColour`, `fillBlank`, `truthOrDare`, `neverHaveIEver` (each game's registry `def` is the default).
- Kept on purpose: `lastCard`, `lastCardStack`, `lastCardDrawUntil` (rules tests for stacking and draw-until on a standard deck; `lastCard` is also the "Classic (playing cards)" variation), `bluffPlain` (e2e simulation of a rule-less table), `bestHand`/meld conditions (rule-library tests), help entries for the old Last Card ids (rooms created before the variation picker still show the right rules).
- No Solitaire fallback remains: the only `solitaire` references are its definition, its help and its `tableHints` tag.
