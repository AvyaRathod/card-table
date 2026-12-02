# 15. Gadha / Bhabhi (Get Away)

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 3–8 | trick | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| out | Discard | table | none | stack | clean tricks are thrown away here |

```json
{
  "players": { "min": 3, "max": 8 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": "all" } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "out", "firstLead": { "holds": "AS" } },
  "cardOrder": { "ace": "high" },
  "rules": [
    { "mode": "block", "legal": { "followsSuit": true } },
    { "when": "played", "if": { "not": { "followsSuit": true } }, "then": [
        { "move": { "from": "trick", "to": { "zone": "hand", "of": "trickWinner" }, "count": "all" } },
        { "endTrick": true }
    ] },
    { "note": "A player whose hand is empty at the end of a trick is safe. The last player holding cards is the Gadha." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace high (no trump is the default) | — | — |
| R1 | Follow the led suit | block | — |
| R2 | If someone can't follow, the highest led-suit card's owner picks up the trick and leads | warn | `endTrick` |
| N1 | Note: finishing order and the loser | note | — |

`trickWinner` mid-trick = holder of the best card in the trick so far. A complete clean trick goes to `out` (table `wonZone`).

**Blocks 3 · Notes 1 (PRD-only: 2) · PASS**
