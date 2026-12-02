# Card Table PWA — PRD

Dec 2, 2026 · @avya

## TL;DR and verdict

Build a virtual card table, not a card game engine. Two modes share one engine. Online, a server runs the game and players join from anywhere with a room code. Local, the GM's phone runs it over its own hotspot, with no internet or mains power needed. A game is defined as data (zones, a turn pattern and rule blocks), built in under 2 minutes, not written as code.

- **Buildable as a web app:** shared decks, private hands, centre piles, custom games with rules, online play by room code, offline play over a hotspot, reconnect after any drop.
- **Online mode is the robust one.** No phone can take the game down, and no phone, not even the GM's, holds cards it shouldn't see. It needs internet and a running server.
- **Local mode is for power cuts and flaky internet.** It trades robustness for independence: the GM's phone is the single point of failure, must stay on screen, and caps the group at what its hotspot allows.
- **The biggest technical unknown is local mode in a browser.** Phone-to-phone WebRTC over a hotspot with no internet must be tested on your group's real phones in week 1. If it fails, local mode needs a native wrapper.
- **Bluetooth stays out.** Safari on iOS has no Web Bluetooth, and the hotspot does the same job better.
- **The make-or-break piece is the rule builder.** A rules engine that can express any game is a trap. Instead: about 6 turn patterns, a fixed library of rule blocks, and a Note for anything the library can't express. The 2-minute target holds for games built from common patterns.
- **Build order:** the table engine first, because both modes and the rules run on top of it.

## Problem, goals, non-goals

Card apps hard-code a few games and ignore house rules. A physical deck needs everyone at one table. This app gives any group a shared deck and lets the game master define the game.

**Goals (v1)**

1. A group starts a game in under 60 seconds with no accounts, by sharing a room code or link online, or over the GM's hotspot when the internet or power is out.
2. A game master builds a new game, rules included, in under 2 minutes on a phone, and starts a known template in about 15 seconds.
3. Any phone, the GM's included, can drop or die and the game carries on; a returning player gets the same seat with nothing lost.
4. Single-player games, and local multiplayer for about 8 players, work with no internet after the first load.

**Non-goals (v1)**

- Bluetooth.
- Moving a running game between online and local mode. Matchmaking with strangers.
- A rules engine that can express every possible game (unsupported rules become player-enforced Notes).
- Cheat-proof cryptographic dealing.
- AI opponents.
- Real-money play of any kind (chips are play tokens only).

## Users and scenarios

There are three roles. The **game master (GM)** creates the room, picks or defines the game, deals and settles disputes. A **player** holds a seat, sees their own cards and acts on the table. A **spectator** (optional) sees only public cards.

The five scenarios below are the test set. If the sandbox model can't run all five, it isn't general enough.

| Scenario | Players | What it needs from the app |
| --- | --- | --- |
| Teen Patti at home | 3–6 | Deal 3 face-down, look at your own cards, show, chip pot counter |
| 13-card Rummy | 2–6 | 2 decks + jokers, draw pile, discard pile with the top card visible, face-up melds in front of each player |
| Bluff / Cheat | 3–8 | Face-down centre stack, a spoken claim, flip the last played set |
| Solitaire | 1 | Tableau of zones, no network |
| House-rule variant | any | GM copies a template and edits it before dealing |

## Core concept: the table model

Every card game is cards moving between named piles, with rules about who can see and touch each pile. The app models exactly that and nothing more.

| Primitive | What it is | Key properties |
| --- | --- | --- |
| Deck | The cards in play | Base set (standard 52), copies, jokers, removed ranks (e.g. drop 2–6) |
| Zone | A named pile of cards | Owner (table or each player), layout (stack, fan, spread, grid), ordered or not |
| Visibility | Who sees card faces in a zone | none, owner, all, top card only |
| Permissions | Who may act on a zone | take (any / top only / owner / GM), put, look, shuffle, reorder |
| Action | A change to the table | move, flip, shuffle, deal, reveal, peek, adjust counter |
| Counter | A number on the table | Chips, score, pot; per player or shared |
| Turn marker | Whose turn it is | Advisory by default; GM can lock moves to the current player |

**Rules sit on top of this table.** The table model enforces who can see and move cards. The rules engine (next sections) decides which moves are legal and what happens after them. Every game still runs with rules switched off, as a plain table.

## Game definition format

A game is one JSON document, checked against a versioned schema. GMs never write it by hand: the editor (next section) produces it. It can be shared as a link or a QR code. Below is 13-card Rummy.

```json
{
  "schema": 1,
  "id": "rummy-13",
  "name": "13-card Rummy",
  "players": { "min": 2, "max": 6 },
  "deck": { "base": "standard52", "copies": 2, "jokers": 2 },
  "zones": [
    { "id": "draw", "owner": "table", "layout": "stack", "visibility": "none",
      "perms": { "take": "top", "put": "gm", "shuffle": "gm" } },
    { "id": "discard", "owner": "table", "layout": "stack", "visibility": "top",
      "perms": { "take": "top", "put": "any" } },
    { "id": "hand", "owner": "each", "layout": "fan", "visibility": "owner",
      "perms": { "take": "owner", "put": "owner", "reorder": "owner" } },
    { "id": "melds", "owner": "each", "layout": "spread", "visibility": "all",
      "perms": { "put": "owner" } }
  ],
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 13 } },
    { "move": { "from": "draw", "to": "discard", "count": 1, "faceUp": true } }
  ],
  "turns": { "order": "clockwise", "enforce": false },
  "counters": [ { "id": "points", "owner": "each", "initial": 0 } ]
}
```

The schema field lets old saved games load after the format changes. Rules attach to this same document as a `rules` block.

## Game creation and the rules engine

A new game takes under 2 minutes because the GM never writes rules from scratch. They pick a turn pattern and snap together rule blocks from a fixed library. Anything the library can't express becomes a note that players enforce.

**The 2-minute build**

1. Start from a template or a blank table (10 s).
2. Pick the deck: standard, 2 decks, jokers, removed ranks (10 s).
3. Add zones from presets: Draw pile, Discard, Hand, Face-up area, Centre stack, Trick area. Visibility and permissions come pre-set (20 s).
4. Set the deal: how many cards to each player, what goes face up (10 s).
5. Pick a turn pattern (10 s).
6. Add rule blocks, each a sentence with blanks to fill (40 s).
7. Test with dummy seats, then share the code (20 s).

A template the group already knows starts in about 15 seconds.

**Three layers of rules**

| Layer | What it decides | How the GM sets it |
| --- | --- | --- |
| Table rules (always on) | Who can see and move cards in each zone | Zone presets, with toggles to tweak |
| Turn pattern | What a player may do on their turn, and in what order | Pick one of about 6 |
| Rule blocks | What counts as a legal play, what happens next, how you score and win | Tap to add "When / If / Then" sentences |

**Turn patterns.** Each one is a small set of phases. The server allows only the actions of the current phase.

| Pattern | A turn is | Example games |
| --- | --- | --- |
| Free play | No turns; anyone makes any move the zones allow | Snap, house games |
| Draw then discard | Take 1 from draw or discard, then discard 1 | Rummy, Gin |
| Play or draw | Play one legal card to the centre, or draw | Crazy Eights, Uno-style |
| Play and claim | Play cards face down and announce a claim; others may challenge | Bluff |
| Trick | Each player plays one card; the best card takes the trick | Hearts, Mendikot |
| Bet round | Bet, call, raise or fold with chips, then show | Teen Patti, Poker (hardest; build last) |

**Rule blocks.** Every block reads as a sentence: *When* \[trigger\], *if* \[condition\], *then* \[effect\]. The v1 library:

| Part | Options |
| --- | --- |
| Triggers | A card is played; a turn starts or ends; a zone becomes empty; a trick completes; a round ends |
| Card conditions | Matches the top card by suit, rank or colour; higher or lower than; is a named card (e.g. any 8); follows the led suit; forms a set or run of N; hand rank (Poker or Teen Patti order) |
| Player and zone conditions | Hand has N cards; player has no legal play; round number is N |
| Effects | Skip next player; reverse order; next player draws N; player picks a suit; move cards to a zone; add or remove points or chips; end round; player wins |
| Card order | Ace high or low; custom rank order; trump suit |

Crazy Eights is 4 blocks, about 30 seconds of tapping:

1. A play is legal **if** the card matches the top discard by suit or rank, **or** it is an 8.
2. **When** an 8 is played, **then** the player picks the next suit.
3. **When** a player has no legal play, **then** they draw 1.
4. **When** a hand becomes empty, **then** that player wins the round.

The editor saves those blocks into the game definition:

```json
"turn": "play-or-draw",
"rules": [
  { "legal": { "any": [ { "matchesTop": ["suit", "rank"] }, { "rank": "8" } ] } },
  { "when": "played", "if": { "rank": "8" }, "then": { "chooseSuit": true } },
  { "when": "noLegalPlay", "then": { "draw": 1 } },
  { "when": "zoneEmpty", "zone": "hand", "then": { "win": "owner" } }
]
```

**Enforcement modes.** Each rule is set to Block, Warn or Note. The default is Warn: the move goes through, the log flags it, and the GM can undo. A rule moves to Block only once the group trusts it. A wrong rule must never freeze a game.

**When the library can't express a rule,** the GM types it as a Note. Every player sees it on screen and players enforce it. Track which Notes come up again and again: those become the next rule blocks.

**Optional, later: describe it in words.** The GM types or says "8s are wild, if you can't play draw one, first to empty their hand wins". An AI model turns that into blocks, and the GM checks them before starting. Anything it can't map becomes a Note. This needs internet and costs money per use.

**Honest limits.** 2 minutes is realistic for games built from common patterns: shedding, draw-discard, tricks and comparing hands. Games with unusual scoring or multi-stage rounds will take longer or lean on Notes, for example Rummy with full meld checking and point counting, or Teen Patti's blind and seen betting. The rule library's coverage decides whether the 2-minute promise holds, not the editor's design. Before building the editor, write out 15 popular games (Indian and global) in blocks and count how many need Notes.

## Functional requirements

P0 ships in phase 1, P1 in phase 2, P2 later.

| ID | Requirement | Priority |
| --- | --- | --- |
| R1 | GM creates a room; online, players join with a 6-character room code or link; in local mode, by joining the GM's hotspot and scanning QR codes | P0 |
| R2 | GM picks a built-in template (Teen Patti, Rummy, Bluff, Solitaire) | P0 |
| R3 | GM sees who has joined, assigns seats, starts, pauses, removes a player, ends | P0 |
| R4 | Setup steps run automatically on start (shuffle, deal, flip) | P0 |
| R5 | Player screen: own hand at the bottom, table zones in the middle, opponents at the top with card counts | P0 |
| R6 | Move cards by tap-to-select then tap-a-zone; drag is a bonus, not the only way | P0 |
| R7 | Flip, peek, reveal hand, sort hand, shuffle (where permitted) | P0 |
| R8 | Action log visible to all ("Ravi drew from Draw pile"), with hidden cards shown as hidden | P0 |
| R9 | Single-player games run with no network | P0 |
| R10 | Game builder: template, deck, zone presets, deal, turn pattern, rule blocks (Block / Warn / Note), in under 2 minutes | P1 |
| R11 | Preview a game definition with dummy seats before hosting | P1 |
| R12 | Share and import game definitions by link or QR | P1 |
| R13 | Counters for chips, pot and score | P1 |
| R14 | Undo, approved by the GM | P1 |
| R15 | Hand GM role to another player mid-game | P1 |
| R16 | Table display mode: a tablet or TV shows only public zones | P2 |
| R17 | Custom decks (Uno-style, tarot, your own images) | P2 |

## Online mode: server architecture

Each game room is a small program on the server that owns the game. Every phone, the GM's included, connects to it over a WebSocket and sends moves. No phone holds the full state.

&#91;embedded content: network layout · host, players, signaling\]

Every move goes through the room, so there is one order of events and nothing to merge. The GM's role is a set of permissions (deal, pause, approve joins, undo), not a hosting duty.

**Joining a game**

1. The GM taps Create. The server opens a room and shows a 6-character code, a share link and a QR code of that link.
2. A player anywhere opens the link or types the code. The GM approves them in the lobby.
3. Once seated, the player's phone stores a seat token, so it can rejoin the same seat after any drop.

- **Codes** use 6 characters from an alphabet without look-alikes (no 0/O, 1/I): nearly 900 million combinations. Join attempts are rate-limited, and the code dies when the room closes.
- **Rooms sleep when idle** and wake on the next connection, so a paused game costs almost nothing to keep.
- **Pick a server region near your players** (India for your group). Distance adds delay to every move.

## Local mode: no internet, no power

When the internet or power is out, the GM's phone runs the game itself and the other phones join over its hotspot. Local mode uses the same engine and the same game definitions as online mode. The GM picks the mode when creating the room.

&#91;embedded content: local mode · GM phone as host over its hotspot\]

**Why the hotspot, not the home Wi-Fi:** in a power cut, the router dies with the mains. Phones run on battery, and a hotspot makes a local network without using any mobile data. A router on an inverter or UPS works too.

**Joining without internet**

1. The GM taps Create, then Local. The app asks them to turn on their hotspot.
2. Players join the GM's hotspot from their Wi-Fi settings.
3. Each player scans the QR code on the GM's screen, then shows a QR code back for the GM to scan. These two scans replace the server handshake. Expect about 10–15 seconds per player.
4. From then on, play works as online: the GM's phone checks moves, hides cards players may not see, and saves the log.

**What local mode costs**

- **The GM's phone is a single point of failure again.** If it dies, the game reloads from its saved log when reopened, but players must scan in again.
- **The GM's screen must stay on with the app in front.** iOS suspends background web apps; Android is more forgiving, so prefer an Android phone as host. Hotspot plus screen drains battery fast, so keep it on a power bank.
- **The GM's phone holds every card,** so a technical GM could peek. That's the same trust you give a human dealer.
- **The hotspot caps group size.** Phone hotspots allow a limited number of devices, depending on the phone and its settings. For bigger groups, use a travel router on an inverter or power bank.
- **A game can't move between online and local mode mid-game.** That would mean handing the full state, hidden cards included, to one phone. Pick the mode at the start.

**Test this first.** Phone-to-phone WebRTC on a hotspot with no internet should work, but browsers hide local network addresses for privacy, and behaviour varies by phone and browser version. Test it in week 1 on the phones your group actually owns, with both an iPhone and an Android phone as host. If it's unreliable, local mode moves to a native wrapper (Android Nearby Connections, iOS Multipeer Connectivity). Those handle offline play far better than any browser.

## State sync and resilience

The server room is the single source of truth, and the game is a numbered log of events saved on the server. Phones keep nothing that matters, so losing a phone loses nothing.

1. A phone sends an **intent** ("move card from my hand to discard") with its own request number, so a retried send never counts twice.
2. The room checks it against permissions and rules, gives it the next sequence number and saves it to storage before confirming.
3. The room sends each phone the event **redacted**: cards that player may not see arrive as blank tokens. That includes the GM's phone.
4. Each phone applies events in order. If it sees a gap, it asks for the missing events; if it is far behind, it asks for a full snapshot.
5. On slow mobile data, a player's own move shows at once and is rolled back only if the server rejects it.

| Failure | What happens |
| --- | --- |
| A player's network drops | Seat is held; the phone reconnects with its seat token and resyncs. Others keep playing. |
| It was that player's turn | An optional turn timer auto-passes, or the GM skips them. The game never waits forever on one phone. |
| A phone is locked, the app killed, or iOS suspends it | Same as a drop. Nothing is lost because nothing lives on the phone. |
| The GM's phone dies | The game goes on. GM controls pass to another player, by the GM's choice in advance or by vote. |
| The room's server process restarts | The room reloads from its saved log; phones reconnect on their own within seconds. |
| The whole server or cloud region is down | Every game pauses, then resumes from storage when it's back. **This is the only failure that stops play.** |

**Targets:** under 300 ms from tap to everyone's screen when players and server are in the same region; under 2 s to resync after reconnecting.

**In local mode** the GM's phone plays the room's role, with the same log, redaction and resync. The difference is the failure table: if the GM's phone dies or closes, play pauses until it reopens and players scan back in.

## Fairness and hidden information

Only the server knows every card. No phone does, the GM's included, so a technical player can't cheat by inspecting their own phone. The one party who could cheat is whoever runs the server, which is you. Two cheap protections cover the rest:

- The server shuffles with a cryptographic random source and a Fisher–Yates shuffle, never `Math.random`.
- At the start, the server publishes a hash of the shuffled deck order and reveals the order at the end. Anyone can check the deck wasn't rearranged mid-game.

Cheat-proof dealing that doesn't trust the server ("mental poker" protocols) is out of scope: it is slow and complex, and friends don't need it.

**In local mode** the GM's phone holds every card, so a technical GM could peek. The deck-order hash still lets everyone check that the deck wasn't rearranged.

## Tech stack

Keep it boring. The stack is a web app, one small game server, and a phone-to-phone link for local mode.

| Layer | Choice | Why |
| --- | --- | --- |
| App | TypeScript, React or Svelte, Vite, vite-plugin-pwa | Installable; works offline after the first load |
| Game engine | Pure TypeScript reducer plus a rule evaluator over a fixed block vocabulary | The same code runs on the server (online), on the GM's phone (local) and in single-player |
| Schema checking | Zod | Rejects broken game definitions before a game starts |
| Cards | SVG faces from a public-domain set, CSS transforms | Sharp at any size, light |
| Game server (online) | One Cloudflare Durable Object per room: holds the state, runs the engine, speaks WebSocket | No server to manage; each room isolated; built-in storage; sleeps when idle |
| Boring alternative | One Node.js process with WebSockets plus Postgres on a small VPS | Handles many rooms; more to run and patch yourself |
| Online transport | WebSocket with automatic reconnect and resume from the last sequence number | Works on any network, including mobile data |
| Local transport | WebRTC data channels from the GM's phone to each player, over its hotspot | The only browser route to phone-to-phone play without internet |
| Local handshake | QR codes both ways, with the connection offer compressed to keep the code scannable | Replaces the server handshake with no internet |
| Server storage | Durable Object storage: event logs, snapshots, shared game definitions | Survives restarts |
| Phone storage | IndexedDB (via Dexie) | Seat tokens, saved game definitions, local and single-player game logs |
| Hosting | Web app on Vercel | Near-zero cost |
| Fallback, native | Capacitor wrapper with Android Nearby Connections and iOS Multipeer Connectivity | Only if browser local mode fails the week-1 test |

**The web app goes on Vercel; the game server doesn't.** Vercel Functions accept WebSockets now, but the support is a public beta, connections close when the function hits its time limit (5 minutes by default), and players in one room may land on different function instances. A game server needs the opposite: one long-lived room that every player in it reaches. Durable Objects give exactly that, so the app on Vercel connects to rooms on Cloudflare.

## Phased roadmap

Each phase ends with a test that has to pass before the next one starts. Effort figures are rough guesses for one developer.

1. **Phase 0, engine spike and the local-mode test (\~1–2 weeks).** Reducer, zones, standard deck, one phone passed around. In parallel, a bare WebRTC link over a hotspot with no internet, QR handshake included, on your group's real phones.
   - Exit test: a full game of Rummy on one device, and 6 phones exchanging messages over a hotspot with mobile data off, with an iPhone and an Android phone each as host. Fail this, and local mode goes native.
2. **Phase 1, game server (\~3–4 weeks).** Room server running the engine, room codes and links, WebSocket sync, redaction, reconnect, turn timer, GM handover, the 4 built-in templates as plain tables, installable PWA.
   - Exit test: 5 phones on a mix of Wi-Fi and mobile data, a 30-minute game, networks switched off and on, the GM's phone turned off mid-game, the room's server restarted once, no state lost.
3. **Phase 2, local mode (\~2–3 weeks).** The engine running on the GM's phone, QR join flow, event log saved on the phone, resume after the host app reopens, battery and screen-on warnings.
   - Exit test: 6–8 phones, router unplugged and mobile data off, a 30-minute game, 2 players dropping and rejoining, the host app closed and reopened once.
4. **Phase 3, rule builder (\~4–5 weeks).** First, write 15 popular games in blocks on paper to fix the vocabulary. Then: 5 turn patterns (all but Bet round), the rule block library, Block / Warn / Note, the 2-minute builder, dummy-seat testing, sharing game definitions, counters, undo, shuffle hash.
   - Exit test: a non-technical friend builds Crazy Eights from a blank table in under 2 minutes, and at least 12 of the 15 test games need at most one Note.
5. **Phase 4, depth (only on demand).** Bet round pattern, describe-in-words AI, table display mode, custom decks, scripted rules for what blocks can't do, native wrapper.

## Risks, open questions, success metrics

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Browser WebRTC over a hotspot without internet fails on some phones | Medium–high | Week-1 test on real phones; native wrapper as the fallback |
| The rule library can't express the games people want | High | Test 15 games on paper before building; unsupported rules become Notes; add the Notes that keep coming up as new blocks |
| 13+ cards on a phone screen is fiddly | High | Tap-to-select, hand sorting, overlapping fan; test with Rummy because it's the worst case |
| Local host phone dies, sleeps or runs out of battery | Medium | Event log saved on the phone; screen-on lock; prefer an Android host on a power bank |
| Hotspot device limit is below your group size | Medium | Check your phones' limits; travel router on an inverter or power bank for big groups |
| Groups with a physical deck don't bother | Medium–high | The real value is "no deck at hand", friends in other places, and house rules. Prove repeat use in your own group before adding features |
| A server outage pauses every online game | Low–medium | Save every event; rooms resume on their own; local mode as the backup |
| Hosting cost grows with users | Low at first | Moves are tiny and rooms sleep when idle; set a usage alert from day one |

**Open questions**

- [ ] Which 15 games make up the rule-library test set? Pick the ones your group actually plays.
- [ ] Is the GM always also a player, or sometimes just the dealer?
- [ ] Are custom decks (Uno-style, your own images) needed in v1?
- [ ] Should spectators exist in v1?

**Success metrics**

- Under 60 s from opening the app to the first deal.
- Zero lost games across 20 test sessions.
- Over 95% of reconnects succeed without help.
- A non-developer builds a new game, rules included, in under 2 minutes.
- Your own group plays at least once a week for a month.
