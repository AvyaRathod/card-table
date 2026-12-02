# 01. Teen Patti

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 3–6 | bet-round (Phase 4) | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | — |
| hand | Hand | each | none | fan | visibility `none`, look `owner`: you play blind until you look |

Counters: `chips` (each, 1000), `pot` (table, 0).

```json
{
  "players": { "min": 3, "max": 6 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 3 } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "counters": [
    { "id": "chips", "owner": "each", "initial": 1000 },
    { "id": "pot", "owner": "table", "initial": 0 }
  ],
  "turn": { "pattern": "bet-round", "pot": "pot", "chips": "chips", "boot": 10, "showAt": 2 },
  "cardOrder": { "ace": "high" },
  "rules": [
    { "when": "roundEnd", "then": { "win": { "bestHand": { "zone": "hand", "order": "teenPatti" } } } },
    { "note": "Blind players bet 1x the current stake, seen players 2x. Looking at your cards makes you seen." },
    { "note": "Side show: a seen player may ask the previous seen player to compare hands privately; the lower hand packs." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Card order: ace high | — | — |
| R1 | When the round ends (show), the best Teen Patti hand still in wins (and takes the pot) | warn | `bestHand` (replaces PRD "hand rank" condition) |
| N1 | Note: blind vs seen stakes | note | — |
| N2 | Note: side show | note | — |

Pattern does the rest: boot, chaal, raise, pack, show when `showAt` players remain, pot to round winner.
`teenPatti` order = trail > pure sequence > sequence > colour > pair > high card; A-K-Q highest run, A-2-3 second.

**Blocks 2 · Notes 2 (PRD-only: 2) · FAIL** — needs bet-round pattern params (`blindRatio`, `sideShow`) in Phase 4 to pass.
