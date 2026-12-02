# 08. Crazy Eights

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 2–7 | play-or-draw | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | — |
| discard | Discard | table | top | stack | — |
| hand | Hand | each | owner | fan | — |

```json
{
  "players": { "min": 2, "max": 7 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 5 } },
    { "move": { "from": "draw", "to": "discard", "count": 1, "faceUp": true } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "turn": "play-or-draw",
  "rules": [
    { "legal": { "any": [ { "matchesTop": ["suit", "rank"] }, { "rank": "8" } ] } },
    { "when": "played", "if": { "rank": "8" }, "then": { "chooseSuit": true } },
    { "when": "noLegalPlay", "then": { "draw": 1 } },
    { "when": "zoneEmpty", "zone": "hand", "then": { "win": "owner" } }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| R1 | Legal if it matches the top discard by suit or rank, or is an 8 | warn | — |
| R2 | When an 8 is played, the player picks the suit | warn | — |
| R3 | When a player has no legal play, they draw 1 | warn | — |
| R4 | When a hand becomes empty, its owner wins | warn | — |

The PRD example, unchanged. It stays valid under the final vocabulary.

**Blocks 4 · Notes 0 (PRD-only: 0) · PASS**
