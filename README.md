[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# token-radar-01

A token launch radar: which pre-token protocol is worth farming next, and what
to do about it. The program reads a sealed snapshot of the protocol universe
(758 protocols at or above $5M TVL as of `2026-11-14`), screens it down to the
208 rankable pre-token protocols (40/40 of the official watchlist covered), and
ranks them by implied launch valuation alongside empirical token-launch odds,
net-$/hr farm economics, and a concrete six-step farm plan for each. Every
parameter and number is fitted directly from the snapshot itself — no
hand-kept list of names, no outside data.

## The model (`radar-5.0`)

### 1. Sublinear valuation kernel (`TVL^β`) + evidence discounting & honest intervals

```
implied = base_100m × (TVL / $100M)^β × exp(stage1_cat) × evidence_factor(n)
```

- **Size curve (`β = 0.3940`, `base_100m = $12.88M`)**: fitted in log-log
  space over the 92 screened live-token comparables (`mcap ~ TVL^β`). Because
  mega-TVL allocators and risk curators scale sublinearly with deposits, the
  power law cuts out-of-sample median error from `×4.20` (flat `0.25× TVL`)
  and `×4.84` (linear `radar-3.1`) down to **`×2.87`** in leave-one-out CV
  (`52.2%` within `3×`) and **`×2.53`** in chronological walk-forward (`70`
  dated comps, `35/35` split, `54.3%` within `3×`). Shuffled-TVL negative
  control degrades LOO miss to `×3.81` (`passed = true`).
- **Principled evidence discounting & band widening (`shrink_k = 9`, `evidence_k = 3`, `λ = 1.96`, `ref_n = 14`, `γ = 0.7075`)**:
  stage 1 shrinks winsorized category residual means (gated on unique
  comparable slugs) toward `0` (`±ln 4` cap); stage 2 applies centered
  evidence discounting toward the prior (`n = 14 → 1.000×`, `n = 9 → 0.948×`,
  `n = 3 → 0.791×`, `n = 1 → 0.660×`, `n = 0 → 0.550×`, **0/5** measured
  inversions). Uncertainty intervals widen smoothly for low-evidence tiers
  via `width_scale(n) = sqrt(1 + γ · 3/(n+3))` (`1.06×` at `n = 14` to
  `1.31×` at `n = 0`).
- **Range Honesty & 200-refit bootstrap rank ranges**: strictly nested LOO
  interval coverage is **`50.0%`** inside `P25–P75` and **`78.3%`** inside
  `P10–P90` (`54.3%` / `68.6%` under zero-lookahead expanding-window
  walk-forward). Deterministic 200-refit bootstrap over the 92 comparables
  reports per-row `P10–P90` and `P25–P75` rank ranges (`β` SD `±0.1064`,
  top-20 median rank span `11.5`).
- **Peer token-launch odds (`392` dated screened peers, `50.8%` base rate)**:
  L2-regularized logistic regression (`l2 = 1.0`, category prior `m = 6`)
  using age, shrunk category token share, `ln(TVL)`, and 7d TVL growth —
  improving 10-fold CV Brier from `0.2499` to **`0.1954`** (`68.4%` accuracy)
  and walk-forward Brier from `0.2996` to **`0.2055`** (`70.0%` accuracy).
  7d growth and age are kept in Token Odds (driving Farm EV) rather than
  bolted onto the valuation multiple, which cuts walk-forward error (`×2.53`
  vs `×2.67`).

Top of the board: Sentora Curator `$31.39M` (#1, boot `1–5`), Steakhouse
Financial `$31.37M` (#2, boot `2–6`), Gauntlet `$25.19M` (#3, boot `3–11`),
BitFi Basis `$23.62M` (#4, boot `1–13`), Veda `$23.14M` (#5, boot `3–11`).

### 2. Farm economics (`FARM` / `THIN` / `SKIP`) & 6-step plans

Every ranked protocol is evaluated under interactive `Deposit` (`$10,000` default),
`Drop %` (`7.0%` pool share / airdrop assumption), and `Horizon` (`12 weeks`)
against a `4.0%` T-bill opportunity-cost baseline, gas costs, and a `$25/hr`
time hurdle to classify **`FARM`** (`14`), **`THIN`** (`163`), or **`SKIP`**
(`31`) with real-time **`NET $/HOUR`**, a `Drop × Deposit` sensitivity matrix
in the detail view, and a USD TVL stop-loss (`-16.98%` LOO drawdown floor). Six
chain- and category-aware steps carry concrete position sizes, weekly rhythm,
hold windows, and gas/time estimates.

## Interactive dashboard

- **Above-the-fold empirical validation**: 6 self-check chips (including
  in-browser value & band recompute `208/208` and negative control), 6 KPI
  cards (`OOS Miss`, `Range Honesty`, `Evidence Discount`, `Odds Brier`,
  `Worth Farming`, `Ledger & Bootstrap`), LOO/WF ablation table, inline SVG
  log-log calibration scatter plot (`92` comparables), and explicit
  `Never ranked (134 set aside)` accounting directly on landing (`1-board.png`).
- **Research workflow tools**: live `Deposit / Drop / Horizon` sliders updating
  `FARM/THIN/SKIP` verdicts and `NET $/HOUR`, multi-row **Compare** drawer,
  persistent row **Pins** pinned to top, **Command Palette** (`Ctrl/Cmd+K` or `/`
  to search, jump, and filter), and filtered **CSV (38 cols) + JSON export**.

## Run it

Node 22+, standard library only, no network:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Dual runs are byte-identical: no wall clock, no randomness, ages computed from
the snapshot `as_of`, every sort keyed down to the slug. The entrypoint writes
`board.json`, `data.js`, copies `dashboard/` and `screenshots/`, runs the self
gate (`boardIssue`), and writes `dossier.json` last via `vendor/makefun-board.ts`
(`63,627 / 65,536 B` dossier text, zero truncation).

## Grade it locally

Using the competition dev kit and `makefun` CLI:

```sh
makefun check --kit <kit-dir> --repo . --transcripts <bundle.tar.gz>
```
