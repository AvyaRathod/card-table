# 02. Andar Bahar

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 2–10 + GM dealer | free | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | take `gm` |
| joker | Face-up area | table | all | stack | the "game card" |
| andar | Face-up area | table | all | spread | put `gm` |
| bahar | Face-up area | table | all | spread | put `gm` |

Counters: `chips` (each, 1000), `betA`, `betB` (each, 0). Players bet by moving chips into `betA`/`betB` (manual counter adjust).

```json
{
  "players": { "min": 2, "max": 10 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "move": { "from": "draw", "to": "joker", "count": 1, "faceUp": true } }
  ],
  "turns": { "order": "clockwise", "enforce": false },
  "counters": [
    { "id": "chips", "owner": "each", "initial": 1000 },
    { "id": "betA", "owner": "each", "initial": 0 },
    { "id": "betB", "owner": "each", "initial": 0 }
  ],
  "turn": "free",
  "rules": [
    { "legal": { "cmp": [ { "count": "andar" }, "eq", { "count": "bahar" } ] }, "zone": "andar" },
    { "legal": { "cmp": [ { "count": "bahar" }, "lt", { "count": "andar" } ] }, "zone": "bahar" },
    { "when": "played", "zone": "andar", "each": true, "if": { "matchesTop": ["rank"], "zone": "joker" },
      "then": [
        { "points": { "who": "self", "counter": "chips", "add": { "counter": "betA", "times": 2 } } },
        { "points": { "who": "self", "counter": "betA", "add": { "counter": "betA", "times": -1 } } },
        { "points": { "who": "self", "counter": "betB", "add": { "counter": "betB", "times": -1 } } }
      ] },
    { "when": "played", "zone": "bahar", "each": true, "if": { "matchesTop": ["rank"], "zone": "joker" },
      "then": [
        { "points": { "who": "self", "counter": "chips", "add": { "counter": "betB", "times": 2 } } },
        { "points": { "who": "self", "counter": "betA", "add": { "counter": "betA", "times": -1 } } },
        { "points": { "who": "self", "counter": "betB", "add": { "counter": "betB", "times": -1 } } }
      ] },
    { "when": "played", "zone": ["andar", "bahar"], "if": { "matchesTop": ["rank"], "zone": "joker" }, "then": { "endRound": true } }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| R1 | Deal to Andar only if Andar and Bahar have the same count (Andar first) | block | `cmp` on any zone count |
| R2 | Deal to Bahar only if it has fewer than Andar | block | `cmp` |
| R3 | When a card lands on Andar matching the game card's rank, each player gets 2x their Andar bet; bets clear | warn | `each`, Amount `counter` |
| R4 | Same for Bahar | warn | `each`, Amount `counter` |
| R5 | When either side matches, end the round | warn | — |

Bets clear by adding `-1x` the counter, so no `set` effect is needed.

**Blocks 5 · Notes 0 (PRD-only: 2: alternation, payout) · PASS**
