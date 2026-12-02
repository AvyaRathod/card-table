# 11. Mendikot (cut-hukum)

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 4 (2 v 2) | trick | standard52 | opposite seats |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | — |

Counters (team): `tens`, `tricks`, `score`.

```json
{
  "players": { "min": 4, "max": 4 },
  "teams": "opposite",
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 13 } }
  ],
  "turns": { "order": "anticlockwise", "enforce": true },
  "counters": [
    { "id": "tens", "owner": "team", "initial": 0 },
    { "id": "tricks", "owner": "team", "initial": 0 },
    { "id": "score", "owner": "team", "initial": 0 }
  ],
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "won", "firstLead": "afterDealer" },
  "cardOrder": {
    "ace": "high",
    "trump": "firstOffSuit",
    "values": { "default": 0, "cards": [ { "rank": "10", "value": 1 } ] }
  },
  "rules": [
    { "mode": "block", "legal": { "followsSuit": true } },
    { "when": "trickComplete", "then": [
        { "points": { "who": "self", "counter": "tens", "add": { "sum": "trick" } } },
        { "points": { "who": "self", "counter": "tricks", "add": 1 } }
    ] },
    { "when": "roundEnd", "if": { "cmp": [ { "counter": "tens", "of": { "most": "tens" } }, "eq", 4 ] },
      "then": { "points": { "who": { "most": "tens" }, "counter": "score", "add": 1 } } },
    { "when": "roundEnd", "then": [
        { "points": { "who": { "most": ["tens", "tricks"] }, "counter": "score", "add": 1 } },
        { "win": { "most": ["tens", "tricks"] } }
    ] }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace high | — | — |
| C2 | Trump = suit of the first card played by someone who can't follow | — | trump `firstOffSuit` |
| C3 | Values: 10s count 1 | — | `cardOrder.values` |
| R1 | Follow the led suit | block | — |
| R2 | When a trick completes, the winning team adds its 10s and 1 trick | warn | `teams`, `sum` |
| R3 | Mendikot: all four 10s → +1 bonus | warn | `cmp`, `most` |
| R4 | At round end, the team with most 10s (tie: most tricks) scores 1 and wins | warn | `most` with tie-break |

In `trickComplete`, `self` is the trick winner. Counters with owner `team` credit the player's team.

**Blocks 7 · Notes 0 (PRD-only: 4: teams, counting tens, trump rule, bonus) · PASS**
