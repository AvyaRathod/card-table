# Card Table PWA — Build Plan (multi-agent)

Source of truth for scope: `Card Table PWA — PRD.md`. This file is the source of truth for **who builds what, in what order, and how work merges**.

## 1. How the agents work

- **Orchestrator (main Claude session):** owns this plan, the contracts package, merges, and gates. Writes no feature code.
- **Dev agents:** one per lane, each in its own git worktree on branch `lane/<id>`. Each agent owns specific directories and touches nothing else.
- **Contract-first.** Wave 0 freezes the shared types (`packages/schema`). Every lane codes against those types, so lanes never wait on each other's implementation. A lane that needs a contract change stops and asks the orchestrator; it never edits `packages/schema` itself.
- **Definition of done (every task):** `pnpm -w typecheck && pnpm -w test` pass in the worktree; new logic has tests; agent reports files changed, what's stubbed, and any `shortcut:` comments.
- **Merge order:** orchestrator merges lanes into `main` one at a time, re-runs the full check after each, and sends conflicts back to the owning lane.
- **Human gates (you):** steps that need real phones, accounts, or product decisions. Marked 🧍 below. Nothing after a gate starts until it passes.

## User flow

Guest profile and choices live in `localStorage` on this device only (`apps/web/src/profile.ts`); no accounts.

1. **Home `/`.** Profile chip at the top (avatar with initials + name; tap → profile sheet: edit name, undo "Play upright anyway", "Saved on this device only"). First visit with no name: a friendly "What should we call you?" sheet, skippable, asked once.
2. **Join a game** card (prominent): type a code → if the name is known, ask to join straight away (`/room#CODE`); else `/join#CODE` asks for the name. Shared links `/join#CODE` keep working.
3. **Game grid:** one big card per game: original CSS/SVG fanned-card art, name, player range, one-line pitch. The last game picked is highlighted.
4. **Tap a game → game sheet:** "how it works" teaser + "Full rules" (the how-to-play sheet), and two big choices:
   - **Play on this phone** → `/play?t=ID`: player count, player names (player 1 = your name), game options → Start. Remembers the last setup. Old `/play?t=ID&p=N` links start straight away.
   - **Play online with friends** → `/create?t=ID`: game options (remembered per game), your name, timer → Create room → `/room#CODE` lobby with invite link, QR and code, plus a `#nearby-slot` section for nearby players (built in `apps/web/src/nearby`).
5. **Name everywhere:** Create, Join and pass-and-play prefill it from the profile; editing it there updates the profile.

## 2. Stack decisions (defaults; change before Wave 0 if you disagree)

| Decision | Choice | Why |
| --- | --- | --- |
| Repo | pnpm workspaces monorepo, TypeScript strict, Vitest | One `typecheck`/`test` command for every agent |
| UI | Next.js (App Router, TypeScript) with `output: 'export'` static build + Serwist service worker | User choice. Static export keeps it a pure client PWA that works offline after first load and in local mode; no Next server features used (game server is the DO) |
| Server | Cloudflare Durable Objects (one per room), WebSocket hibernation | PRD choice; `wrangler dev` runs locally, no account needed until deploy |
| Phone storage | Dexie (IndexedDB) | PRD |
| Validation | Zod | PRD |
| Cards | Public-domain SVG set, bundled | PRD |
| Open Qs defaults | GM may be seated or dealer-only; no spectators in v1 (role reserved in schema); no custom decks in v1 | Smallest v1; revisit later |

## 3. Repo layout and ownership

```
packages/schema     Zod GameDef v1, Intent, Event, Snapshot, protocol msgs, Transport + Engine interfaces   → Orchestrator / W0 only
packages/engine     pure TS reducer, deck, shuffle, perms, visibility, redaction, log/replay, deck hash        → Lane A
packages/rules      turn patterns (phases), rule-block evaluator, Block/Warn/Note                               → Lane I (Wave 3)
packages/templates  built-in game JSONs (Teen Patti, Rummy, Bluff, Solitaire) + validation tests                → Lane F
apps/server         Durable Object room, codes, WS protocol, storage, seat tokens, timers, GM handover          → Lane B
apps/web/src/table  (Next app shell + src/app routes also Lane C) table screen, cards, hand fan, tap-to-move, actions, log                                    → Lane C
apps/web/src/net    WS transport, reconnect/resume, optimistic apply, in-process transport                      → Lane D
apps/web/src/lobby  create/join/code/QR/lobby/GM controls, Dexie storage                                         → Lane D
apps/web/src/local  WebRTC host transport, QR handshake, host log, wake lock                                     → Lane G (Wave 3)
apps/web/src/builder game builder UI, share/import                                                               → Lane J (Wave 3)
spikes/webrtc-hotspot standalone hotspot test page                                                               → Lane E
docs/rule-library   15 games written in blocks, vocabulary decision                                             → Lane F
e2e/                multi-client simulation + Playwright                                                       → Lane Q
```

## 4. Waves and task list

### Wave 0 — Foundation and contracts (1 agent, serial, blocks everything) ~1 day

| ID | Task | Acceptance |
| --- | --- | --- |
| W0.1 | `git init`, pnpm workspace, tsconfig base, Vitest, root `typecheck`/`test` scripts, `.gitignore` | `pnpm -w typecheck && pnpm -w test` green on empty packages |
| W0.2 | `packages/schema`: Zod `GameDef` v1 exactly per PRD (deck, zones, visibility, perms, setup, turns, counters, `rules` as opaque array for now) | PRD Rummy JSON parses; broken JSON rejected (tests) |
| W0.3 | Core types: `CardId` (stable id per physical card incl. copy), `Seat`, `Role` (gm/player/spectator), `Intent` (move/flip/shuffle/deal/reveal/peek/sort/counter/gm-*), `Event` (seq-numbered), `RedactedCard` blank token, `Snapshot` | Types compile; doc comment per type |
| W0.4 | Protocol: `ClientMsg` (hello{seatToken,lastSeq}, intent{reqId}, resync), `ServerMsg` (welcome, event, reject{reqId}, snapshot, lobby) | Zod schemas + round-trip tests |
| W0.5 | Interfaces only: `Engine` (`init(def, seats, rng)`, `apply(state, actor, intent) → {events} or {reject}`, `reduce(state, event)`, `redact(event|state, viewer)`), `Transport` (`send`, `onMessage`, `status`) | Interface file + a trivial fake engine for others to stub against |

### Wave 1 — Parallel build (5 agents at once) — Phase 0 + start of Phase 1

| ID | Lane | Task | Depends | Acceptance |
| --- | --- | --- | --- | --- |
| A1 | Engine | Deck builder (base, copies, jokers, removed ranks) | W0 | Rummy deck = 106 cards, unique ids |
| A2 | Engine | Crypto Fisher–Yates shuffle with injectable RNG (`crypto.getRandomValues`), never `Math.random` | W0 | Deterministic with seeded RNG; lint/grep check for `Math.random` |
| A3 | Engine | Zones, permissions, visibility, turn marker (advisory/locked); `apply` validates intents | A1 | Permission matrix tests per PRD primitives table |
| A4 | Engine | Setup steps (shuffle, deal, move faceUp) run on start | A3 | Rummy setup leaves 13 per hand, 1 face-up discard |
| A5 | Engine | Redaction per viewer (GM included), snapshot, replay log → identical state | A3 | Property test: replay(log) == state; no hidden face ever in another seat's view |
| A6 | Engine | Deck-order hash commit at start, reveal at end | A2 | Verify function test |
| A7 | Engine | Scripted full Rummy game on one device (Phase 0 exit test, engine half) | A4–A5 | Vitest plays a complete game end-to-end |
| B1 | Server | Worker + Durable Object skeleton, `wrangler dev`, room create, 6-char code (no 0/O/1/I), link | W0 | Create/join via WS locally |
| B2 | Server | Join flow: lobby, GM approve, seat token issue, join rate-limit, code dies on close | B1 | Tests with miniflare/vitest-pool-workers |
| B3 | Server | Intent pipeline: reqId idempotency → engine.apply (fake engine until A merges) → seq → persist → broadcast redacted | B1 | Duplicate reqId counted once; persisted before ack |
| B4 | Server | Resume: `hello{lastSeq}` → missing events or snapshot; restart reload from log | B3 | Kill/restore DO in test, state identical |
| C1 | Table UI | Next.js static-export PWA shell (Serwist SW, manifest), card SVG set, card component | W0 | `pnpm dev` renders a card; `next build` exports; installable manifest |
| C2 | Table UI | Table layout (R5): hand bottom, zones middle, opponents top with counts; layouts stack/fan/spread/grid | C1 | Renders any `Snapshot` (fixture) |
| C3 | Table UI | Tap-to-select → tap-zone move (R6), drag as bonus; flip/peek/reveal/sort/shuffle (R7) emit `Intent`s | C2 | Component tests; works with 13-card fan at 360px wide |
| C4 | Table UI | Action log (R8) with hidden cards shown as hidden | C2 | Renders redacted events |
| D0 | Net | In-process `Transport` (engine runs in browser) → single-player works offline (R9) | W0, C1 | Solitaire playable with network off (after A merges) |
| E1 | WebRTC spike | Standalone page: GM creates offer → compressed QR; player scans, answers via QR; data channel ping/chat with up to 8 peers; no STUN/TURN | — | Works on laptop + phone on same LAN |
| F1 | Templates | 4 templates as JSON (Teen Patti, Rummy, Bluff, Solitaire) as plain tables | W0 | All parse; setup runs in engine tests (after A merges) |
| F2 | Rule library | Write 15 popular games (Indian + global) in blocks; count Notes per game; propose final v1 vocabulary | — | `docs/rule-library/` table; flags any gaps vs PRD library |

🧍 **Gate 1 (week 1): hotspot test.** You run `spikes/webrtc-hotspot` on your group's real phones: 6 phones, mobile data off, iPhone host then Android host. Pass → local mode stays in browser. Fail → Wave 3 local mode becomes Capacitor + native plugins (separate plan).
🧍 **Decision:** confirm/replace the 15 games F2 proposes.

### Wave 2 — Integrate online mode (4 agents) — finish Phase 1

| ID | Lane | Task | Depends | Acceptance |
| --- | --- | --- | --- | --- |
| B5 | Server | Swap fake engine for real; GM controls: start/pause/remove/end (R3) | A, B4 | Server tests on real templates |
| B6 | Server | Turn timer via DO alarms (auto-pass/GM skip); GM handover (pre-chosen or vote) when GM drops (R15); idle hibernation | B5 | Tests for timer and handover |
| D1 | Net | WebSocket transport: auto-reconnect with backoff, resume from lastSeq, gap detection | W0.4, B4 | Unit tests against mock server |
| D2 | Net | Optimistic own-move apply, rollback on reject | D1, A | Tests |
| D3 | Lobby | Create room, join by code/link/QR, lobby list, seat assign, GM controls UI; Dexie seat tokens + saved defs | D1, C1 | Flow works against `wrangler dev` |
| C5 | Table UI | Wire table to live transport; turn indicator; pause overlay; reconnecting banner | D1, C3 | Manual + component tests |
| Q1 | QA | `e2e/`: headless multi-client sim (5 clients) over `wrangler dev`: random intents, random disconnects, DO restart; asserts no state loss & no hidden-card leaks; latency/resync timing | B6, D2 | Runs in CI script; reports p95 tap→broadcast & resync time |
| Q2 | QA | Playwright smoke: create → join ×3 → deal Rummy → play turns | D3, C5 | Green locally |

🧍 **Gate 2 (Phase 1 exit):** no deploy — orchestrator runs web (static `out/`) + `wrangler dev` locally behind two Cloudflare quick tunnels (`cloudflared tunnel --url`) and hands you the links; 5 phones, Wi-Fi + mobile data mix, 30 min, toggle networks, kill GM phone, restart server once. No state lost.

### Wave 3 prerequisite — schema v1 additions (orchestrator, before I1)
From F2 (`docs/rule-library/README.md`): add as optional, backward-compatible fields: `teams`, counter owner `team`, `cardOrder` (ace high/low/both, custom order, trump modes, wild cards, card point values), zone `copies`, deal count `"all"` / by round, `chooseTrump` setup step, Zod spec for the F2 vocabulary in `packages/rules`. Deferred until Wave 1 lanes merge so nobody codes against a moving contract. F2 result: PRD-only vocabulary 4/15 games ≤1 Note (fail); with 11 additions 13/15 (pass, margin of one).

### Wave 3 — Local mode ‖ Rule engine (up to 5 agents) — Phases 2 + 3 in parallel

Local mode and rules don't share files, so they run side by side.

| ID | Lane | Task | Depends | Acceptance |
| --- | --- | --- | --- | --- |
| G1 | Local | Host runtime: engine + room logic on GM phone (reuse server's pipeline as a shared module, not a copy) | Gate 1, B6 | Same tests as server pass against host |
| G2 | Local | WebRTC `Transport` (from E1) host↔player; Dexie event log on host; resume after host app reopens; Wake Lock + battery/screen warnings | G1 | 2-tab and phone tests |
| G3 | Local | QR join flow UI both ways (~10–15 s/player) | G2, D3 | Usable on phone |
| I1 | Rules | Turn patterns as phase machines: free, draw-discard, play-or-draw, play-and-claim, trick (no bet round) | F2, A | Per-pattern tests |
| I2 | Rules | Rule-block evaluator (triggers, card/player/zone conditions, effects, card order) per F2 vocabulary; Block/Warn/Note; Warn never blocks | I1 | Crazy Eights 4 blocks from PRD pass tests; ≥12/15 F2 games ≤1 Note |
| I3 | Rules | Undo (GM-approved, R14) and counters (R13) in engine/server | A, B6 | Tests |
| J1 | Builder | 7-step builder UI (template → deck → zone presets → deal → pattern → blocks → test), sentence-with-blanks blocks | I1 (types), C | Builds Crazy Eights on phone |
| J2 | Builder | Dummy-seat preview (R11), share/import by link + QR (R12), counters UI, undo UI | J1, D0 | Round-trip a def via link |
| Q3 | QA | Extend sim to local host transport; rule-enforcement fuzz | G2, I2 | Green |

🧍 **Gate 3:** 6–8 phones, router off, data off, 30 min, 2 rejoin, host app closed+reopened. 🧍 **Gate 4:** a non-technical friend builds Crazy Eights from blank in <2 min.

### Wave 4 — On demand only (Phase 4)
Bet round pattern, describe-in-words AI, table display mode (R16), custom decks (R17), native wrapper. Planned when asked.

## 5. Concurrency at a glance

```
Wave 0:  [W0 foundation]
Wave 1:  [A engine] [B server] [C table UI] [D0 offline] [E webrtc spike] [F templates+rule library]
           🧍 Gate 1 phones   🧍 pick 15 games
Wave 2:  [B5-6 server] [D1-3 net+lobby] [C5 wiring] [Q1-2 QA]
           🧍 Gate 2 deploy + phone test
Wave 3:  [G local] [I rules] [J builder] [Q3 QA]
           🧍 Gates 3, 4
```

Peak concurrency: 5–6 agents (Wave 1). Critical path: W0 → A → B5 → D2 → Q1 → Gate 2.

## 6. What you need to provide

- Approve stack defaults in §2 (or change them) before Wave 0.
- Real phones for Gates 1–3 (at least one iPhone and one Android).
- Nothing to deploy: phone tests use Cloudflare quick tunnels to this machine (no account needed). The laptop must stay on and online during a test.
- Final list of 15 games after F2.
