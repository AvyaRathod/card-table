# 17. Judgement (Kachuful / Kachufool / Oh Hell)

Source: taash.in/judgement (how-to-play, strategy, FAQ), fetched 2026-12-03. The built-in template is `judgementDef()` in packages/templates; its defaults are the taash.in rules below.

| Players | Pattern | Deck | Teams |
| --- | --- | --- | --- |
| 3–7 | trick + `bids` | standard52 | no |

| Zone | Preset | Owner | Visibility | Layout | Tweak |
| --- | --- | --- | --- | --- | --- |
| draw | Draw pile | table | none | stack | holds the deck between deals |
| hand | Hand | each | owner | fan | — |
| trick | Trick area | table | all | spread | — |
| won | Won pile | each | none | stack | — |

Counters: `score` (each: the running total, added to at every round end by the `bids` pattern).

```json
{
  "players": { "min": 3, "max": 7 },
  "deck": { "base": "standard52" },
  "setup": [
    { "shuffle": "draw" },
    { "deal": { "from": "draw", "to": "hand", "count": { "byRound": [7, 6, 5, 4, 3, 2, 1, 1] } } }
  ],
  "turns": { "order": "clockwise", "enforce": true },
  "counters": [{ "id": "score", "owner": "each", "initial": 0 }],
  "turn": { "pattern": "trick", "trickZone": "trick", "wonZone": "won", "bids": { "scoring": "taash", "blindLast": true } },
  "cardOrder": { "ace": "high", "trump": { "rotate": ["S", "D", "C", "H"] } },
  "rules": [{ "id": "follow suit", "mode": "block", "legal": { "followsSuit": true } }]
}
```

How the `bids` param runs (packages/rules `machine.ts`, "exact bids"):

1. **Deal.** Round r deals `byRound[r - 1]` cards each. The game has `byRound.length` rounds. The dealer moves one seat clockwise every round.
2. **Trump** is fixed per round by `cardOrder.trump.rotate`: ♠ ♦ ♣ ♥, repeating. Nobody chooses it.
3. **Bid.** From the seat after the dealer, clockwise, dealer last. Each player bids 0 to the round's card count (the existing `bid` RulesIntent, 0 allowed). **Hook rule:** the dealer may not bid the one number that makes all bids add up to the card count. A timed-out bidder bids 0 (1 if 0 is the dealer's banned number).
4. **Blind round** (`blindLast`): in the last round nobody may look at their card until the dealer has bid. The table UI keeps it face down. UI-side only: the owner's device still receives the card.
5. **Play.** The seat after the dealer leads; the trick winner leads the next. Follow suit (block). Highest trump wins, else the highest card of the led suit. Tricks won are counted per seat in `rules.bids.won`.
6. **Score** (round end): `taash`: made 0 or 1 = 10, made 2+ = 10 × bid; missed (over or under) bid 0 = −5, bid 1 = −10, bid 2+ = −10 × bid (house rule from the owner). `tenPlusBid`: made = 10 + bid, missed = 0. Added to the `score` counter and appended to `rules.history` (the score sheet).
7. **End.** After round `rules.rounds` (= `byRound.length`) the highest total wins; ties share the win (`rules.winners`).

Steps 6–7 are generic (`recordRound` in machine.ts, `rules.rounds` / `rules.history`): any pattern that sets `rs.rounds` and calls `recordRound` at round end gets the next deal, running totals, the round summary, the Scores sheet and the final standings (apps/web `Rounds.tsx`).

Template options (`judgementDef`): `rounds` = `taash` (max → 1, then a blind 1-card round; 8 rounds from 7), `down` (max → 1), `downUp` (max → 1 → max); `maxCards` 1–13 (above 7, fewer seats: 52 ÷ max); `scoring` = `taash` or `tenPlusBid`.

| # | Block | Mode | Needs addition |
| --- | --- | --- | --- |
| C1 | Ace high | — | — |
| C2 | Trump rotates ♠ ♦ ♣ ♥ by round | — | trump `rotate` |
| R1 | Follow the led suit | block | — |
| P1 | Exact bids, hook rule, scoring, next deal, game end | — | **`turn.bids`** |

**Blocks 3 · Notes 0 · PASS.** 14-kachuful.md is the earlier block-only sketch (bids typed into counters by hand); this one is what the app runs.

Not from the site (assumed or skipped): no-trump rounds (the site never has one), the `down`/`downUp` sequences, `tenPlusBid` scoring and max cards other than 7 are common house variants offered as options.
