# 09. Uno-style with a standard deck (Mau-Mau / "Last Card")

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 2–8 | play-or-draw | standard52 (×2 for 5+) | no |

Card mapping (house standard): 8 wild, 2 = next draws 2 and is skipped, J = skip, Q = reverse.

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | — |
| discard | Discard | table | top | stack | — |
| hand | Hand | each | owner | fan | — |

```json
{
  "players": { "min": 2, "max": 8 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": 7 } },
    { "move": { "from": "draw", "to": "discard", "count": 1, "faceUp": true } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "turn": "play-or-draw",
  "rules": [
    { "legal": { "any": [ { "matchesTop": ["suit", "rank"] }, { "rank": "8" } ] } },
    { "when": "played", "if": { "rank": "8" }, "then": { "chooseSuit": true } },
    { "when": "played", "if": { "rank": "2" }, "then": [ { "draw": 2, "who": "next" }, { "skip": 1 } ] },
    { "when": "played", "if": { "rank": "J" }, "then": { "skip": 1 } },
    { "when": "played", "if": { "rank": "Q" }, "then": { "reverse": true } },
    { "when": "noLegalPlay", "then": { "draw": 1 } },
    { "when": "zoneEmpty", "zone": "hand", "then": { "win": "owner" } },
    { "note": "Say \"Last card\" when you play down to 1 card. If someone catches you first, draw 2." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| R1 | Legal: match suit or rank, or an 8 | warn | — |
| R2 | 8 → pick suit | warn | — |
| R3 | 2 → next player draws 2 and is skipped | warn | — |
| R4 | J → skip next | warn | — |
| R5 | Q → reverse | warn | — |
| R6 | No legal play → draw 1 | warn | — |
| R7 | Empty hand → owner wins | warn | — |
| N1 | Note: "Last card" call | note | — |

With 2 players, reverse acts as skip (engine semantics). The call is spoken, so it stays a Note.

**Blocks 7 · Notes 1 (PRD-only: 1) · PASS**
