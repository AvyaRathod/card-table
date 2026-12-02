# 13. 29 (Twenty-nine)

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 4 (2 v 2) | trick | standard52 minus 2–6 (32 cards) | opposite seats |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | — |

Counters: `bid` (each, 0), `cardPts` (team), `game` (team).

```json
{
  "players": { "min": 4, "max": 4 },
  "teams": "opposite",
  "deck": { "base": "standard52", "removeRanks": ["2", "3", "4", "5", "6"] },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 4 } },
    { "chooseTrump": { "most": "bid" } },
    { "deal": { "from": "draw", "to": "hand", "count": 4 } }
  ],
  "turns": { "order": "anticlockwise", "enforce": true },
  "counters": [
    { "id": "bid", "owner": "each", "initial": 0 },
    { "id": "cardPts", "owner": "team", "initial": 0 },
    { "id": "game", "owner": "team", "initial": 0 }
  ],
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "won", "firstLead": "afterDealer" },
  "cardOrder": {
    "ranks": ["J", "9", "A", "10", "K", "Q", "8", "7"],
    "trump": { "choose": { "most": "bid" } },
    "values": { "default": 0, "cards": [
      { "rank": "J", "value": 3 }, { "rank": "9", "value": 2 }, { "rank": "A", "value": 1 }, { "rank": "10", "value": 1 }
    ] }
  },
  "rules": [
    { "mode": "block", "legal": { "followsSuit": true } },
    { "when": "trickComplete", "then": { "points": { "who": "self", "counter": "cardPts", "add": { "sum": "trick" } } } },
    { "when": "roundEnd",
      "if": { "cmp": [ { "counter": "cardPts", "of": { "most": "bid" } }, "gte", { "counter": "bid", "of": { "most": "bid" } } ] },
      "then": { "points": { "who": { "most": "bid" }, "counter": "game", "add": 1 } } },
    { "when": "roundEnd",
      "if": { "cmp": [ { "counter": "cardPts", "of": { "most": "bid" } }, "lt", { "counter": "bid", "of": { "most": "bid" } } ] },
      "then": { "points": { "who": { "most": "bid" }, "counter": "game", "add": -1 } } },
    { "when": "roundEnd",
      "if": { "any": [
        { "cmp": [ { "counter": "game", "of": { "most": "game" } }, "gte", 6 ] },
        { "cmp": [ { "counter": "game", "of": { "least": "game" } }, "lte", -6 ] }
      ] },
      "then": { "endGame": { "most": "game" } } },
    { "note": "Bidding after 4 cards: start at 16, each bids higher or passes, max 28. Set your bid counter; the highest bidder picks trump." },
    { "note": "Trump stays hidden face-down until a player who can't follow asks to see it; no trumping before the reveal." },
    { "note": "Pair (K+Q of trump) held by one side moves the bid target 4 down for the bidders or 4 up against them." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Rank order J 9 A 10 K Q 8 7 | — | — (PRD custom order) |
| C2 | Trump picked by the highest bidder | — | trump `choose`, `most` |
| C3 | Values J 3, 9 2, A 1, 10 1 | — | `cardOrder.values` |
| R1 | Follow the led suit | block | — |
| R2 | Trick won → team adds card points | warn | `teams`, `sum` |
| R3 | Bidders made their bid → +1 game point | warn | `cmp`, `most` |
| R4 | Bidders failed → −1 game point | warn | same |
| R5 | +6 or −6 ends the game | warn | `endGame` |
| N1–N3 | Notes: bidding, hidden trump, pair | note | — |

**Blocks 8 · Notes 3 (PRD-only: 7) · FAIL** — fixing it needs an auction phase and hidden-trump state. Defer to the Phase 4 pattern work; don't grow the block library for one game.
