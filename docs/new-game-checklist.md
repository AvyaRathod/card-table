# Adding a new game: checklist

**Step 0:** the game must already be admitted (Build or Adapt) in [`game-admission-checklist.md`](game-admission-checklist.md), with a row in its decisions log. Its Step 6 re-check is part of this checklist's browser QA.

Two workflows: **A** if the game fits an existing turn pattern, **B** if it needs a new one. Then work through every verification section; each says what to test and which existing test to copy. Most Likely To (`mlt`) is the newest complete example of workflow B. Would You Rather (on `nhie`, reusing Never Have I Ever's zones and flow with its own screen) is the newest example of workflow A.

Run after every step: `npx vitest run` and `pnpm typecheck` from the repo root. At the end, also run `cd apps/web && pnpm build`.

---

## A. Game on an existing pattern

Examples: a new text-deck party game on `nhie`/`judge`, or a card game on `trick`, `play-or-draw` and similar.

- [ ] **Content pack** (text games only): `packages/templates/src/<pack>.ts` exporting `Record<string, Pack>`. Text must be original.
- [ ] **Definition builder:** a `<name>Def(options)` function in `packages/templates/src/games.ts`.
  - Its zone ids must be the ones the pattern expects. Each party pattern lists its fixed zones in its `TurnDef` doc comment in `schema/src/rules.ts`.
- [ ] **Help sheet:** a `HowToPlay` in `packages/templates/src/howToPlay.ts`, added to `HELP`. Its `zones` names every zone in the definition, and no others (tested both ways).
- [ ] **Public page:** the game's words for search in `apps/web/src/seo/gamePages.ts`: other names, what it is, three questions, sources for any history. No other maker's brand names.
- [ ] **Registration:** a `defineGame({...})` in `packages/templates/src/registry.ts`:
  - `id`, `name`, `pitch`, `category`, `help`;
  - `online` / `local`: set `local: false` if the game has secrets, since one shared phone can't keep them;
  - `options`: a strict zod object with defaults;
  - `build`;
  - as needed: `packs`, `variants` (each with its own help or `'inherit'`), `aliases`, `legacyPrefs`.
- [ ] **Web entry:** `apps/web/src/games/registry.tsx` has `art`, plus:
  - `Options` and `blocked` if it has options;
  - `Screen` / `Result` via `load(() => import(...))` if it has its own screen;
  - `handoff` if it runs pass-and-play with its own screen.
  - This entry won't compile until present.
- [ ] **Options UI** (only if there are options): a component in `apps/web/src/lobby/GameOptions.tsx`. Reuse `Stepper` / `Modes`.
- [ ] **Inventory test:** add the id to the list in `packages/templates/test/registry.test.ts` ("has one registration per game").
- [ ] If `local: false`, add the id to the "own phone" list in the same file.

## B. Game with a new pattern

Everything in A, plus the steps below. The compiler catches most omissions; the inventory tests catch the rest.

- [ ] **Schema** (`packages/schema/src/rules.ts`):
  - the name in `TurnPatternName`;
  - its shape in `TurnDef`, with a doc comment listing fixed zones;
  - a `RulesView` slice.
- [ ] **Secrets:** any seat-keyed secret goes in its own `perSeat(z.record(seat, …))` field. Never put a secret in the public slice. Server-only data stays out of `RulesView` entirely: keep it in `RulesState` and derive the public view (see `mlt`'s `votes` → `voted` + `ballots`).
- [ ] **Intents:** reuse an existing `RulesIntent` if its meaning fits. `target` is a secret seat pick; `done` is "move on"; `answer`, `pick` and `submit` also exist. Update its doc comment. A new intent needs a `RULES_ACTIONS` entry that decides what everyone sees: `as`, a reduced action, or `secret`.
- [ ] **Rules wiring:**
  - `rules/src/machine.ts`: a case in the `Pattern` union and in `patternOf`;
  - `rules/src/eval.ts`: the `RulesState` slice;
  - `patterns/contract.ts`: the name in `PartyName` (or `CardName`);
  - `patterns/index.ts`: the registry entry.
- [ ] **Pattern module:** `packages/rules/src/patterns/<name>.ts` implementing `PartyPattern<N>` (or `CardPattern<N>`):
  - `start`, `allowed`, `intent`: validate everything here; the server is authoritative;
  - `event`, `view`;
  - capabilities: `deadline` and `timeout`.
- [ ] **Screen:** `apps/web/src/table/<Name>.tsx` built from `table/party.tsx`: `PartyTop`, `PlayerChip`, `StatusLine`, `PromptCard`, `ChoiceCard`, `PlayerVote`, `ActionDock`, `Standings`, `Recap`. Add a `Result` component for the game-over box.
- [ ] **Inventory tests:**
  - `rules/test/pattern-registry.test.ts`: the `PARTY` list;
  - `schema/test/visibility.test.ts`: the per-seat keys, if you added one.

### Pattern-module pitfalls
- **Never `Math.random`.** Randomness comes from engine shuffles of a zone; the engine's rng is seeded in tests and uses crypto on the server.
- **A card moved by the system can't be named in advance.** Move it, then read its id in `event` when the system `moved` event lands (`judge`, `mlt`).
- **Patterns never import `machine.ts`.** Use `run.giveTurn` (party) or `run.flow` (card patterns).
- **Use `turnOrder(state)` for who is playing,** and `isGm(state, seat)` for host-only actions so they follow a host change.
- **Clocks:** `deadline` returns `NO_CLOCK` for untimed steps. Returning `null` falls back to the room's turn timer, which then calls `timeout`.

---

## Verification

Each item says what to prove and the test to copy.

### Privacy
- [ ] **Public view:** before the reveal, the view never contains another seat's secret. Assert on `viewOf(rs)` and on `redactRulesView(view, seat)` for at least two seats. Copy `rules/test/mlt.test.ts` (first test).
- [ ] **Through the real room:** every message each phone receives (welcome, snapshot, `rules` events) carries only its own per-seat entries. Extend `assertOwnOnly` in `apps/server/test/privacy.test.ts` with the new field, and add a three-phone test there.
- [ ] **Secret intents:** they arrive at other phones with `actor: null` and no `action`.
- [ ] **The visible UI:** another phone's screen doesn't show the secret, e.g. no "A → B" before the reveal (`apps/web/src/table/Party.test.tsx`).

### Player departure
- [ ] **Remove a player mid-step** (`r.act('s1', { type: 'remove', seat })` in the rules harness):
  - their pending input is dropped;
  - anything that pointed at them is undone (votes for them, their turn as asker or judge);
  - the step can still finish with the players left.
- [ ] **Removed players in results:** standings and recaps don't show a removed player's raw seat id. Their seat is gone from `snap.seats`, so `seatName` falls back to the id. Filter them out, as `MostLikelyToStandings` does.
- [ ] **Host leaves:** host-only actions move to the new host (use `isGm`, never a stored seat).
- [ ] **Too few players:** decide what happens when the count drops below the game's minimum. Most Likely To keeps playing (known gap, see QA results below).

### Reconnect
- [ ] **Server:** a phone reconnecting with its seat token (`hello` with `seatToken`) gets a snapshot with only its own secrets. Copy the Mafia reconnect in `apps/server/test/privacy.test.ts`.
- [ ] **Browser:** reload a phone mid-step and after the game ends. It returns to the same screen, with the same prompt, the same ✓ chips and no leaked data.

### Timeout
- [ ] **Clock key:** `deadline(rs, null)` returns the default seconds; `deadline(rs, n)` honours the room's turn timer; untimed steps return `NO_CLOCK`.
- [ ] **Running out:** `skipTurn` at each timed step resolves it sensibly, e.g. a partial vote counts and an empty vote scores nobody.
- [ ] **Tell players:** if the screen shows no countdown, say so in the status text or help. Party screens get no event log today, so the shared `Countdown` (`table/Rounds.tsx`) can't be used without passing the log in.

### Replay and determinism
- [ ] **Same seed, same game:** the same seed and inputs give identical `events`, `rs` and `log`. Copy the "replays deterministically" test in `rules/test/pattern-registry.test.ts`.
- [ ] **Decks:** they don't repeat until exhausted, and replays draw the same order (`mlt.test.ts`, "deals prompts…").

### Mobile and browser QA
Automated tests render screens directly. They don't cover lazy loading through `LiveTable`, real taps or real WebSockets. Before release:

- [ ] **Run real servers:**
  - `wrangler dev --port 8787` in `apps/server`. Run it from a copy outside `$HOME` (`~/.pnp.cjs` breaks wrangler).
  - A **production** web build (`pnpm build` in `apps/web`), served statically with clean URLs (`/room` → `room.html`).
  - Don't use `next dev` for multi-phone tests: it blocks other origins' dev resources, so their pages never become interactive.
- [ ] **Simulate several phones on one machine:**
  - one 390×800 iframe per phone, each on a different origin (`localhost`, `127.0.0.1`, `[::1]`), so each has its own storage and seat;
  - or real phones on the same network.
- [ ] **Lazy loading:** no screen chunk loads before the game starts, exactly one new chunk loads on start, and the game-over `Result` renders.
- [ ] **Full flow at phone width:** create (options visible and working), join, start, every step, every role's buttons, reveal or result, host controls, and game over.
- [ ] **Edge cases in the browser:** a reconnect mid-step, a timeout, and a removal through the host menu.
  - Host-menu Remove and End game use `confirm()`. When scripting a same-origin test frame, stub `window.confirm`; never trigger it from an automation tool.
- [ ] **Pass-and-play** (if `local`): the phone follows `handoff` ("Phone is with: …").
- [ ] **Self-explanatory UI:** every step's status line says what to do. A new player shouldn't need the rules sheet.

### Server test pitfalls
- `started()` drains every event up to the first `turn`. State set during the start (a first prompt) may arrive before or after it, so wait with `rulesWhere`.
- `client.answer(reqId)` consumes the actor's own resulting event. Read the actor's view from the returned message, not with a later `rulesWhere`.

---

## Last browser QA results (Most Likely To, variation picker, lazy loading)

Done 2026-12-06 in Chrome against a local Worker and the production build. Three simulated 390 px phones on separate origins; no physical phones.

| Check | Result |
|---|---|
| Home sheet variation picker (Last Card): six variations, the pick updates the description, both links carry it, saved per game, remembered after reload, pass-and-play opens on it | Pass |
| Lazy loading: the Most Likely To screen chunk loads only at game start (one new chunk); the game-over standings render; Truth or Dare pass-and-play screen loads on start | Pass |
| Most Likely To: create with 3 rounds, join, start, no self-pick, pick then Vote, ✓ chips, own vote only, reveal on all phones, host-only Next and Finish | Pass |
| Reconnect mid-vote, and after game over | Pass |
| 60 s vote timeout reveals the partial vote | Pass |
| Host removes a player mid-vote: their vote is dropped and they disappear from the pick list | Pass |
| Tie: both players score | Pass |
| Truth or Dare hand-off: the phone goes to the answerer after the spin | Pass |
| **Bug:** "You wins the round" on the winner's own phone | **Fixed** (test added) |
| **Bug:** game-over standings showed a removed player as "s2" | **Fixed** (verified in browser) |
| Open: no countdown is shown during the vote | Not fixed (needs the log passed to party screens) |
| Open: the game continues after a removal drops below 3 players | Not fixed (product decision) |
