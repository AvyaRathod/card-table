# 03. 13-card Rummy (Points Rummy)

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 2–6 | draw-discard | standard52 ×2 + 2 jokers | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | — |
| discard | Discard | table | top | stack | — |
| hand | Hand | each | owner | fan | — |
| cutJoker | Face-up area | table | all | stack | shows the wild-joker rank |
| show | Centre stack | table | none | stack | the "finish" slot: discard here to declare |

No meld zones: the declarer keeps 13 cards in hand and the engine finds the best grouping.

```json
{
  "players": { "min": 2, "max": 6 },
  "deck": { "base": "standard52", "copies": 2, "jokers": 2 },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 13 } },
    { "move": { "from": "draw", "to": "cutJoker", "count": 1, "faceUp": true } },
    { "move": { "from": "draw", "to": "discard", "count": 1, "faceUp": true } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "counters": [ { "id": "points", "owner": "each", "initial": 0 } ],
  "turn": { "pattern": "draw-discard", "drawFrom": ["draw", "discard"], "discardTo": ["discard", "show"] },
  "cardOrder": {
    "ace": "both",
    "wild": { "jokers": true, "rankOf": "cutJoker" },
    "values": { "default": "face", "cards": [ { "rank": ["J", "Q", "K", "A"], "value": 10 } ] }
  },
  "rules": [
    { "mode": "block", "zone": "show",
      "legal": { "forms": { "of": "hand", "groups": "setOrRun", "size": 3, "minRuns": 2, "minPureRuns": 1, "maxDeadwood": 0 } } },
    { "when": "played", "zone": "show", "then": { "win": "self" } },
    { "when": "roundEnd", "each": true, "then": { "points": { "who": "self", "add": { "deadwood": "hand", "max": 80 } } } },
    { "note": "Drop: before your first draw you may drop for 20 points; later, 40 points." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace high or low (A-2-3 and Q-K-A) | — | ace `both` |
| C2 | Jokers and the cut-joker rank are wild | — | `cardOrder.wild` |
| C3 | Card values: J/Q/K/A 10, others face, wild 0 | — | `cardOrder.values` |
| R1 | You may finish only if your hand forms sets/runs of 3+, at least 2 runs, at least 1 pure run, nothing left over | block | `forms` extended |
| R2 | When a card goes to Show, that player wins the round | warn | — |
| R3 | At round end each player scores their deadwood, max 80 | warn | `each`, Amount `deadwood` |
| N1 | Note: drop 20 / 40 | note | — |

R1 at Block makes a wrong show impossible, so no wrong-show penalty block is needed.

**Blocks 6 · Notes 1 (PRD-only: 3: declare check, scoring, drop) · PASS**
