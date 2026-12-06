# Refactor baseline (Stage 1)

Commit `8612929`. No code changed for this report.

## Test baseline

- `npx vitest run` (root, projects `packages/*`, `apps/*`, `e2e`): **47 files, 425 tests, all pass.**
- `pnpm typecheck`: clean in schema, engine, templates, rules, server, e2e, web.
- Known flaky: `lobby.test.tsx` "removed mid-game" can fail under full-suite load; passes alone.

## 1. Game registration flow

`packages/templates/src/index.ts:518` `templates` is the only list. Everything else keys off string ids:

| Consumer | How it finds a game |
|---|---|
| Create, Room lobby, Rules sheet | `templates.find(id)` |
| Room lobby, variant ids | `lastCardById` (`lobby/GameOptions.tsx:12`) |
| Home pitch / art | `PITCH`, `ART`, `GameArt` if-chain (`home/Home.tsx:15-75`) |
| Home "play on this phone" | `local` deny list of ids (`Home.tsx:197`) |
| Options → definition | `defFor` if-chain (`GameOptions.tsx:47`) |
| Shared `?p=` links | second if-chain (`app/play/page.tsx:33-43`) |
| Help | `howToPlay` map, exact id then **prefix** match (`howToPlay.ts:479`) |
| Hints | `hints.ts:103,110,117` by id (`klondike`, `rummy-13` exact; `teen-patti` prefix) |
| Server | none: accepts any schema-valid `GameDef` (`server/src/index.ts:51`) |

## 2. Rules pattern architecture

`packages/rules/src/machine.ts` (1905 lines). `patternOf` normalises `def.turn` into a `Pattern` union. Pattern behaviour is spread over `defaultZones`, `patternZones`, `allowedIntents`, `patternViolation`, `beginRound`, `startTurn`, `onPlayerMove`, `afterEvent`, `skipTurn`, `deadline`, `applyRulesIntent`, `viewOf`, `actionOf`.

Party patterns (`judge`, `spin`, `nhie`, `mafia`, `housie`) each own a `RulesState` slice and are dispatched by slice presence (`rs.spin`, `rs.nhie`…) in `afterEvent`, `skipTurn`, `deadline`, `viewOf`, and by name in `allowedIntents`, `patternViolation`, `beginRound`.

Hard-coded party lists: `patternViolation:229` (button-only), `deadline:862` (no timer), `skipTurn:951` (no skip).

Card patterns (`free`, `draw-discard`, `play-or-draw`, `play-and-claim`, `trick` + auction/bids) are interleaved through the shared flow and the rule-library evaluator (`eval.ts`).

`bet-round` is in the schema (`rules.ts:204, 279`) and planned (Phase 4, `docs/rule-library`), but `patternOf:97` silently runs it as free play.

## 3. Privacy

- Card privacy: per-zone visibility in `engine.ts` `view()`; works by zone definition.
- Rules privacy: `viewOf` builds a public `RulesView` (server-only fields such as NHIE answers and Mafia roles are stripped per slice). Per-seat records `secret` and `tickets` stay in the view and are cut down to the viewer's own entry by `ownSecret` (`engine.ts:113`), a hard-coded key list `['secret','tickets']`, used by `redactState` (reconnect, snapshot) and `redactEvent` (`rules` events).
- Stored events keep the full view (server only); every send path (`room.ts:297, 302, 422, 439`) redacts per seat.
- Hidden actor: `room.ts:418` logs a `rules` event with actor `null` when `actionOf` returns `undefined`.

## 4. Action validation and server intent handling

- `ClientMsg.safeParse` validates every message (`room.ts:154`); `Intent = GameIntent | RoomIntent | RulesIntent` (`schema/state.ts:112`). The three unions use separate `type` names.
- Routing by hand-written sets: `ROOM_INTENTS` (`room.ts:61`), `RULES_INTENTS` (`room.ts:63`). A rules type missing from the set reaches `engine.apply`, which has no case for it, and is refused with an error.
- Seat comes from the socket attachment, never the message.
- `actionOf` (`machine.ts:901`) is compile-time safe: unhandled intents must match the strict `RulesAction` union.
- `describe` (`web/table/model.ts:203`) keeps a second list of actions that get no log line.

## 5. Configuration flow

- `GameOpts` (`web/profile.ts:11`) is one flat object for all games (`rounds`, `decks`, `partners`, `lc`, `jd`, `fb`, `tod`, `nhie`, `mafia`); saved per game in `Prefs.create[id].opts`.
- `defFor(id, opts)` builds the definition for Create and PlaySetup. Unknown id → Solitaire.
- `play/page.tsx` re-implements it for legacy `?p=` links: options only for Judgement, Last Card, Kaali Teeri; unknown id → Solitaire; no `t` → last game → Solitaire.
- Fill the Blank shared cards: client sends `answers` mode; server snapshots shared texts into the definition (`withCustomAnswers`).

## 6. Screen selection

`LiveTable.tsx:76-86` if-chain on pattern helpers (`isNhie`, `isMafia`, `isHousie`, `isTruthOrDare`, `isFillBlank`), else `Table`. Game-over panels by rules slice (`LiveTable.tsx:~98-102`). Pass-and-play hand-off by pattern (`play/page.tsx:55-59`).

## 7. Text pack resolution

`FillBlank.tsx:16` `cardText`: `PACKS ?? TOD_PACKS ?? NHIE_PACKS`, by pack id only. A missing pack renders blank text. Mafia and Housie use pack ids (`mafia`, `housie`) that exist in no map: their cards are never rendered as text.

## 8. Tests

47 files. Strong coverage of rules patterns (`packages/rules/test`), room protocol (`apps/server/test/room.test.ts`), table UI. Template-wide checks: definitions parse, ids unique, setup at min/max players, help for every zone (`templates/test/templates.test.ts`). No tests for: registration completeness beyond help, server game allow-listing, options round-trip through links, privacy of a newly added per-seat field.

## 9. Hard-coded game and pattern lists

| List | Location |
|---|---|
| `templates` | `templates/src/index.ts:518` |
| `howToPlay` | `templates/src/howToPlay.ts:476` |
| `TurnPatternName` | `schema/src/rules.ts:204` |
| `ROOM_INTENTS`, `RULES_INTENTS` | `server/src/room.ts:61, 63` |
| `ownSecret` keys | `engine/src/engine.ts:116` |
| button-only / no-timer / no-skip patterns | `machine.ts:229, 862, 951` |
| party slice dispatch | `machine.ts:578-591, 875-897` |
| hidden actions | `machine.ts:901`, `web/table/model.ts:203` |
| `PITCH`, `ART`, `GameArt`, `local` | `web/home/Home.tsx:15-75, 197` |
| `defFor`, option UIs, `gameId`, `tooFewCards` | `web/lobby/GameOptions.tsx` |
| `?p=` link builder, hand-off `follow` | `web/app/play/page.tsx:33-59` |
| screen chain | `web/table/LiveTable.tsx:76-102` |
| hints by id | `web/table/hints.ts:103-117` |
| pack chain | `web/table/FillBlank.tsx:16` |
| Fill the Blank checks | `web/lobby/Create.tsx:25-27, 84` |

## 10. Silent fallbacks

1. Unknown id → Solitaire: `defFor`, `play/page.tsx`, last-game pref.
2. `bet-round` → free play (`machine.ts:97`).
3. Missing text pack → blank card text.
4. `rulesFor` prefix match: any id starting with a known id gets that game's help.
5. Home: missing pitch → rules summary; missing art → generic fan (cosmetic, acceptable).
6. Server: any schema-valid definition runs.

## Oddities

- `lastCard`, `lastCardStack`, `lastCardDrawUntil`: exported, used by no code or test. `bluffPlain` is used by `e2e/test/sim.test.ts` (rule-less table under load). The old ids `last-card`, `last-card-stack`, `last-card-draw` are still mapped to Last Card (`gameId`) for saved prefs and old links.
- `bestHand` (Teen Patti order) and meld/deadwood: rule-library conditions tested by `rules/test/library.test.ts` against the 15-game fixtures in `docs/rule-library`. Kept on purpose for the planned rule library; not wired to any game.
