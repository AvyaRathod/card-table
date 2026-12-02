# 04. Gin Rummy

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 2 | draw-discard | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | — |
| discard | Discard | table | top | stack | — |
| hand | Hand | each | owner | fan | — |
| knock | Centre stack | table | none | stack | discard here to knock |
| melds | Face-up area | each | all | spread | put `any` (for laying off) |

```json
{
  "players": { "min": 2, "max": 2 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 10 } },
    { "move": { "from": "draw", "to": "discard", "count": 1, "faceUp": true } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "counters": [ { "id": "points", "owner": "each", "initial": 0 } ],
  "turn": { "pattern": "draw-discard", "drawFrom": ["draw", "discard"], "discardTo": ["discard", "knock"] },
  "cardOrder": {
    "ace": "low",
    "values": { "default": "face" }
  },
  "rules": [
    { "mode": "block", "zone": "knock",
      "legal": { "forms": { "of": "hand", "groups": "setOrRun", "size": 3, "maxDeadwood": 10 } } },
    { "when": "roundEnd",
      "if": { "cmp": [ { "counter": "points", "of": { "most": "points" } }, "gte", 100 ] },
      "then": { "endGame": { "most": "points" } } },
    { "note": "After a knock: lay melds face up, the other player lays off, then the knocker scores the deadwood difference. Gin (0 deadwood) +25; if the other player has equal or less deadwood they score difference +25 (undercut)." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace low | — | — |
| C2 | Card values: face, J/Q/K 10 (`face` default) | — | `cardOrder.values` |
| R1 | You may knock only with 10 or less deadwood | block | `forms` extended |
| R2 | At round end, if anyone has 100+, the game ends; most points wins | warn | `cmp`, `endGame`, `most` |
| N1 | Note: layoff, scoring, gin and undercut bonuses | note | — |

Scoring stays a Note because it happens after layoff, a manual step with no trigger. GM ends the round after scoring.

**Blocks 4 · Notes 1 (PRD-only: 3: knock limit, game to 100, scoring) · PASS**
