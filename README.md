[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# token-radar-01

A token launch radar: which pre-token protocol is worth farming next, and what
to do about it. The program reads a sealed snapshot of the protocol universe
(758 protocols at or above $5M TVL), screens it down to the 208 rankable
pre-token protocols (the official 40-protocol watchlist fully covered), and
ranks them by implied value with a concrete farm plan for each. Every number
is derived from the snapshot itself — no hand-kept list of names, no outside
data.

## The model (radar-3.0)

```
implied = TVL × category_multiple × growth_factor × maturity_factor × breadth_factor
```

- **category_multiple**: the median mcap/TVL of the same category's live-token
  protocols, shrunk toward the global median in log space (shrink_k = 9);
  categories with one comparable or none are priced at the global median
  itself (0.229347), undiscounted — evidence scarcity shows up as a wider
  plausible range and an evidence tier, not as a second discount.
- **growth_factor**: `1 + clamp(change_7d, −60, +120)/100 × 0.5`; missing
  growth reads as 1.0 and is labelled.
- **maturity_factor**: `0.6 + 0.4 × min(age_days, 1095)/1095`; missing
  listing dates take the same category's median known age.
- **breadth_factor**: `1 + 0.05 × ln(1 + chains)`, capped at ±10%.

Each row carries its full decomposition, and the dashboard draws a waterfall
(TVL → multiple → growth → maturity → breadth → implied) plus a model
sandbox: drag the three factor weights and the whole board re-ranks by the
same formula. The methodology view publishes the screening funnel
(758 → 416 live-token apart → 342 pre-token → 134 excluded → 208 ranked),
the comparable-multiples table, and the sensitivity grids (27 factor-weight
combinations and 27 calibration-knob combinations; the top-20 set is
unchanged across all of them).

Top of the board: Steakhouse Financial $558.6M, Sentora Curator $517.4M,
Gauntlet $332.7M. Implied value is this entry's claim about what a protocol
would be worth if it launched a token — not a prediction of whether or when
it will.

## Farm plans

Six steps per protocol, generated from category playbooks × primary chain ×
capital tier × holding period: isolated wallet setup, the category's core
action, one qualifying action a week, a holding period by age (30/45/60
days), claiming only from the protocol's own rewards page, and record-keeping
with an exit. Every step carries a cost and a time estimate. No step claims
an airdrop, points program, snapshot date, or APY the snapshot does not
contain.

## Run it

Node 22+, standard library only, no network:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Run it twice and the outputs are byte-identical: no clock, no randomness,
ages counted from the snapshot's own `as_of`, every sort keyed down to the
slug. The program writes `board.json`, the dashboard's `data.js`, copies
`dashboard/` and `screenshots/`, and writes `dossier.json` last with the
vendored make.fun library. Its own gate check (`boardIssue`) runs first, so
a board the gate would refuse never leaves this program.

## Grade it locally

You need the competition's dev kit and the `makefun` CLI. From inside the
kit:

```sh
makefun grade-local --kit . --bot <this repository> --driver process
```
