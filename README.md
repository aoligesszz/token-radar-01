[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aoligesszz/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# token-radar-01

A token launch radar: which pre-token protocol is worth farming next, and what
to do about it. The program reads a sealed snapshot of the protocol universe
(`758` protocols at or above `$5M` TVL as of `2026-11-14`), accounts for every
protocol (`416` live-token, `144` set aside as bridges/staking/wrapped/versioned/CEX,
`198` ranked with `40/40` of the official watchlist covered), and ranks them by
implied launch valuation alongside peer-record token odds, costed `net-$/hr`
farm verdicts, and six costed steps per row. Every parameter and metric is
computed directly from the sealed snapshot with zero network calls.

## The model (`radar-6.0`)

### 1. Joint Ridge size-curve (`TVL^β`) vs Huber IRLS — strict two-test gating

```
implied = base_100m × (TVL / $100M)^β × Ridge_cat(l2 = 16)
```

Every modeling choice is benchmarked out-of-sample across **both** Leave-One-Out
(`LOO-92` comparables) and chronological expanding-window Walk-Forward (`WF-35`
dated comparables, `35/35` split), and kept only if it improves both tests:

- **OLS Joint Ridge (`β = 0.3795`, `base_100m = $13.06M`, `l2 = 16`) vs Huber IRLS (`δ = 1.345`, `β = 0.4156`)**:
  - `Flat 0.25× TVL`: LOO RMSE `2.177` (med `×4.20`, `35.9%` ≤3×) · WF RMSE `2.534` (med `×4.03`, `34.3%` ≤3×)
  - `OLS TVL^β` (kept ✓✓): LOO RMSE `1.967` (med `×3.27`, `45.7%` ≤3×) · WF RMSE `2.112` (med `×2.10`, `57.1%` ≤3×)
  - `Huber (δ=1.345) TVL^β` (tested, not kept): LOO RMSE `1.960` (med `×3.40`) · WF RMSE `2.120` (med `×2.26`) — loses on WF
  - `+ Joint Ridge category (radar-6.0)` (kept ✓✓): LOO RMSE **`1.946`** (med `×3.39`, `46.7%` ≤3×) · WF RMSE **`2.089`** (med **`×2.09`**, `57.1%` ≤3×)
  - `+ Joint Huber Ridge (δ=1.345)` (tested, not kept): LOO RMSE `1.947` (med `×3.68`) · WF RMSE `2.106` (med `×2.06`) — beaten by OLS Joint Ridge on both LOO & WF RMSE
  - `+ Point ev-discount (v9 λ=1.96)` (routed to bands): LOO RMSE `1.981` · WF RMSE `2.136` — point-estimate penalty degrades both RMSEs, so low-evidence uncertainty stays in interval width instead of biasing point values
  - `+ 7d growth · age · chains` (routed to Token Odds): LOO RMSE `1.976` · WF RMSE `2.198`
- **Range Honesty & 200-refit bootstrap rank ranges**: strictly nested LOO
  interval coverage is **`50.0%`** inside `P25–P75` and **`78.3%`** inside
  `P10–P90` (`54.3%` / `71.4%` under zero-lookahead expanding-window WF).
  200-refit bootstrap over the 92 comparables reports per-row `P10–P90` and
  `P25–P75` rank ranges (`β` SD `±0.105` vs Huber `±0.095`, top-20 median rank
  span `6`). 20-permutation target placebo degrades LOO miss to `×3.62` (RMSE
  `2.071` > `1.946`, `passed = true`).

### 2. Peer-record token-launch odds (`442` comparable peers, ROC AUC & Brier)

L2-regularized logistic regression (`l2 = 1.0`, category prior `m = 6`) across
all `442` comparable peers (dated + legacy undated peers), validated on 10-fold
CV and chronological `WF-120`:
- Base rate (`55.2%` overall): CV10 AUC `0.500` / Brier `0.2473` · WF AUC `0.500` / Brier `0.3297`
- Four kept features (`ln(1 + ageY)`, shrunk category token share, `ln(TVL)`, `7d growth`) each improve both CV10 & WF: final CV10 AUC **`0.786`** / Brier **`0.1868`** (`71.5%` acc), WF-120 AUC **`0.696`** / Brier **`0.2025`** (`70.0%` acc)
- `+ ln(chains)` (tested, not kept): degrades both CV10 (`0.785 / 0.1875`) and WF (`0.694 / 0.2028`)

### 3. Costed Farm Economics (`FARM` / `THIN` / `SKIP`) & 6-Step Plans

Evaluated identically across board, detail waterfall, and step descriptions
under `$10,000` benchmark deposit (pro-rata share `deposit / (TVL + deposit)`),
`7.0%` drop assumption, `12w` horizon, `4.0%` T-bill opportunity cost (`$92.31`),
chain-exact gas (`$7.00` on L2s to `$88.00` on Ethereum), and `$25/hr` hurdle:
**`23 FARM` / `150 THIN` / `25 SKIP`** (top: `Katana DEX` `+$119.88/h`,
`+$299.76` net over `2.50h`).

## Run it

Node 22+, standard library only, zero network:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Dual runs are byte-identical (`board.json`, `data.js`, `dossier.json`). Dossier
source text is `64,896 / 65,536 B` (zero truncation); `dossier.json` is
`1,279,058 B` (`< 1.5 MiB`).

## Grade it locally

```sh
makefun check --kit <kit-dir> --repo . --transcripts <bundle.tar.gz>
```
