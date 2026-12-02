# 16. Kaali Teeri (Kali Tiggi / Kali Teeri / Kali Ni Tidi)

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 4–8 | trick + `auction` | standard52, 2s dropped so it deals evenly | secret: bid winner + holders of the called cards |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | — |

Counters: `points` (each: card points taken this round), `score` (each: the result, set by the auction at round end).

```json
{
  "players": { "min": 4, "max": 8 },
  "deck": { "base": "standard52", "dealEvenly": true },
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
3. **Partner cards.** Then the `callPartners` prompt: exactly `partners` cards (default 4 players → 1, 5–7 → 2, 8 → 3) that the winner does not hold and that are in the deck. The winner leads the first hand.
4. **Reveal.** A seat joins `auction.partners` (public) the moment it plays a called card. Until then the holder is only in its own hand, which redaction already hides.
5. **Score** (round end, built into the pattern): bid team = winner + revealed partners. They need MORE than the bid in card points from their won piles. Made: winner +2×bid, each partner +bid. Missed: winner −bid, each opponent +bid. `rs.winners` = the side that won.

Deck: `dealEvenly` drops 2♣ 2♦ 2♥ 2♠ (in that order) until the deck divides by the player count: 5 → 50 cards (2♣ 2♦ out), 6 → 48, 7 → 49, 8 → 48. 2s score nothing, so 250 points are always in play.

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Values 3♠ 30, A K Q J 10 = 10, 5 = 5 | — | `cardOrder.values` |
| C2 | Trump picked by the bid winner | — | **`turn.auction`**, `chooseTrump` prompt |
| C3 | Partner cards called by the bid winner | — | **`callPartners` RulesIntent** |
| R1 | Follow the led suit | block | — |
| R2 | Hand won → its card points to the winner | warn | `sum` |
| P1 | Auction, reveal and bid-team scoring | — | built into `turn.auction` |

**Blocks 5 · Notes 0 · PASS.** The auction, secret teams and their scoring are pattern behaviour, not blocks: secret teams that change mid-round don't fit `teams: "opposite"` or any PlayerRef.

Not supported yet (from kalinitidi.com/variations): the two-deck tables (6 players / 102 cards, 8 players / 104 cards, 500 points, opening 250), where the second of two identical cards wins and only the first called copy played reveals a partner. Multi-round scoring (the app plays one round per game; the `score` counter shows that round).
