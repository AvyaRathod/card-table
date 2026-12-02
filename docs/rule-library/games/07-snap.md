# 07. Snap

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 2–8 | free | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | none | stack | visibility `none`, take `top`: your face-down pile |
| centre | Centre stack | table | top | stack | take `any` |

```json
{
  "players": { "min": 2, "max": 8 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": "all" } }
  ],
  "turns": { "order": "clockwise", "enforce": false },
  "turn": "free",
  "rules": [
    { "when": "played", "zone": "hand",
      "if": { "cmp": [ { "count": { "zone": "hand", "of": "self" } }, "eq", 52 ] },
      "then": { "win": "self" } },
    { "note": "When the top two Centre cards match rank, the first to take the Centre pile wins it. A false Snap gives 1 card to each other player." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| R1 | When you collect all 52 cards, you win | warn | — (PRD "hand has N cards") |
| N1 | Note: the snap race and false-snap penalty | note | — |

Flipping in turn uses the advisory turn marker. The race itself works with no rule: the server orders the moves, so the first take wins.

**Blocks 1 · Notes 1 (PRD-only: 1) · PASS**
