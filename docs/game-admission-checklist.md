# Game admission checklist

Every proposed game goes through this checklist **before any code is written**, and gets a line in the [decisions log](#decisions-log). A game is only built once it is admitted as **Build** or **Adapt**. After that, building and testing follow [`new-game-checklist.md`](new-game-checklist.md), whose last step re-checks this one.

## The question

Don't ask whether a game is popular, whether people enjoy it in person, or whether it is easy to build. Ask:

> **Does this game translate naturally into a mobile multiplayer experience where every player is using their own phone?**

Popularity and build effort decide the **order** we build admitted games in. They never decide **whether** a game is admitted.

---

## Step 1. Hard gates (all must pass)

Any **No** ends the review: the game is **Skip**, or goes back for redesign (Step 3).

- [ ] **Own-screen rule:** every player has a meaningful interaction on their own phone each round (voting, choosing, answering, playing a card). One phone showing questions while everyone watches fails.
  - *Deliberate exceptions* (e.g. Housie's host-led calling) are allowed only if written into the decision with the reason. Even then, every other player still has something to do on their phone.
- [ ] **Starts in under a minute:** from opening the app to the first move, including room join, without a rules lecture. Options have sensible defaults.
- [ ] **Learnable on screen:** a new player can follow it from the status line and the one-page rules sheet alone (the UI must be self-explanatory).
- [ ] **The phone does real work:** the app carries something essential, such as secret information, prompts, timing, voting, scoring or rule enforcement. Acting, talking and laughing in the room are welcome; this is for people hanging out. But the game must not depend on something phones can't carry, such as paper passed around, a physical board or one person's long spoken story.
- [ ] **Fits the product boundaries** (`docs/mental notes/product-boundries.md`). *Very high*: classic card, party, icebreaker/conversation, Housie/bingo/group. *High*: trivia, simple word and guessing games. *Medium*: lightweight board games. *Low*: complex strategy, large-scale multiplayer, single-player casual. A Low-priority game needs a stated reason to jump the queue.
- [ ] **Ours to ship:** a generic name and our own content and art. No copying a branded game's name, cards, prompts or look (e.g. "Fill the Blank", not the brand). Any 18+ content sits behind an explicit mode.

## Step 2. Classify: Build, Adapt or Skip

| Class | Test | Examples |
|---|---|---|
| **Build**: naturally digital | Playing on phones is as good as or better than playing in person. Everyone takes part independently on their own phone, with no redesign needed. | Rummy, Bluff, Would You Rather, Housie |
| **Adapt**: needs a digital redesign | The original works verbally or physically, but voting, timers, prompts, private screens or similar mechanics make it work on phones. **The redesign must be written down** (Step 3). | Charades, Mafia, Heads Up-style guessing |
| **Skip**: loses its appeal | The fun depends on physical interaction, watching body language, speaking, drawing or improvising in a shared space. Phones would add steps without making it better. | Traditional Telephone Pictionary, conventional Two Truths and a Lie |

A Skip isn't permanent: the game can come back as **Adapt** with a concrete redesign.

## Step 3. Adapt only: the redesign test

Write the redesign in one paragraph, then check:

- [ ] **Named mechanics:** which digital mechanics replace the physical ones (secret vote, timer, private prompt, simultaneous reveal, auto-scoring)?
- [ ] **Each one improves the game:** removes a pain such as cheating, scorekeeping, peeking, slow turns or one loud player dominating. A mechanic that only exists to make it "work on a phone" is a red flag.
- [ ] **Step count:** count a player's taps per round. If it is clearly more effort than playing in person, with nothing gained, the game is **Skip**.
- [ ] The redesigned game still passes every hard gate.

## Step 4. Score

Score each criterion **1–3**. Write one sentence of evidence per score, not just a number.

| Criterion | 1 | 2 | 3 |
|---|---|---|---|
| **Social appeal**: does it get people interacting? | Players act alone | Some banter | Every round sparks talk, laughs or argument |
| **Ease of understanding**: can someone learn it quickly? | Needs teaching or a demo round | Clear after one round | Obvious from the first screen |
| **Setup time** | Over a minute, or needs choices up front | Under a minute with one choice | Join and tap Start |
| **Repeatability**: will people play it again? | Same every time | Some variety | Fresh each game (deep content, randomness, other players) |
| **Differentiation**: does our platform add something? | Same as in person | Some help (dealing, scoring) | Does what in person can't (secret votes, simultaneous reveal, hidden roles, rule enforcement) |

**Admit:** all hard gates pass, total **≥ 11 of 15**, and no 1 in Social appeal or Ease of understanding.

**Build order:** among admitted games, rank by priority. Use the product-boundary tier first, then:

- **Development effort:** reuses an existing pattern (cheap) or needs a new pattern (see `new-game-checklist.md`, workflows A and B);
- **Popularity and shareability.**

## Step 5. Record the decision

Add a row to the [decisions log](#decisions-log): game, class, score, own-screen exception (if any), effort (A = existing pattern, B = new pattern), decision, date. For Adapt, link the redesign paragraph.

## Step 6. Before release (re-check)

After building, during the browser QA in `new-game-checklist.md`:

- [ ] On every phone, every player had something meaningful to do each round, or only the documented exception applied.
- [ ] A first-time player started a game in under a minute and finished a round without opening the rules.
- [ ] The finished game still matches its class. An Adapt that ended up clunky goes back to Step 3.

---

## Worked examples

| Game | Class | Score | Why |
|---|---|---|---|
| Would You Rather | Build | 15/15 | Everyone gets the same question, picks independently, and the group sees all picks at once. Reuses the `nhie` pattern (A). |
| Most Likely To | Build | 15/15 | Secret votes with a simultaneous reveal: better than pointing, where people copy each other. |
| Housie | Build (exception) | 13/15 | The host calls the numbers (deliberate exception). Everyone else marks their own ticket and claims on their phone; the app checks claims against the numbers actually called. Scales to large groups. |
| Mafia | Adapt | 14/15 | Private role screens and secret night picks replace eyes-closed rounds and a narrator. Better than in person: no peeking, the narrator gets to play. |
| Charades | Adapt | (redesign needed) | The actor's phone shows a private word and a timer, and guessers type or tap guesses with auto-scoring. Passes only if guessers' phones do more than show a scoreboard. |
| Two Truths and a Lie (conventional) | Skip | — | Spoken statements plus listening; a phone adds typing without adding fun. Could come back as Adapt: everyone writes three statements privately, all vote at once, score fooling people. |
| Telephone Pictionary (traditional) | Skip | — | Built on drawing and passing paper in a shared space. |

---

## Decisions log

Rows for games built before this checklist are **proposed retro-classifications**: confirm or change them.

| Game | Class | Own-screen exception | Effort | Decision | Date |
|---|---|---|---|---|---|
| Teen Patti | Build | — | existing | Removed 2026-12-26 | before 2026-12 |
| 13-card Rummy | Build | — | existing | Removed 2026-12-26 | before 2026-12 |
| Bluff | Build | — | existing | Built | before 2026-12 |
| Kaali Teeri | Build | — | existing | Built | before 2026-12 |
| Judgement | Build | — | existing | Built | before 2026-12 |
| Last Card | Build | — | existing | Built | before 2026-12 |
| Solitaire (Klondike) | Build | Single-player (Low boundary tier) | existing | Built | before 2026-12 |
| Fill the Blank | Build | Judge picks while others wait | existing | Built | before 2026-12 |
| Truth or Dare | Adapt | One asker and one answerer per spin; others watch | existing | Built (review: give watchers an action?) | before 2026-12 |
| Never Have I Ever | Build | — | existing | Built | before 2026-12 |
| Most Likely To | Build | — | B (new `mlt` pattern) | Built | 2026-12-06 |
| Would You Rather | Build | — | A (`nhie` pattern) | Built | 2026-12-06 |
| Mafia | Adapt | — | existing | Built | before 2026-12 |
| Housie | Build | Host calls numbers | existing | Built | before 2026-12 |
| Forehead (Heads Up-style) | Adapt | — | B (`guess` pattern) | **Built**; Step 6 re-check passed (browser QA) | 2026-12-06 |
| Name Place Animal Thing (+ Categories) | Build | — | B (`npat` pattern + typed input) | **Built**; Step 6 re-check passed (browser QA) | 2026-12-06 |
| Hot Seat (predict the answer) | Adapt | — | B (`hotseat` pattern) | **Built**; Step 6 re-check passed (browser QA) | 2026-12-06 |
| Secret Word (Taboo-style) | Adapt | — | A (`guess` pattern + `teams`, Buzz) | **Built**; Step 6 re-check passed (browser QA) | 2026-12-06 |
| Draw & Guess (Pictionary-style) | Adapt | — | B (`draw` pattern) + room drawing channel | **Built** (the drawer taps the right guess; no auto-check). Step 6 re-check passed (browser QA) | 2026-12-06 |
| Charades | Adapt | — | A (`guess` pattern + `teams`) | **Built**; Step 6 re-check passed (browser QA) | 2026-12-06 |
| Fishbowl | Adapt | — | A (`guess` pattern + `teams` + `bowl`) | **Built** with pack words; typed slips deferred. Step 6 re-check passed (browser QA) | 2026-12-06 |
| Two Truths and a Lie (secret-vote redesign) | Adapt | — | B (`twotruths` pattern + typed input) | **Built**; Step 6 re-check passed (browser QA) | 2026-12-06 |
| Team Trivia | Build | — | B (`trivia` pattern, 100 questions) | **Built** (individual scoring; team scoring and a bigger bank later). Step 6 re-check passed (browser QA) | 2026-12-06 |
| Bingo (75-ball) | Build | Host calls numbers | Housie variation (`bingo` flag) | **Built** as a Housie variation; Step 6 re-check passed (browser QA) | 2026-12-06 |
| Hearts | Build | — | trick + `hearts` contract + legal rules | **Built** (4 players; points shown negative; no-points-on-first-trick rule not enforced). Step 6 re-check passed (browser QA) | 2026-12-06 |
| Spades | Build | — | trick + bids (`spades`) + teams | **Built** (fixed partners, nil, bags; no blind nil). Step 6 re-check passed (browser QA) | 2026-12-06 |
| German Whist | Build | The other player always has the next move | A (`trick` pattern + `whist`) | **Built** 13/15 (social 2, easy 2, setup 3, repeat 3, ours 3): a two-player game, dealing and trump done by the app | 2026-12-23 |
| Golf | Build | Turn-based; two flips together at the start | B (`golf` pattern) | **Built** 13/15 (social 2, easy 3, setup 3, repeat 3, ours 2): scores itself, nobody can peek | 2026-12-23 |
| Four in a Row | Build | Two players, turn-based | B (`four` pattern) | **Built** 13/15 (social 2, easy 3, setup 3, repeat 3, ours 2): app drops, spots the line, keeps the match score. Rules: `board-and-property-games.md`. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-23 |
| Sea Battle | Build | Two players; both place at once, then turns | B (`battle` pattern) | **Built** 14/15 (social 2, easy 3, setup 3, repeat 3, ours 3): hidden fleets, honest hits. No clock on placing. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-23 |
| Who Is It? | Build | Two players; the other answers each question | B (`who` pattern, own 24 faces) | **Built** 14/15 (social 3, easy 3, setup 3, repeat 2, ours 3): secret faces, the other player answers every question. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-23 |
| Land Grab | Build | Turn-based; everyone hit by a card pays or blocks | B (`land` pattern, own 106-card deck) | **Built** 13/15 (social 3, easy 2, setup 3, repeat 3, ours 2): own streets, names and faces; the app does the money. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-23 |
| Land Grab: Cut Throat | Build | As Land Grab | A (`land` pattern, own 115-card deck) | **Built** 13/15 (social 3, easy 2, setup 3, repeat 3, ours 2): meaner cards and IOUs, tracked by the app. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-23 |
| Speed | Build | Two players, both at once | B (`speed` pattern) | **Built** 14/15 (social 3, easy 3, setup 3, repeat 3, ours 2): the app spots when both are stuck and settles who was first. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-26 |
| Ten Rush | Build | Two players, both at once | B (`ten` pattern) | **Built** 14/15 (social 3, easy 3, setup 3, repeat 3, ours 2): suggested as "Rush Hour", a branded puzzle's name, so renamed. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-26 |
| Scat | Build | Turn-based; players out of lives watch | B (`scat` pattern) | **Built** 13/15 (social 2, easy 2, setup 3, repeat 3, ours 3): scores, last turns and lives kept by the app. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-26 |
| Elevens | Build | Turn-based | B (`elevens` pattern) | **Built** 12/15 (social 2, easy 2, setup 3, repeat 3, ours 2): shows every way a card can take. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-26 |
| Go Boom | Build | Turn-based | B (`boom` pattern) | **Built** 13/15 (social 2, easy 3, setup 3, repeat 3, ours 2): enforces matching and drawing. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-26 |
| Same Same | Build | Everyone at once | B (`same` pattern, own 57-card deck and pictures) | **Built** 14/15 (social 3, easy 3, setup 3, repeat 3, ours 2): a symbol-spotting race with our own name and art. Step 6: scripted phone QA passed; not yet tried with first-time players | 2026-12-26 |
| Imposter | Build | One word each; clues and argument out loud, the host enters the vote; one phone passed round or one each | B (`imposter` pattern, own word pairs) | **Built** 14/15 (social 3, easy 3, setup 3, repeat 3, ours 2): secret words, roles, clock and scoring kept by the app. From a brief with another app's screenshots: layout only, our own name, words and art. Step 6: not yet tried with first-time players | 2026-12-29 |
| The Lobbyist | Build | Everyone answers, argues and votes at once; the debate is out loud | B (`lobbyist` pattern, own 145 yes/no questions) | **Built** 14/15 (social 3, easy 2, setup 3, repeat 3, ours 3): secret answers, sides and votes, clock and scoring kept by the app. Step 6: scripted phone QA only; not yet tried with first-time players | 2026-12-30 |
| Goose | Build | Turn-based; nothing to choose, everyone watches each throw | B (`goose` pattern) | **Built** 12/15 (social 2, easy 3, setup 3, repeat 2, ours 2): the app moves the geese, knows every square and tracks who is stuck. A centuries-old game; the board is a public-domain (CC0) Dutch print, the scarves are ours. Rules: `board-and-property-games.md`. Not yet tried with first-time players | 2026-12-31 |
| Bagh Chal | Build | Two players, turn-based | B (`bagh` pattern) | **Built** 13/15 (social 2, easy 2, setup 3, repeat 3, ours 3): the app shows every legal point, spots a trapped tiger and refuses repeats, which is hard to track by hand. A traditional game from Nepal; the board is drawn by us and the pieces are cut from old public-domain prints. Rules: `board-and-property-games.md`. Not yet tried with first-time players | 2026-12-31 |
| Reversi | Build | Two players, turn-based | B (`reversi` pattern) | **Built** 13/15 (social 2, easy 2, setup 3, repeat 3, ours 3): the app marks every square you can play, turns the discs, passes and counts. A public game from 1880s London under its own name; our own board and discs. Rules: `board-and-property-games.md`. Step 6: scripted phone QA only; not yet tried with first-time players | 2026-12-31 |
| The Mansion of Happiness | Build | Turn-based; one tap a turn, but a throw can move or free anyone | B (`mansion` pattern) | **Admitted** 12/15 (social 2: swaps and prison draw groans; easy 3: throw and watch; setup 3; repeat 2: all luck; ours 2: enforces 17 fiddly rules and explains every picture). Name and board from 1843, long out of copyright. Rules: `board-and-property-games.md`. Step 6: not yet tried with first-time players | 2026-12-31 |
| Latrunculi | Build | Two players, turn-based | B (`latrunculi` pattern) | **Built** 13/15 (social 2, easy 2, setup 3, repeat 3, ours 3): the app shows where a soldier can go, spots every trap and rescue, and places the rest of your army for you. An ancient Roman game under its own old name, our own board and wording. Rules: `board-and-property-games.md`. Scripted phone QA only; not yet tried with first-time players | 2026-12-31 |
| Kriegsspiel | Adapt | Two players, both plan at once | B (`krieg` pattern, own map, missions and blocks) | **Built** 11/15 (social 2, easy 2, setup 2, repeat 3, ours 2). A complex strategy game, so Low in the product boundaries: built because the owner asked for it. The redesign: the app is the umpire, so nobody has to sit out, and hidden armies stay honest. Setup is 2 because a first game needs a minute of reading. Rules: `board-and-property-games.md`. Step 6: scripted phone QA only; not yet tried with first-time players | 2026-12-31 |
| Word Relay | Adapt | Turn-based; others vote on challenges | B + dictionary | Admitted 12/15 (borderline) | 2026-12-06 |
| Telephone Pictionary (draw relay) | Adapt | — | needs Draw & Guess canvas | Deferred | 2026-12-06 |
| 21 Questions | Skip | — | — | Rejected: fails the own-screen rule | 2026-12-06 |

Detail and reasoning for each candidate: `docs/mental notes/game-list.md`.
