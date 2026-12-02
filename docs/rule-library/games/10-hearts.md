# 10. Hearts

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 4 | trick | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | see preset addition |

Counters: `points` (each, 0).

```json
{
  "players": { "min": 4, "max": 4 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 13 } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "counters": [ { "id": "points", "owner": "each", "initial": 0 } ],
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "won", "firstLead": { "holds": "2C" } },
  "cardOrder": {
    "ace": "high",
    "values": { "default": 0, "cards": [ { "suit": "H", "value": 1 }, { "rank": "Q", "suit": "S", "value": 13 } ] }
  },
  "rules": [
    { "mode": "block", "legal": { "followsSuit": true } },
    { "legal": { "any": [
        { "cmp": [ { "count": "trick" }, "gt", 0 ] },
        { "not": { "suit": "H" } },
        { "cmp": [ { "count": { "zone": "won", "of": "all" }, "where": { "suit": "H" } }, "gt", 0 ] }
    ] } },
    { "when": "roundEnd", "each": true, "if": { "cmp": [ { "sum": "won" }, "ne", 26 ] },
      "then": { "points": { "who": "self", "add": { "sum": "won" } } } },
    { "when": "roundEnd", "each": true, "if": { "cmp": [ { "sum": "won" }, "eq", 26 ] },
      "then": { "points": { "who": "others", "add": 26 } } },
    { "when": "roundEnd", "if": { "cmp": [ { "counter": "points", "of": { "most": "points" } }, "gte", 100 ] },
      "then": { "endGame": { "least": "points" } } },
    { "note": "Before play, pass 3 cards: left, right, across, then no pass; repeat." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace high | — | — |
| C2 | Values: each heart 1, Q♠ 13 | — | `cardOrder.values` |
| R1 | Follow the led suit | block | — (trick fail-open) |
| R2 | Can't lead a heart until one has been won in a trick | warn | `cmp`, `where` filter |
| R3 | At round end each scores their won cards (unless 26) | warn | `each`, `sum` |
| R4 | Shoot the moon: 26 → everyone else +26 | warn | `each`, `sum` |
| R5 | At 100+, game ends; fewest points wins | warn | `endGame`, `least`, `cmp` |
| N1 | Note: passing 3 cards | note | — |

Legal rules in the trick pattern fail open: if no card in hand satisfies a rule (void in suit, or only hearts left), any card passes that rule.

**Blocks 7 · Notes 1 (PRD-only: 5: hearts broken, scoring, moon, game end, passing) · PASS**
