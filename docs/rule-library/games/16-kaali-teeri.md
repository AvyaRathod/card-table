# 16. Kaali Teeri (Kali Tiggi / Kali Teeri / Kali Ni Tidi)

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 4–8 (2 decks: 6–8) | trick + `auction` | standard52 ×1 or ×2, 2s dropped so it deals evenly | secret: bid winner + holders of the called cards |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | — |

Counters: `points` (each: card points taken this round, reset every round), `score` (each: the running total).

The template is `kaaliTeeriDef({ decks, rounds })` (packages/templates); the create screen sets both. Below is the 1-deck def
with the default 5 rounds.

```json
{
  "players": { "min": 4, "max": 8 },
  "deck": { "base": "standard52", "dealEvenly": true },
  "rounds": 5,
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": "all" } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "counters": [
    { "id": "points", "owner": "each", "initial": 0 },
    { "id": "score", "owner": "each", "initial": 0 }
  ],
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "won", "auction": { "opening": 125, "step": 5 } },
  "cardOrder": {
    "ace": "high",
    "values": { "default": 0, "cards": [
      { "rank": "3", "suit": "S", "value": 30 },
      { "rank": ["A", "K", "Q", "J", "10"], "value": 10 },
      { "rank": "5", "value": 5 }
    ] }
  },
  "rules": [
    { "id": "follow suit", "mode": "block", "legal": { "followsSuit": true } },
    { "when": "trickComplete", "then": { "points": { "who": "self", "counter": "points", "add": { "sum": "trick" } } } }
  ]
}
```

How the `auction` param runs (packages/rules `machine.ts`, "auction"):

1. **Bid.** From the seat after the dealer, clockwise. A bid is at least `opening` (125), then the high bid + `step` (5), in steps of 5, up to the deck's card points (250). Pass is final. The last bidder left wins (a bid of the maximum wins at once). Nobody bids: the opening drops by `step` and the auction starts again.
2. **Trump.** The winner gets the `chooseTrump` prompt (the existing RulesIntent).
3. **Partner cards.** Then the `callPartners` prompt: exactly `partners` cards (default 4 players → 1, 5–7 → 2, 8 → 3) that the winner holds no copy of and that are in the deck. The winner leads the first hand.
   **Clock:** `PICK_SECONDS` (60) for steps 2 and 3 together, on the room's single alarm whatever the turn timer says (`deadline()` in machine.ts). On timeout `skipTurn` picks trump = the suit the winner holds most of (ties ♠ ♥ ♦ ♣) and calls the cards worth most that they hold no copy of (then highest rank, trump first).
4. **Reveal.** A seat joins `auction.partners` (public) the moment it plays a called card. Until then the holder is only in its own hand, which redaction already hides. With two decks only the first copy played counts (`auction.spent` lists called cards already out); whoever plays the other copy is not a partner.
5. **Score** (round end, built into the pattern): bid team = winner + revealed partners. They need MORE than the bid in card points from their won piles. Made: winner +2×bid, each partner +bid. Missed: winner −bid, each opponent +bid. `rs.winners` = the side that won. In a `rounds` game the points go through `recordRound` (the score sheet `history`, shared with Judgement).
6. **Rounds** (`GameDef.rounds`, generic): the round ends in phase `summary`. The scores show; the next round deals after `NEXT_ROUND_SECONDS` (15) or when the GM sends `nextRound`. The dealer moves one seat on; every counter but `score` resets. After round `rounds` there is no clock: the GM sends `continueGame{extraRounds}` (adds rounds) or `endGame` (highest total wins). Only the GM may send these three.

Duplicates (two decks): in a trick, of two identical cards the one played later wins (`trickWinner` uses `>=`; one deck never ties).

Deck: `dealEvenly` drops 2♣ 2♦ 2♥ 2♠ (in that order) until the deck divides by the player count: 5 → 50 cards (2♣ 2♦ out), 6 → 48, 7 → 49, 8 → 48. 2s score nothing, so 250 points are always in play.

Two decks (`copies: 2`, opening 250, players 6–8; every copy has its own id, "AH#0" / "AH#1"), from kalinitidi.com's tables (its JS bundle, variant config and guide text):

| Table | Cards | Each | Points | Opening / step | Partner cards | Out |
| --- | --- | --- | --- | --- | --- | --- |
| 6 players | 102 | 17 | 500 | 250 / 5 | 2 | one 2♦ and one 2♣ |
| 8 players | 104 | 13 | 500 | 250 / 5 | 3 | none |

The site: "Two identical winning cards: the second one played wins." "Only the first copy played counts as the partner card; whoever plays the second is not a partner. You cannot call a card you hold even one copy of." 7 players with two decks is not a site table; the app allows it (98 cards, 14 each, 2 partners, 500 points).

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Values 3♠ 30, A K Q J 10 = 10, 5 = 5 | — | `cardOrder.values` |
| C2 | Trump picked by the bid winner | — | **`turn.auction`**, `chooseTrump` prompt |
| C3 | Partner cards called by the bid winner | — | **`callPartners` RulesIntent** |
| R1 | Follow the led suit | block | — |
| R2 | Hand won → its card points to the winner | warn | `sum` |
| P1 | Auction, reveal and bid-team scoring | — | built into `turn.auction` |

**Blocks 5 · Notes 0 · PASS.** The auction, secret teams and their scoring are pattern behaviour, not blocks: secret teams that change mid-round don't fit `teams: "opposite"` or any PlayerRef.

Layout: bidding and the pickers are laid out for an upright phone; when the tricks start the table tries `screen.orientation.lock('landscape')` and, if it can't, asks the player to turn the phone (with "Play upright anyway"). The next bidding unlocks it and only suggests upright.
