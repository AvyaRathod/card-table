# 05. Bluff / Cheat

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 3–8 | play-and-claim | standard52 (×2 for 6+) | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck; empty after the deal |
| hand | Hand | each | owner | fan | — |
| centre | Centre stack | table | none | stack | — |
| out | Discard | table | none | stack | visibility `none`: passed stacks |

```json
{
  "players": { "min": 3, "max": 8 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": "all" } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "turn": { "pattern": "play-and-claim", "playTo": "centre", "claim": "rank", "maxCards": 4, "sameClaim": true, "clearTo": "out" },
  "rules": [
    { "when": "challenge", "if": { "matchesClaim": true },
      "then": { "move": { "from": "centre", "to": { "zone": "hand", "of": "challenger" }, "count": "all" } } },
    { "when": "challenge", "if": { "not": { "matchesClaim": true } },
      "then": { "move": { "from": "centre", "to": { "zone": "hand", "of": "claimer" }, "count": "all" } } },
    { "when": "turnStart", "if": { "cmp": [ { "count": { "zone": "hand", "of": "prev" } }, "eq", 0 ] },
      "then": { "win": "prev" } },
    { "when": "challenge", "if": { "cmp": [ { "count": { "zone": "hand", "of": "claimer" } }, "eq", 0 ] },
      "then": { "win": "claimer" } }
  ]
}
```

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| R1 | When challenged, if the cards match the claim, the challenger takes the centre | warn | `challenge` trigger, `matchesClaim`, `challenger` |
| R2 | When challenged, if not, the claimer takes the centre | warn | same |
| R3 | When a turn starts, if the previous player's hand is empty (the challenge window passed), they finish | warn | `prev` ref |
| R4 | When challenged, if the claimer's hand is still empty (a true last claim, wrongly called), they finish | warn | `claimer` ref |

Play goes on until one player is left: `win` in a play-and-claim game finishes that player (`winners` is the finishing order) and takes them out of turns and bluff calls; the game ends when one player still holds cards (the loser). A finished player never leads: the next active one does. Pattern does the rest: claim same rank until all pass, then centre → `out`, last player to play leads a new rank. After a challenge the round is fresh (any rank): a caught liar → the challenger leads; a wrong call → the claimer leads. `"count": "all"` in setup deals round-robin until the draw pile is empty.

**Blocks 4 · Notes 0 (PRD-only: 1: challenge outcome) · PASS**
