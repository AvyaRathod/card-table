# Refactor: final report (Stage 8)

Baseline `8612929`: 47 test files, 425 tests. Now: **53 files, 454 tests, all pass**; `pnpm typecheck` clean (schema, engine, templates, rules, server, e2e, web); `next build` passes. Stage details: `01-baseline.md`, `02-registry.md`. Nothing committed.

## Validation
- Automated: full `npx vitest run` and `pnpm typecheck` after every stage.
- Browser smoke test (pass-and-play, Next dev server): Home cards and sheets (Mafia offers online only; Truth or Dare offers both); `?t=…&o=…` link preselects options; old `?rounds=&max=` and `?p=` links; unknown game, wrong mode, unreadable and invalid options each show an error; Truth or Dare runs on its registered screen, the phone follows answerer then asker, card text renders from the game's pack.
- Two defects found by that test and fixed: an old-id link (`t=last-card-stack`) lost its variation; invalid-option errors showed raw zod formatting.

## Files changed (56)
| Area | Files |
|---|---|
| Schema | `schema/src/rules.ts` (visibility registry, `RULES_ACTIONS`, `RULES_INTENT_TYPES`), `schema/src/state.ts` (`ROOM_INTENT_TYPES`) |
| Engine | `engine/src/engine.ts` (redaction via `redactRulesView`) |
| Rules | `rules/src/machine.ts` (−820 lines), new `rules/src/patterns/{contract,index,judge,spin,nhie,mafia,housie}.ts`, `eval.ts` (shared helpers), `index.ts` |
| Templates | `index.ts` → `games.ts` (moved), new `registry.ts`, `howToPlay.ts`, `package.json` (zod) |
| Server | `src/index.ts` (POST /rooms by game id), `src/room.ts` (derived intent sets) |
| Web | new `lobby/config.ts`, `table/screens.tsx`; rewritten `lobby/GameOptions.tsx`; `Create`, `PlaySetup`, `play/page`, `Home`, `Room`, `api`, `profile`, `LiveTable`, `hints`, `model`, `FillBlank` and the four party screens |
| Tests | new: `schema/test/{visibility,intents}`, `server/test/privacy`, `templates/test/registry`, `rules/test/pattern-registry`, `web/table/screens`; updated: server helpers, room, cards, lobby, variants, templates, e2e bugs/sim |

## Architectural changes
1. **Game registry** (`templates/src/registry.ts`): one `defineGame` per game is the source of truth for metadata, availability, options (strict zod with defaults), definition builder, variations, old ids, old link params, old saved prefs, packs, hints, version. `GameId`/`OptionsOf<Id>` are derived types.
2. **One resolver**: `resolveGame(id, options, mode)` used by the server, Create, pass-and-play, the home sheet, links and saved prefs.
3. **Party pattern registry** (`rules/src/patterns`): typed `PartyPattern<N>` contract with capabilities (`deadline`, `timeout`); the machine dispatches through it.
4. **Web registries**: `GAME_OPTIONS` and `ART` (`Record<GameId, …>`), `PARTY_SCREENS` (`{[N in PartyName]: …}`).
5. **Declarative privacy**: `perSeat(...)` on the schema; redaction derives the key list.

## Removed duplication
- Intent routing sets in `room.ts` (now from the zod unions); the hidden-action list in `model.ts` (now `RULES_ACTIONS`).
- `defFor` and the `?p=` link builder (two if-chains) → `resolveGame`.
- `PITCH`, `local` deny list, `lastCardById`, `gameId`, `withVariant`, `tooFewCards`, `DEFAULT_OPTS`, flat `GameOpts`.
- `PACKS ?? TOD_PACKS ?? NHIE_PACKS` → `packFor`; prefix-matched help → exact ids.
- Ten party-pattern lists in `machine.ts`; the screen if-chain, result panels and hand-off logic in the web app; five `isX` helpers.
- Unused default constants `lastCardColour`, `fillBlank`, `truthOrDare`, `neverHaveIEver`.

## Security improvements
- **The server no longer runs client-sent game definitions.** `POST /rooms` takes `{game, options}`; the server builds the definition from the registry. Unknown games, games not playable online, and invalid options are 400s. (Before: any schema-valid definition ran.)
- Per-seat rules fields are protected by declaration; a new seat-keyed record that is not declared fails a test.
- Intent routing can't drift from the schema; unknown intent types are rejected.
- Regression tests through the real room: Mafia roles, Housie tickets, hidden night picks and marks, reconnect snapshots, and an automatically protected new private field.

## Behaviour changes (intended)
- Solitaire is not offered for online rooms (one player; the server refuses it).
- Unknown games and invalid link options show an error with a link home, never Solitaire.
- `bet-round` definitions log "betting turns are not built yet…" instead of silently playing free.

## Deviations from the plan
- Stage 2 items 4–5 (unknown ids, server allow-list) landed in Stage 3: they needed the registry.
- Saved options a newer version rejects reset to defaults rather than erroring: they are device leftovers the player can't fix. This is the one deliberate non-error.

## Remaining technical debt
- **Deploy note:** web and server must ship together (they do: one Worker). A browser still running the previous cached build would send the old `{def}` body and get "missing game" until it reloads.
- `bet-round` has no machine (Phase 4).
- Card patterns (`free`, `draw-discard`, `play-or-draw`, `play-and-claim`, `trick`) are still interleaved in `machine.ts` (~1200 lines); `patternOf` still names every pattern (it parses the schema's turn shape).
- Test-only exports in templates: `lastCardStack`, `lastCardDrawUntil`, `bluffPlain`.
- Option UIs, art and party screens are compile-checked for presence, not visually tested per game.
- Known flaky test (pre-existing): `lobby.test.tsx` "removed mid-game" under full-suite load.

## Adding a new game
1. **Definition**: a builder in `packages/templates/src/games.ts` returning a `GameDef` (options as parameters).
2. **Help**: an entry in `howToPlay.ts` under the definition's id (and each variation's), naming every zone.
3. **Register**: a `defineGame({...})` in `GAMES` (`registry.ts`): id, name, pitch, category, `online`/`local`, a strict zod `options` object with defaults, `build`, and as needed `variants`, `packs`, `tableHints`, `sharedAnswers`.
4. **Web**: add the id to `GAME_OPTIONS` (`lobby/GameOptions.tsx`, `ui(gameById(id), {})` if no options) and to `ART` (`home/Home.tsx`). Both fail to compile until you do.
5. **Run the tests**: the registry test checks the definition parses, its help covers every zone, links round-trip, and availability is set.

**If it needs a new party pattern**, also:
1. Schema: add it to `TurnPatternName` and `TurnDef`; add its slice to `RulesView` (mark seat-keyed fields `perSeat`) and `RulesState`.
2. Intents: add new rules intents to `RulesIntent`, then to `RULES_ACTIONS` (compile error until you do).
3. Rules: add a `patternOf` case (compile error), a `PartyPattern` module in `rules/src/patterns/`, and its entry in `PARTY` (compile error).
4. Web: add its screen to `PARTY_SCREENS` (compile error).
5. Tests: add privacy tests for any secret fields.
