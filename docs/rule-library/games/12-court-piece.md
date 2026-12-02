# 12. Court Piece / Rang

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 4 (2 v 2) | trick | standard52 | opposite seats |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | — |

Counters (team): `tricks`, `courts`.

```json
{
  "players": { "min": 4, "max": 4 },
  "teams": "opposite",
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 5 } },
    { "chooseTrump": "afterDealer" },
    { "deal": { "from": "draw", "to": "hand", "count": 8 } }
  ],
  "turns": { "order": "anticlockwise", "enforce": true },
  "counters": [
    { "id": "tricks", "owner": "team", "initial": 0 },
    { "id": "courts", "owner": "team", "initial": 0 }
  ],
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "won", "firstLead": "afterDealer" },
  "cardOrder": { "ace": "high", "trump": { "choose": "afterDealer" } },
  "rules": [
    { "mode": "block", "legal": { "followsSuit": true } },
    { "when": "trickComplete", "then": { "points": { "who": "self", "counter": "tricks", "add": 1 } } },
    { "when": "trickComplete",
      "if": { "all": [
        { "cmp": [ { "counter": "tricks" }, "eq", 7 ] },
        { "cmp": [ { "counter": "tricks", "of": "opponents" }, "eq", 0 ] }
      ] },
      "then": { "points": { "who": "self", "counter": "courts", "add": 1 } } },
    { "when": "trickComplete", "if": { "cmp": [ { "counter": "tricks" }, "eq", 7 ] }, "then": { "win": "self" } }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace high | — | — |
| C2 | Trump chosen by the player after the dealer, after 5 cards | — | trump `choose` + setup `chooseTrump` |
| R1 | Follow the led suit | block | — |
| R2 | Trick won → team +1 trick | warn | `teams` |
| R3 | 7 tricks to 0 → a Court (+1) | warn | `cmp` on counters, `opponents` |
| R4 | First team to 7 tricks wins the round | warn | `cmp` |

Rules with the same trigger run in array order, so R3 is checked before R4 ends the round.

**Blocks 6 · Notes 0 (PRD-only: 3: teams, trump choice, court) · PASS**
