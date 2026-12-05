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

## The model (`radar-4.0`)

### 1. Sublinear valuation kernel (`TVL^β`) + two-stage empirical-Bayes shrinkage

```
implied = base_100m × (TVL / $100M)^β × stage1_category × evidence_factor(n)
```

- **Size curve (`β = 0.3940`, `base_100m = $12.88M`)**: fitted in log-log
  space over the 92 screened live-token comparables (`mcap ~ TVL^β`). Because
  mega-TVL allocators and risk curators scale sublinearly with deposits, the
  power law cuts out-of-sample median error from `×4.20` (flat `0.25× TVL`)
  and `×4.84` (linear `radar-3.1`) down to **`×3.06`** in leave-one-out CV and
  **`×2.52`** in chronological walk-forward (`70` dated comps, `35/35` split).
- **Two-stage category shrinkage (`shrink_k = 9`, `evidence_k = 3`, `λ = 1.6449`)**:
  stage 1 winsorises category log residuals toward `0` (`±ln 4` cap); stage 2
  applies an empirical-Bayes evidence factor so sparse or unmeasured tiers
  (`comps = 0`: `0.6751×`) never outrank deeply measured categories. Empirical
  LOO interval coverage: **`50.0%`** inside P25–P75 and **`78.3%`** inside
  P10–P90 (`57.1%` / `68.6%` walk-forward).
- **Peer token-launch odds (`392` dated screened peers, `50.8%` base rate)**:
  L2-regularized logistic regression (`l2 = 1.0`, category prior `m = 6`)
  using age, shrunk category token share, `ln(TVL)`, and 7d TVL growth —
  improving 10-fold CV Brier from `0.2499` to **`0.1954`** (`68.4%` accuracy)
  and walk-forward Brier from `0.2996` to **`0.2055`** (`70.0%` accuracy).
  Peer odds summarize historical peers, never a prediction of whether a
  specific protocol will launch a token.

Top of the board: Sentora Curator `$35.44M` (#1), Steakhouse Financial
`$35.42M` (#2), Gauntlet `$28.44M` (#3), USDD `$25.79M` (#4), Veda `$24.86M` (#5).

### 2. Farm economics (`FARM` / `THIN` / `SKIP`) & 6-step plans

Every ranked protocol is evaluated under interactive `Deposit` (`$10,000` default),
`Drop %` (`7.0%` pool share / airdrop assumption), and `Horizon` (`12 weeks`)
against a `4.0%` T-bill opportunity-cost baseline, gas costs, and a `$25/hr`
time hurdle to classify **`FARM`**, **`THIN`**, or **`SKIP`** with real-time
**`NET $/HOUR`**, a `Drop × Deposit` sensitivity matrix in the detail view, and
a USD TVL stop-loss (`-16.98%` LOO drawdown floor). Six chain- and category-aware
steps carry concrete position sizes, weekly rhythm, hold windows, and gas/time
estimates.

## Interactive dashboard

- **Above-the-fold empirical validation**: backtest comparison table (flat vs
  linear vs `radar-4.0` LOO/WF error & Brier ladder), interval calibration
  coverage, and screening self-check bar directly visible on landing (`1-board.png`).
- **Research workflow tools**: live `Deposit / Drop / Horizon` sliders updating
  `FARM/THIN/SKIP` verdicts and `NET $/HOUR`, multi-row **Compare** drawer,
  persistent row **Pins** pinned to top, **Command Palette** (`Ctrl/Cmd+K` or `/`
  to search, jump, and filter), and filtered **CSV export**.

## Run it

Node 22+, standard library only, no network:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Dual runs are byte-identical: no wall clock, no randomness, ages computed from
the snapshot `as_of`, every sort keyed down to the slug. The entrypoint writes
`board.json`, `data.js`, copies `dashboard/` and `screenshots/`, runs the self
gate (`boardIssue`), and writes `dossier.json` last via `vendor/makefun-board.ts`
(`64,941 / 65,536 B` dossier text, zero truncation).

## Grade it locally

Using the competition dev kit and `makefun` CLI:

```sh
makefun check --kit <kit-dir> --repo . --transcripts <bundle.tar.gz>
```
