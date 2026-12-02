# 14. Kachuful / Judgement (Oh Hell)

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 3–7 | trick | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | — |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | — |

Counters (each): `bid`, `tricks`, `points`. Players set `bid` before the first lead.

```json
{
  "players": { "min": 3, "max": 7 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": { "byRound": [7, 6, 5, 4, 3, 2, 1] } } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "counters": [
    { "id": "bid", "owner": "each", "initial": 0 },
    { "id": "tricks", "owner": "each", "initial": 0 },
    { "id": "points", "owner": "each", "initial": 0 }
  ],
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "won", "firstLead": "afterDealer" },
  "cardOrder": { "ace": "high", "trump": { "rotate": ["S", "D", "C", "H"] } },
  "rules": [
    { "mode": "block", "legal": { "followsSuit": true } },
    { "when": "trickComplete", "then": { "points": { "who": "self", "counter": "tricks", "add": 1 } } },
    { "when": "roundEnd", "each": true, "if": { "cmp": [ { "counter": "tricks" }, "eq", { "counter": "bid" } ] },
      "then": { "points": { "who": "self", "add": { "counter": "bid", "plus": 10 } } } },
    { "when": "roundEnd", "each": true, "then": [
        { "points": { "who": "self", "counter": "tricks", "add": { "counter": "tricks", "times": -1 } } },
        { "points": { "who": "self", "counter": "bid", "add": { "counter": "bid", "times": -1 } } }
    ] },
    { "when": "roundEnd", "if": { "cmp": ["round", "eq", 7] }, "then": { "endGame": { "most": "points" } } },
    { "note": "Hook: the dealer bids last and may not make total bids equal the cards dealt this round." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace high | — | — |
| C2 | Trump rotates ♠ ♦ ♣ ♥ by round | — | trump `rotate` |
| R1 | Follow the led suit | block | — |
| R2 | Trick won → +1 trick | warn | — |
| R3 | Exactly made your bid → 10 + bid | warn | `each`, `cmp` counter vs counter |
| R4 | Reset tricks and bid each round | warn | `each`, Amount `times` |
| R5 | After round 7, most points wins | warn | `endGame`, `most` |
| N1 | Note: hook rule | note | — |

Setup `count: { "byRound": [...] }` re-runs the deal with that round's count (round 1 = 7 cards).

**Blocks 7 · Notes 1 (PRD-only: 5: deal by round, trump rotation, bid scoring, game end, hook) · PASS**
