# 06. Klondike Solitaire

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 1 | free | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| stock | Draw pile | table | none | stack | — |
| waste | Discard | table | top | stack | — |
| tableau ×7 | Face-up area | table | all | spread | `copies: 7`; cards keep their own face-down state |
| foundation ×4 | Face-up area | table | top | stack | `copies: 4` |

Zone `copies` creates ids `tableau1`…`tableau7`; `tableau*` means any of them (in a selector) or all of them summed (in an Amount).

```json
{
  "players": { "min": 1, "max": 1 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "stock" },
    { "move": { "from": "stock", "to": "tableau1", "count": 1, "faceUp": true } },
    { "move": { "from": "stock", "to": "tableau2", "count": 1 } },
    { "move": { "from": "stock", "to": "tableau2", "count": 1, "faceUp": true } },
    { "move": { "from": "stock", "to": "tableau3", "count": 2 } },
    { "move": { "from": "stock", "to": "tableau3", "count": 1, "faceUp": true } },
    { "move": { "from": "stock", "to": "tableau4", "count": 3 } },
    { "move": { "from": "stock", "to": "tableau4", "count": 1, "faceUp": true } },
    { "move": { "from": "stock", "to": "tableau5", "count": 4 } },
    { "move": { "from": "stock", "to": "tableau5", "count": 1, "faceUp": true } },
    { "move": { "from": "stock", "to": "tableau6", "count": 5 } },
    { "move": { "from": "stock", "to": "tableau6", "count": 1, "faceUp": true } },
    { "move": { "from": "stock", "to": "tableau7", "count": 6 } },
    { "move": { "from": "stock", "to": "tableau7", "count": 1, "faceUp": true } }
  ],
  "turns": { "order": "clockwise", "enforce": false },
  "turn": "free",
  "cardOrder": { "ace": "low" },
  "rules": [
    { "zone": "foundation*", "legal": { "any": [
        { "all": [ { "cmp": [ { "count": "target" }, "eq", 0 ] }, { "rank": "A" } ] },
        { "all": [ { "matchesTop": ["suit"] }, { "rankVs": { "cmp": "next" } } ] }
    ] } },
    { "zone": "tableau*", "legal": { "any": [
        { "all": [ { "cmp": [ { "count": "target" }, "eq", 0 ] }, { "rank": "K" } ] },
        { "all": [ { "not": { "matchesTop": ["colour"] } }, { "rankVs": { "cmp": "prev" } } ] }
    ] } },
    { "when": "played", "zone": "foundation*", "if": { "cmp": [ { "count": "foundation*" }, "eq", 52 ] },
      "then": { "win": "self" } },
    { "note": "Waste takes cards only from Stock. When Stock is empty, turn Waste over to make a new Stock." }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace low | — | — |
| R1 | Foundation: an Ace on empty, else same suit one higher | warn | `rankVs next`, `cmp` on `target` |
| R2 | Tableau: a King on empty, else opposite colour one lower | warn | `rankVs prev`, `cmp` |
| R3 | When all 52 cards are on foundations, you win | warn | `cmp` on zone group |
| N1 | Note: waste only from stock; recycle | note | — |

Multi-card tableau moves test the card that lands on the target. Built-in template (R2), so the setup list is not typed on a phone.

**Blocks 4 · Notes 1 (PRD-only: 3: build by one, empty-pile, win) · PASS**
