# Rule library: 15 games on paper (F2)

This is the PRD's paper exercise: write 15 games as rule blocks before any rules code exists, count the Notes, and fix the v1 vocabulary. The **Vocabulary decision** section below is the spec for the Zod schema in `packages/rules` (I1/I2).

## Decision

- **The PRD library as written fails the exit criterion: 4 of 15 games need at most 1 Note.** The gaps are scoring (card values, counter comparisons, game end), teams, trump variants and wild cards. Every trick game played in India needs at least two of these.
- **With 11 additions it passes: 13 of 15.** The two failures are Teen Patti (bet-round is Phase 4) and 29 (auction and hidden trump). Both are expected and need a pattern, not more blocks.
- **The biggest single change:** replace the PRD's separate "hand has N cards" and "round number is N" with one comparison, `cmp: [Amount, op, Amount]`. Hearts, Kachuful, Andar Bahar, Klondike and Court Piece then need no extra condition types.
- **Drop:** the `turnEnd` trigger (no game used it). Reshape "hand rank" from a condition into a player selector, `bestHand`.
- **The 2-minute build holds only for simple shedding and claim games** (Crazy Eights, Bluff, Snap). Trick and scoring games take 2½–3½ minutes from blank. They should ship as templates the GM copies (the PRD's house-rule scenario).

## The 15 games

Chosen for an Indian group: 9 Indian favourites plus 6 global games, covering all 6 turn patterns.

| # | Game | Origin | Pattern | Why it's in |
| --- | --- | --- | --- | --- |
| [01](games/01-teen-patti.md) | Teen Patti | IN | bet-round | PRD scenario; the bet-round stress test |
| [02](games/02-andar-bahar.md) | Andar Bahar | IN | free | GM-dealt, side bets on counters |
| [03](games/03-rummy-13.md) | 13-card Rummy | IN | draw-discard | PRD scenario; wild jokers, meld checking |
| [04](games/04-gin-rummy.md) | Gin Rummy | global | draw-discard | knock and deadwood |
| [05](games/05-bluff.md) | Bluff / Cheat | IN/global | play-and-claim | PRD scenario; the only claim game |
| [06](games/06-klondike.md) | Klondike | global | free | PRD scenario (solo); build up and down |
| [07](games/07-snap.md) | Snap | global | free | PRD's free-play example; real-time race |
| [08](games/08-crazy-eights.md) | Crazy Eights | global | play-or-draw | PRD's worked example |
| [09](games/09-uno-style.md) | Uno-style (standard deck) | IN/global | play-or-draw | skip, reverse, draw 2 |
| [10](games/10-hearts.md) | Hearts | global | trick | penalty-card scoring |
| [11](games/11-mendikot.md) | Mendikot | IN | trick | teams, capture the 10s, cut-hukum trump |
| [12](games/12-court-piece.md) | Court Piece / Rang | IN | trick | teams, trump chosen mid-deal |
| [13](games/13-twenty-nine.md) | 29 | IN | trick | custom rank order, bidding, hidden trump |
| [14](games/14-kachuful.md) | Kachuful / Judgement | IN | trick | bid exact tricks, rotating trump, deal by round |
| [15](games/15-gadha.md) | Gadha / Bhabhi | IN | trick | an off-suit card ends the trick and the winner picks it up |
| [16](games/16-kaali-teeri.md) | Kaali Teeri | IN | trick + `auction` | added later (built-in template): auction, secret partners called by card, bid-team scoring |

Dropped from the suggested list, with reasons:
- **Spades:** Court Piece plus Kachuful already cover teams with bids, and "spades broken" is the same `cmp` as hearts broken.
- **Blackjack:** bet-round again, plus banker logic.
- **Go Fish:** needs an "ask a player for a rank" interaction. Worth a look if the group plays it, because it adds about 2 Notes.
- **Seep / Sweep:** popular in Punjab. Capturing cards by sum needs a capture effect, so it would add about 3 Notes. It is the main Indian game this library cannot do.

## Summary

Blocks = rules entries that are not Notes, plus card-order fields set. Notes = rules players enforce by hand. PRD-only = Notes when only the PRD v1 library is used: each block that needs an addition becomes a Note, and blocks for the same idea are merged.
Build time on a phone, from a blank table = 80 s (PRD steps 1–5 and 7) + 10 s per block + 15 s per Note + 5 s per zone beyond 3.

| # | Game | Pattern | Blocks | Notes | PRD-only Notes | Build | ≤1 Note (final / PRD-only) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 01 | Teen Patti | bet-round | 2 | **2** | 2 | 2:10 | ✗ / ✗ |
| 02 | Andar Bahar | free | 5 | 0 | 2 | 2:15 | ✓ / ✗ |
| 03 | 13-card Rummy | draw-discard | 6 | 1 | 3 | 2:45 | ✓ / ✗ |
| 04 | Gin Rummy | draw-discard | 4 | 1 | 3 | 2:25 | ✓ / ✗ |
| 05 | Bluff | play-and-claim | 3 | 0 | 1 | 1:55 | ✓ / ✓ |
| 06 | Klondike | free | 4 | 1 | 3 | 2:20 (template) | ✓ / ✗ |
| 07 | Snap | free | 1 | 1 | 1 | 1:45 | ✓ / ✓ |
| 08 | Crazy Eights | play-or-draw | 4 | 0 | 0 | 2:00 | ✓ / ✓ |
| 09 | Uno-style | play-or-draw | 7 | 1 | 1 | 2:45 | ✓ / ✓ |
| 10 | Hearts | trick | 7 | 1 | 5 | 2:50 | ✓ / ✗ |
| 11 | Mendikot | trick | 7 | 0 | 4 | 2:35 | ✓ / ✗ |
| 12 | Court Piece | trick | 6 | 0 | 3 | 2:25 | ✓ / ✗ |
| 13 | 29 | trick | 8 | **3** | 7 | 3:30 | ✗ / ✗ |
| 14 | Kachuful | trick | 7 | 1 | 5 | 2:50 | ✓ / ✗ |
| 15 | Gadha | trick | 3 | 1 | 2 | 2:10 | ✓ / ✗ |
| | **Total** | | **74** | **13** | **42** | | **13/15 / 4/15** |

**Exit criterion (at least 12 of 15 need ≤1 Note): PASS with the final vocabulary (13/15). FAIL with the PRD library alone (4/15).**
Margin: one game. Dropping any one of `cmp`, `values`, `forms`, `endGame` or `each` breaks the criterion. Any other addition, dropped alone, costs at most 1 game.

Remaining Notes, all good candidates for later blocks: bet-round stakes ×2, 29's auction, hidden trump and pair, Rummy drop, Gin layoff scoring, Hearts passing, Kachuful hook, the Uno "last card" call, the Snap race, Klondike's waste-from-stock rule, Gadha's finishing order. None of them comes up in more than one game, so no further block is justified yet.

## Vocabulary decision (v1 spec)

Notation: `?` = optional; `A | B` = union; `T[]` = array. Defaults in brackets. ★ = an addition to or change from the PRD library.

### Types used everywhere

| Type | Shape |
| --- | --- |
| `Rank` | `"A" \| "2" … "10" \| "J" \| "Q" \| "K" \| "JOKER"` |
| `Suit` | `"S" \| "H" \| "D" \| "C"` |
| `CardCode` | rank + suit, e.g. `"2C"`, `"10H"`, `"AS"` |
| `CardFilter` | `{ rank?: Rank \| Rank[], suit?: Suit \| Suit[], colour?: "red" \| "black" }` |
| `ZoneId` | a zone id; `"x*"` = every copy of a zone with `copies` ★ |
| `ZoneSel` | `ZoneId \| ZoneId[]` (matches any) |
| `ZoneRef` | `ZoneId` (a zone owned by `each` resolves to `self`'s) `\| "target"` (the zone being played to) `\| "played"` (the cards just played) `\| { zone: ZoneId, of: PlayerRef \| "all" }` |
| `PlayerRef` | `"self" \| "owner" \| "next" \| "prev"★ \| "others"★ \| "opponents"★ \| "trickWinner"★ \| "claimer"★ \| "challenger"★ \| { most: CounterId \| CounterId[] }★ \| { least: CounterId \| CounterId[] }★ \| { bestHand: { zone: ZoneId, order: "teenPatti" \| "poker" } }★` |
| `SeatRef` (setup) ★ | `"dealer" \| "afterDealer" \| { most: CounterId }` |
| `Op` | `"eq" \| "ne" \| "lt" \| "lte" \| "gt" \| "gte"` |
| `Amount` ★ | `number \| "round" \| ({ count: ZoneRef, where?: CardFilter } \| { sum: ZoneRef, where?: CardFilter } \| { deadwood: ZoneRef } \| { counter: CounterId, of?: PlayerRef ["self"] }) & { times?: number, plus?: number, max?: number }` |

Reference meanings:

| Ref | Meaning |
| --- | --- |
| `self` | the player who acted; in a `trickComplete` rule, the trick winner; in an `each` rule, the player being looped over |
| `owner` | owner of the trigger zone |
| `next`, `prev` | players after and before `self` in turn order |
| `others` | everyone except `self` |
| `opponents` | the other team (or `others` when there are no teams) |
| `trickWinner` | holder of the best card in the trick so far |
| `claimer`, `challenger` | the two sides of a `challenge` |
| `most`, `least` | the seat or team with the highest or lowest counter; later ids in a list break ties |
| `bestHand` | the best hand by the given order among seats still in |
| Amount `count` | number of cards in the zone (`of: "all"` adds up every seat's copy) |
| Amount `sum` | card values in the zone |
| Amount `deadwood` | value of the cards left over after the best set/run grouping |
| Modifiers | applied as `min(value × times + plus, max)` |

### Rule envelope

```ts
type Rule = { id?: string; mode?: "block" | "warn" | "note" /* ["warn"] */ } & (
  | { legal: Cond; zone?: ZoneSel }                       // [zone = pattern play zone; required for free & draw-discard]
  | { when: Trigger; zone?: ZoneSel; each?: true /*★*/; if?: Cond; then: Effect | Effect[] }
  | { note: string }                                        // mode is always "note"
);
```

| Key | Semantics |
| --- | --- |
| `legal` | Checks each player move into `zone`. In a multi-card move, the card checked is the one that lands on the target. Several legal rules on one zone must all pass; use `any` for "or". **In the trick pattern a legal rule fails open:** if no card in the mover's hand satisfies it, any card passes it. This covers both "follow suit unless void" and "only hearts left". |
| `when` | Rules with the same trigger run in array order, and effects run in order. |
| `each` ★ | Runs the rule once per seat, with `self` bound to that seat. Used by Andar Bahar, Rummy, Hearts and Kachuful. |
| `mode` | Legal rules: `block` rejects the move, `warn` allows it and flags it in the log (the GM can undo), `note` only displays. `when` rules: `block` and `warn` apply effects automatically; `note` only displays. |

### Triggers

| JSON | Params | Fires when | Used by |
| --- | --- | --- | --- |
| `"played"` | `zone?: ZoneSel` [pattern play zone; any zone in free] | a player moves card(s) into the zone | 8 games |
| `"turnStart"` | — | a seat's turn begins (after any challenge window) | Bluff |
| `"zoneEmpty"` | `zone: ZoneSel` (required) | the zone becomes empty | Crazy Eights, Uno |
| `"trickComplete"` | — | every seat has played to the trick, before it moves to `wonZone` | 5 trick games |
| `"roundEnd"` | — | the round ends (by `win`, `endRound`, the pattern, or the GM) | 9 games |
| `"noLegalPlay"` | — | a turn starts and the player has no legal card (PRD sugar) | Crazy Eights, Uno |
| `"challenge"` ★ | — | someone challenges a claim (play-and-claim) | Bluff |
| ~~`"turnEnd"`~~ | — | **dropped: no game used it** | — |

### Conditions

| JSON | Params | True when | Used by |
| --- | --- | --- | --- |
| `{ any: Cond[] }`, `{ all: Cond[] }`, `{ not: Cond }` | — | logic | most games |
| `{ matchesTop: ("suit" \| "rank" \| "colour")[], zone?: ZoneRef }` | zone [`"target"`] | the played card shares any listed attribute with the zone's top card *before* the move. A suit picked with `chooseSuit` replaces the top card's suit. | Crazy Eights, Uno, Klondike, Andar Bahar |
| `{ rank: Rank \| Rank[] }`, `{ suit: Suit \| Suit[] }`, `{ colour: "red" \| "black" }` | — | the played card is named | 5 games (`colour` unused) |
| `{ rankVs: { cmp: "higher" \| "lower" \| "next"★ \| "prev"★, card?: "top" \| "led", zone?: ZoneRef } }` | card [`"top"`], zone [`"target"`] | compared by card order; `next`/`prev` = exactly one step | Klondike (`next`/`prev` only) |
| `{ followsSuit: true }` | — | the played card is the led suit, or it is the lead | all trick games |
| `{ forms: { of?: ZoneRef, groups: "set" \| "run" \| "setOrRun", size?: number, minRuns?★: number, minPureRuns?★: number, maxDeadwood?★: number } }` | of [`"played"`], size [3] | the cards can be split into groups as given, with wild cards per `cardOrder.wild` | Rummy, Gin |
| `{ matchesClaim: true }` ★ | — | every card of the last play matches the claim | Bluff |
| `{ cmp: [Amount, Op, Amount] }` ★ | — | the comparison holds. Replaces PRD "hand has N cards" (`[{count:"hand"},"eq",N]`) and "round number is N" (`["round","eq",N]`) | 9 games |

The editor's sentence blanks compile to these shapes. "Hand has [N] cards" stays a sentence in the editor and compiles to `cmp`.

### Effects

| JSON | Params | Does | Used by |
| --- | --- | --- | --- |
| `{ skip: number }` | — | skip that many next players | Uno |
| `{ reverse: true }` | — | flip the turn order (with 2 players, acts as skip) | Uno |
| `{ draw: number, who?: PlayerRef }` | who [`"self"`] | that player draws from the pattern's draw zone | Crazy Eights, Uno |
| `{ chooseSuit: true }` | — | `self` names the suit for the next `matchesTop` | Crazy Eights, Uno |
| `{ move: { from: ZoneRef, to: ZoneRef, count: number \| "all", faceUp?: boolean } }` | — | move the top cards | Bluff, Gadha |
| `{ points: { who: PlayerRef, counter?: CounterId, add: Amount } }` | counter [`"points"`] | add to a counter (negative to remove). A team counter credits the player's team; a multi-player `who` applies to each. | 9 games |
| `{ endRound: true }` | — | end the round | Andar Bahar |
| `{ win: PlayerRef }` | — | that seat or team wins the round, and the round ends | 8 games |
| `{ endGame: PlayerRef }` ★ | — | end the match; that seat or team wins. With no `endGame` rule, the match is one round. | Gin, Hearts, 29, Kachuful |
| `{ endTrick: true }` ★ | — | end the current trick now; `trickWinner` leads next | Gadha |

### Card order (top-level `cardOrder`, beside `turn` and `rules`)

```ts
type CardOrder = {
  ace?: "high" | "low" | "both" /*★ A-2-3 and Q-K-A*/;         // ["high"]
  ranks?: Rank[];                                                // high → low; overrides ace (29)
  trump?: Suit | "none" | "firstOffSuit"★ | { rotate: (Suit | "none")[] }★ | { choose: SeatRef }★;  // ["none"]
  values?: { default?: "face" | number; cards?: (CardFilter & { value: number })[] };  // ★ first match wins
  wild?: { jokers?: boolean; rankOf?: ZoneId };                  // ★ wild cards fill any set/run, score 0
};
```

- `"face"` means A = 1, 2–10 = pip value, J/Q/K = 10, JOKER = 0.
- Trump `firstOffSuit` (Mendikot): the suit of the first card played by someone who cannot follow.
- Trump `rotate` (Kachuful): indexed by round, wrapping around.
- Trump `choose`: set by the setup step `chooseTrump`.
- Trick winner: the highest trump in the trick, else the highest card of the led suit.

### Turn patterns (top-level `turn`: a pattern name, or `{ pattern, ...params }`)

| Pattern | Params [default] | Built-in behaviour |
| --- | --- | --- |
| `free` | — | no phases; the advisory turn marker still shows whose go it is |
| `draw-discard` | `drawFrom: ZoneId[]` [`["draw","discard"]`], `discardTo: ZoneId[]` [`["discard"]`] | draw 1, then discard 1; extra `discardTo` zones are finish zones (Rummy `show`, Gin `knock`) |
| `play-or-draw` | `playTo` [`"discard"`], `drawFrom` [`"draw"`] | play 1 legal card, or draw (`noLegalPlay`) |
| `play-and-claim` | `playTo`, `claim: "rank"`, `maxCards` [4], `sameClaim` [true], `clearTo` | play face down and claim; a challenge window follows; when all pass, the stack goes to `clearTo` and the last player to play leads |
| `trick` | `trickZone`, `wonZone` (seat-owned = the winner's; table-owned = shared), `firstLead: "afterDealer" \| { holds: CardCode }` ★ | each seat plays 1; the winner takes the trick and leads next |
| `bet-round` | `pot`, `chips`, `boot`, `showAt` (Phase 4) | boot, bet, call, raise, fold, show; the pot goes to the `win` seat |

### Additions, and why

| ★ Addition | Games that need it | PRD-only Notes removed | Games it helps reach ≤1 Note |
| --- | --- | --- | --- |
| `cmp` + `Amount` (count of any zone, `where` filter, counter, `round`, modifiers) | Andar Bahar, Klondike, Hearts, Court Piece, Kachuful, Gin, 29 (+ Bluff and Snap as the PRD equivalent) | 7 | Andar Bahar, Klondike, Hearts, Kachuful |
| `cardOrder.values` + Amount `sum` | Rummy, Gin, Hearts, Mendikot, 29 | 5 | Rummy, Hearts, Mendikot |
| `forms` extended (`of`, `minRuns`, `minPureRuns`, `maxDeadwood`) + `cardOrder.wild` + ace `both` + Amount `deadwood` | Rummy, Gin | 3 | Rummy, Gin |
| `endGame` + selectors `most` / `least` (tie-break list) | Gin, Hearts, Kachuful, 29, Mendikot | 4 | Gin, Hearts, Kachuful |
| `teams: "opposite"` + counters owned by `team` + `opponents` | Mendikot, Court Piece, 29 | 3 | Mendikot, Court Piece |
| trump `firstOffSuit` / `rotate` / `choose` + setup `chooseTrump` | Mendikot, Court Piece, Kachuful, 29 | 4 | Mendikot, Court Piece, Kachuful |
| rule-level `each` | Andar Bahar, Rummy, Hearts, Kachuful | 3 (shared with `cmp`/`values`) | Hearts, Kachuful |
| `challenge` trigger + `matchesClaim` + `claimer` / `challenger` | Bluff | 1 | — (it is the core of the play-and-claim pattern and a PRD scenario) |
| `rankVs` `next` / `prev` | Klondike | 2 | Klondike (Solitaire is a P0 template) |
| `endTrick` | Gadha | 1 | Gadha |
| setup deal `count: "all" \| { byRound: number[] }` | Bluff, Snap, Gadha, Kachuful | 1 | Kachuful |

### Changes outside the `rules` array (for the orchestrator: `packages/schema` owns these)

| Change | Why |
| --- | --- |
| top-level `turn`, `cardOrder`, `rules` | the PRD example already uses `turn` and `rules`; `cardOrder` sits beside them |
| `teams?: "opposite"` | 3 partnership games |
| counter `owner: "each" \| "table" \| "team"` | team scores, a shared pot |
| zone `copies?: number` → ids `x1…xN`, ref `x*` | Klondike's 7 + 4 piles (FreeCell later) |
| setup `deal.count: number \| "all" \| { byRound: number[] }` | variable player counts; Kachuful |
| setup step `{ chooseTrump: SeatRef }`; setup pauses until the trump is picked | Court Piece, 29 |
| `turns.order: "clockwise" \| "anticlockwise"` | most Indian trick games go anticlockwise |
| `deck.removeRanks: Rank[]` (name to be confirmed in W0.2) | 29 (and the PRD's "drop 2–6") |
| the deck starts in the first zone of `zones` | games with no visible draw pile still list a Draw pile, which ends empty after the deal |
| zone preset **Won pile** (owner each, visibility none, stack) | 6 trick games; today it means tweaking a Centre stack preset |

### Unused or reshaped (candidates to drop)

| PRD item | Status |
| --- | --- |
| Trigger "a turn ends" (`turnEnd`) | **Drop.** No game used it. |
| Condition "player has no legal play" | **Keep only as the trigger** `noLegalPlay`, so the PRD JSON stays valid; no game needed it as a condition |
| Condition "hand rank" | **Reshape** into the selector `bestHand`; the only use is "who has the best hand" |
| "Hand has N cards", "round number is N" | **Merge** into `cmp`; they stay as editor sentences |
| "Higher or lower than" (plain `higher`/`lower`) | Unused; kept because it is the same comparator as `next`/`prev` |
| Named card by `colour` | Unused; kept because it is one field of `CardFilter` |
| `draw.from`, `chooseSuit.who` params | Not added: no game needed them |
