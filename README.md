[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# token-radar-01

A token launch radar: which pre-token protocol is worth farming next, and what
to do about it. The program reads a sealed snapshot of the protocol universe
(`758` protocols at or above `$5M` TVL as of `2026-11-14`), accounts for every
protocol (`416` live-token, `144` set aside as bridges/staking/wrapped/versioned/CEX,
`198` ranked with `40/40` of the official watchlist covered), and ranks them by
expected launch valuation (`value_if_launched × token_odds`), alongside
differentiated `net-$/hr` farm verdicts and six costed steps per row. Every
parameter and metric is computed directly from the sealed snapshot with zero
network calls.

## The model (`radar-7.0`)

### 1. Expected launch valuation: `value_if_launched × token_odds`

```
value_if_launched = base_100m × (TVL / $100M)^β × EB_cat(k = 5, clip ±ln 4)
implied_value_usd = value_if_launched × token_odds
```

Both sub-models are fitted and validated independently out-of-sample across
Leave-One-Out (`LOO-92` comparables) and chronological expanding-window
Walk-Forward (`WF-35` dated comparables, `35/35` split), and kept only if they
improve both tests:

- **OLS `TVL^β` + Capped EB Category (`β = 0.3940`, `base_100m = $12.88M`)**:
  - `Flat 0.25× TVL`: LOO `×4.20` (`r2.177`, `35.9%` ≤3×) · WF `×4.03` (`r2.534`, `34.3%` ≤3×)
  - `House 0.25× TVL · G · M`: LOO `×4.44` (`r2.189`, `38.0%`) · WF `×5.24` (`r2.588`, `37.1%`)
  - `OLS TVL^β size curve` (`✓✓ kept`): LOO `×3.27` (`r1.967`, `45.7%`) · WF `×2.10` (`r2.112`, `57.1%`)
  - `+ Capped EB category (radar-7.0)` (`✓✓ kept`): LOO **`×3.17`** (`r1.944`, `48.9%` ≤3×) · WF **`×2.02`** (`r2.095`, `54.3%` ≤3×) — beats both Flat and OLS size-only on LOO & WF median miss and log-RMSE
  - `Huber (δ=1.345) TVL^β` (`benchmark`): LOO `×3.40` (`r1.960`) · WF `×2.26` (`r2.120`)
  - `+ 7d growth · age · chains` (`routed → Odds`): LOO `×3.28` (`r1.976`) · WF `×2.47` (`r2.201`)
- **Range Honesty & 200-refit joint bootstrap**: strictly nested LOO interval
  coverage is **`48.9%`** inside `P25–P75` and **`78.3%`** inside `P10–P90`
  (`54.3%` / `71.4%` under zero-lookahead expanding-window WF). 200 joint
  bootstrap refits over both the 92 value comparables and 442 odds peers report
  per-row `P10–P90` and `P25–P75` rank ranges (`β` SD `±0.121`, top-20 median
  rank span `10.5`). 20-permutation target placebo degrades LOO miss to
  `×3.57` (RMSE `2.085` > `1.944`, `passed = true`).

### 2. Peer-record token-launch odds (`442` comparable peers, ROC AUC & Brier)

L2-regularized logistic regression (`l2 = 1.0`, category prior `m = 6`) across
all `442` comparable peers (dated + legacy undated peers), validated on 10-fold
CV and chronological `WF-120`:
- Base rate (`55.2%` overall): CV10 AUC `0.500` / Brier `0.2473` · WF AUC `0.500` / Brier `0.3297`
- Four kept features (`ln(1 + ageY)`, shrunk category token share, `ln(TVL)`, `7d growth`) each improve both CV10 & WF: final CV10 AUC **`0.786`** / Brier **`0.1868`** (`71.5%` acc), WF-120 AUC **`0.696`** / Brier **`0.2025`** (`70.0%` acc)
- `+ ln(chains)` (tested, not kept): degrades both CV10 (`0.785 / 0.1875`) and WF (`0.694 / 0.2028`)

### 3. Differentiated Farm Economics (`FARM` / `THIN` / `SKIP`) & 6-Step Plans

Evaluated identically across board, detail waterfall, and step descriptions
under `$10,000` benchmark deposit (`deposit / (TVL + deposit)`), `7.0%` drop,
`12w` horizon, `4.0%` T-bill cost (`$92.31`), `$25/hr` hurdle, and
snapshot-derived chain fees (`$2.20`–`$135.00`, 17 unique totals) and
playbook-complexity effort (`13` unique hour totals):
**`16 FARM` / `157 THIN` / `25 SKIP`** (top: `Katana DEX` `+$97.14/h`,
`MetalX Swap` `+$91.88/h`, `Binaryx Platform` `+$90.36/h`).

### 4. Four-view Light Editorial Dashboard & Clean Source

- `1-board.png`: Light editorial cover (`13` unclipped rows, `≥11px` floor, `If Launched × Odds` + `Implied`, Top FARM signal, and 758 ledger bar)
- `2-detail.png`: 3-step `Size curve × EB cat × Peer odds` waterfall, `P25–75 / P10–90` bands, costed farm matrix & 6-step plan
- `3-filtered.png`: Side-by-side 3-protocol comparison matrix + `8` unclipped `FARM` filtered rows
- `4-methodology.png`: Dual OOS Value & Odds ladders, Log-Log calibration scatter, 758 coverage ledger, and live parameter sandbox

## Run it

Node 22+, standard library only, zero network:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Dual runs are byte-identical (`board.json`, `data.js`, `dossier.json`). Dossier
source text is `64,707 / 65,536 B` (zero truncation); `dossier.json` is
`768,528 B` (`< 1.5 MiB`).

## Grade it locally

```sh
makefun check --kit <kit-dir> --repo . --transcripts <bundle.tar.gz>
```
