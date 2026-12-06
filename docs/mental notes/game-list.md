# Game list

Every game across the four product types: what's built, and every candidate checked against [`docs/game-admission-checklist.md`](../game-admission-checklist.md).

- **Score** = Social appeal / Ease of understanding / Setup time / Repeatability / Differentiation, each 1–3.
- **Admit:** all hard gates pass, a total of 11 or more, and no 1 in Social appeal or Ease of understanding.
- **Effort:** A = an existing rules pattern; B = a new pattern (see `docs/new-game-checklist.md`).
- Product names avoid brands (e.g. Fill the Blank, Forehead); a brand appears here only to say what a game is like.

Status as of 2026-12-06: **14 built**, **15 candidates**. Of the candidates, 13 are admitted, 1 is deferred and 1 is skipped. Two are folded into other games (Categories into Name Place Animal Thing, Bingo into Housie), so the build order has 12 games.

---

## 1. Classic card games

The foundation: traditional games people already know and connect with a physical deck.

| Game | Status | Class | Notes |
|---|---|---|---|
| Teen Patti | Built | Build | Traditional Indian three-card betting game |
| 13-card Rummy | Built | Build | Classic Rummy |
| Bluff | Built | Build | Also known as Cheat |
| Kaali Teeri | Built | Build | Trick-taking with an auction and secret partners |
| Judgement | Built | Build | Predict how many tricks you'll take |
| Last Card | Built | Build | Shedding game with colour-card variations |
| Solitaire (Klondike) | Built | Build (exception) | Single-player: the lowest product-boundary tier. A deliberate exception |
| Hearts | **Built** (4 players, negative points) | **Build, admitted 12/15** (2/2/3/3/2) | Avoid points; pass three cards. The app enforces follow-suit and scores, and shooting the moon is automatic. Effort: the trick pattern plus a new scoring contract |
| Spades | **Built** (partners, nil, bags) | **Build, admitted 12/15** (2/2/3/3/2) | Partnership bidding. Overlaps heavily with Judgement (bid your tricks), so it adds little variety. Effort: the trick pattern with the bids contract plus fixed teams |

**My take:** seven games cover the classics well. Hearts adds the most variety; Spades is close to Judgement. Both come after the other three types.

## 2. Party games

For people already hanging out: funny, competitive, unpredictable.

| Game | Status | Class | Notes |
|---|---|---|---|
| Fill the Blank | Built | Build (exception) | Fill-in-the-blank humour. The judge's turn makes others wait; a deliberate exception |
| Forehead (guess the word, Heads Up-style) | **Built** | **Adapt, admitted 15/15** (3/3/3/3/3) | The guesser's phone shows only the timer; **everyone else's phone shows the word** and they give clues. Got it or Pass, auto-scoring. Better than one phone held to a forehead, because everyone sees the word. Effort B: a new "guess the word" pattern that Charades, Secret Word and Fishbowl then reuse |
| Charades | **Built** | **Adapt, admitted 13/15** (3/3/2/3/2) | The actor's phone shows a private word and the timer. **The other team's phones show the word** so they can watch knowingly and call fouls. Teams are scored automatically, and no more paper slips. Effort A once Forehead exists |
| Secret Word (describe it, Taboo-style) | **Built** | **Adapt, admitted 14/15** (3/3/2/3/3) | The describer sees the word and the words they mustn't say. **The other team sees the same and buzzes** a slip-up. Effort A once Forehead exists |
| Fishbowl | **Built** (pack words; typed slips later) | **Adapt, admitted 13/15** (3/2/2/3/3) | Everyone privately submits words on their phone (no paper). Three rounds on the same words: describe, one word, act. Setup is close to the one-minute limit, so offer pack words to skip submission. Effort A once Forehead exists, plus typed input |
| Draw & Guess (Pictionary-style) | **Built** (drawer marks the right guess) | **Adapt, admitted 14/15** (3/3/3/3/2) | The drawer draws on their phone; it appears live on every phone, and everyone types guesses that are checked automatically. Drawing with a finger on a phone is worse than paper. Effort: high. Needs a live drawing canvas synced over the room, the biggest technical lift on this list |
| Telephone Pictionary (draw relay) | Candidate | **Adapt, deferred** (adapted version 3/2/3/3/3) | The traditional paper version is a Skip. The digital version passes: everyone draws or describes at once on their own phone and the app passes the chains along. Deferred until Draw & Guess's canvas exists |

**My take:** one "guess the word" pattern unlocks four games (Forehead, Charades, Secret Word, Fishbowl). That makes it the best effort-to-value bet in the whole list. Categories moved to group games, merged with Name Place Animal Thing.

## 3. Icebreaker and conversation games

They make the platform useful even when nobody is looking for a game: couples, friends, new groups, trips.

| Game | Status | Class | Notes |
|---|---|---|---|
| Truth or Dare | Built | Adapt (exception) | Spin the bottle; one asker and one answerer per spin while others watch. **Review:** give watchers an action, e.g. vote on whether a dare counts |
| Never Have I Ever | Built | Build | Secret answers, revealed together |
| Would You Rather | Built | Build | Everyone picks in secret, then the debate |
| Most Likely To | Built | Build | Secret votes for another player, with a simultaneous reveal |
| Hot Seat | **Built** | **Adapt, admitted 14/15** (3/3/3/2/3) | The usual version is everyone asking one person questions out loud; on its own, that fails the own-screen rule. Redesign: the person in the hot seat answers a question in secret, everyone else predicts their answer, and points go to good guesses. Can reuse the Would You Rather question pack. Effort B (small) |
| Two Truths and a Lie | **Built** | **Adapt, admitted 13/15** (3/3/2/2/3) | The conventional spoken version is a Skip. Redesign: everyone privately types three statements; for each player, everyone votes in secret on the lie, then the reveal. Points for spotting lies and fooling people. Effort B, plus typed input (shared with Fishbowl and Name Place Animal Thing) |
| 21 Questions | Candidate | **Skip** | Two people asking each other questions out loud. The phone would only show questions while one person talks, which fails the own-screen rule. The good idea in it is covered by Hot Seat's "predict the answer" redesign |

**My take:** keep these one tap to start with a deep prompt bank. Hot Seat can reuse Would You Rather's content; Two Truths and a Lie needs typed input first.

## 4. Bingo, Housie and group games

For bigger groups, often with a host: family gatherings, office and college events, online get-togethers.

| Game | Status | Class | Notes |
|---|---|---|---|
| Mafia | Built | Adapt | Hidden roles on private screens; no narrator needed |
| Housie / Tambola | Built | Build (exception) | Host-led number calling (a deliberate exception); everyone marks their own ticket; claims are checked against the numbers called |
| Bingo (75-ball) | **Built** (Housie → Game: Bingo) | **Build, admitted 13/15, as a Housie variation** (2/3/3/2/3) | Too close to Housie to be a separate game. Add 75-ball 5×5 cards as a Housie option. Effort: extend the housie pattern with a new ticket type |
| Name Place Animal Thing (with Categories) | **Built** | **Build, admitted 14/15** (3/3/3/3/2) | Everyone gets the same letter and types answers on their own phone against the clock. Answers are revealed together, duplicates are scored automatically, and the group votes out bad answers. Categories (Scattergories-style) is the same game with custom categories, so it's a variation, not a second game. Effort B, plus typed input |
| Team Trivia | **Built** (100 questions, individual scoring) | **Build, admitted 13/15** (2/3/3/2/3) | Multiple-choice questions on every phone, individual or team scoring. Repeat play depends on a large, accurate, original question bank, which is the real cost. Effort B |
| Word Relay | Candidate | **Adapt, admitted 12/15** (2/3/3/2/2) | Take turns adding a word (e.g. it must start with the last letter) against a timer. Turn-based, so the others need an action: vote to challenge a word. Checking words needs a dictionary we don't have. Borderline |

**My take:** Name Place Animal Thing is very popular in India and naturally digital. Simultaneous private answers are exactly what phones are good at.

---

## Build order (admitted candidates)

Ranked by product-boundary tier, then effort (shared patterns first), then popularity and shareability.

| # | Game | Type | Class | Score | Why here |
|---|---|---|---|---|---|
| 1 ✓ | Forehead (built) | Party | Adapt | 15 | Top score; builds the "guess the word" pattern that four games share |
| 2 ✓ | Name Place Animal Thing (+ Categories) (built) | Group | Build | 14 | Hugely popular, naturally digital; builds typed input |
| 3 ✓ | Hot Seat (built) | Icebreaker | Adapt | 14 | Small build; reuses Would You Rather's prompts |
| 4 ✓ | Charades (built) | Party | Adapt | 13 | Cheap once Forehead exists; strong party appeal |
| 5 ✓ | Secret Word (built) | Party | Adapt | 14 | Cheap once Forehead exists |
| 6 ✓ | Two Truths and a Lie (built) | Icebreaker | Adapt | 13 | Uses the typed input from #2 |
| 7 ✓ | Fishbowl (built) | Party | Adapt | 13 | Forehead's pattern plus typed input |
| 8 ✓ | Team Trivia (built) | Group | Build | 13 | High tier, but needs a big question bank |
| 9 ✓ | Bingo (Housie variation) (built) | Group | Build | 13 | Small extension of Housie |
| 10 ✓ | Draw & Guess | Party | Adapt | 14 | (built) |
| 11 ✓ | Hearts | Classic card | Build | 12 | (built) |
| 12 ✓ | Spades | Classic card | Build | 12 | (built) |
| — | Word Relay | Group | Adapt | 12 | Borderline; needs a dictionary |
| — | Telephone Pictionary | Party | Adapt (deferred) | — | Revisit after Draw & Guess |
| — | 21 Questions | Icebreaker | Skip | — | Fails the own-screen rule |
