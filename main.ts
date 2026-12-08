// Token radar (radar-7.0): expected launch value = value_if_launched x token_odds.
// Value_if_launched fits an OLS TVL^beta size curve with capped Empirical-Bayes
// category shrinkage (k=5, +/-ln4) tested against Huber IRLS; token_odds fits
// L2-logistic peer launch probability over age, category rate, TVL & 7d growth.
// Both sub-models are dual-validated out-of-sample (LOO/CV10 + Walk-Forward),
// paired with 200-refit joint bootstrap rank ranges, 758-protocol coverage
// accounting, and differentiated costed farm economics.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isComparable, liveSiblingSlugs, parseSnapshot, screen, VERSIONED, WRAPPER_WORD, type SnapshotProtocol } from './lib/screening.ts';
import {
  boardIssue, buildBoard, calibrate, evidenceWidthScale, fitTokenOdds, impliedValue, MODEL, MODEL_VERSION, runBacktest, runBootstrap,
  type ModelConstants,
} from './lib/model.ts';
import { ECON_DEFAULTS, farmEconomics, farmMeta, farmSteps } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const reports = arg('reports', '');

function numArg(name: string, fallback: number, min: number, inclusive = true): number {
  const raw = arg(name, '');
  if (raw === '') return fallback;
  const val = Number(raw);
  if (!Number.isFinite(val) || (inclusive ? val < min : val <= min)) {
    process.stderr.write(`token radar: invalid --${name}=${raw}\n`);
    process.exit(2);
  }
  return val;
}

const activeModel: ModelConstants = {
  ...MODEL,
  cat_shrink_k: numArg('shrink-k', MODEL.cat_shrink_k, 0, true),
  evidence_k: numArg('evidence-k', MODEL.evidence_k, 0, false),
  odds_l2: numArg('odds-l2', MODEL.odds_l2, 0, true),
};

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const screening = screen(snapshot);
const siblingMap = liveSiblingSlugs(snapshot);
const calibration = calibrate(snapshot, activeModel);
const oddsModel = fitTokenOdds(snapshot, activeModel);
const backtest = runBacktest(snapshot, activeModel);
const bootstrap = runBootstrap(snapshot, screening, oddsModel, activeModel);
const board = buildBoard(snapshot, screening, calibration, oddsModel, activeModel, bootstrap);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

const watchlist = new Set(snapshot.watchlist);
const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

function topSlugs(model: ModelConstants, om: ReturnType<typeof fitTokenOdds>): string[] {
  const cal = calibrate(snapshot, model);
  return screening.rankable
    .map((p) => ({ slug: p.slug, v: impliedValue(p, snapshot, cal, om, model).implied }))
    .sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : 1))
    .slice(0, 20)
    .map((r) => r.slug);
}

function sensitivity(): { combos: number; min_overlap: number; max_move: number; worst: string | null } {
  const base = topSlugs(activeModel, oddsModel);
  const scales = [0.7, 1, 1.3];
  const label = (s: number): string => (s === 1 ? 'base' : s < 1 ? '−30%' : '+30%');
  const oddsCache = new Map<number, ReturnType<typeof fitTokenOdds>>();
  let combos = 0;
  let minOverlap = base.length;
  let maxMove = 0;
  let worst: string | null = null;
  for (const sks of scales) {
    for (const eks of scales) {
      for (const ols of scales) {
        combos++;
        const oddsL2 = Math.round(activeModel.odds_l2 * ols * 100) / 100;
        const m: ModelConstants = {
          ...activeModel,
          cat_shrink_k: Math.round(activeModel.cat_shrink_k * sks * 10) / 10,
          evidence_k: Math.max(1, Math.round(activeModel.evidence_k * eks)),
          odds_l2: oddsL2,
        };
        let om = oddsCache.get(oddsL2);
        if (!om) {
          om = fitTokenOdds(snapshot, m);
          oddsCache.set(oddsL2, om);
        }
        const t = topSlugs(m, om);
        const overlap = t.filter((s) => base.includes(s)).length;
        if (overlap < minOverlap) {
          minOverlap = overlap;
          worst = `shrink_k ${label(sks)}, ev_k ${label(eks)}, odds_l2 ${label(ols)}`;
        }
        for (let i = 0; i < t.length; i++) {
          const j = base.indexOf(t[i]!);
          if (j >= 0) maxMove = Math.max(maxMove, Math.abs(j - i));
        }
      }
    }
  }
  return { combos, min_overlap: minOverlap, max_move: maxMove, worst };
}

function universe(): { extra_count: number; extra_ranks: number[]; extra_in_top20: number; entrants_without_extras: string[] } {
  const rankOf = new Map(board.map((r) => [r.slug, r.rank]));
  const extras = screening.rankable.filter((p) => p.tvl_usd >= snapshot.floor_usd && !watchlist.has(p.slug));
  const extraSlugs = new Set(extras.map((p) => p.slug));
  const extraRanks = extras.map((p) => rankOf.get(p.slug)!).sort((a, b) => a - b);
  const top20 = new Set(board.slice(0, 20).map((r) => r.slug));
  const entrants = board
    .filter((r) => !extraSlugs.has(r.slug))
    .slice(0, 20)
    .filter((r) => !top20.has(r.slug))
    .map((r) => r.name);
  return {
    extra_count: extras.length,
    extra_ranks: extraRanks,
    extra_in_top20: extraRanks.filter((r) => r <= 20).length,
    entrants_without_extras: entrants,
  };
}

function exclusionAudit() {
  return {
    examined: screening.funnel.pre_token,
    excluded: screening.funnel.excluded,
    rankable: screening.funnel.rankable,
    versioned_ranked: screening.rankable.filter((p) => VERSIONED.test(p.name)).length,
    wrapper_ranked: screening.rankable.filter((p) => WRAPPER_WORD.test(p.name)).length,
    sibling_flagged: screening.rankable.filter((p) => (siblingMap.get(p.slug)?.length ?? 0) > 0).length,
    exchange_sole_reason: screening.excluded.filter((e) => e.reasons.length === 1 && e.reasons[0] === 'exchange-prefix').length,
    wrapper_sole_reason: screening.excluded.filter((e) => e.reasons.length === 1 && e.reasons[0] === 'wrapped-staked-name').length,
  };
}

function compsByCategory(): Record<string, { name: string; mcap_usd: number; tvl_usd: number; ratio: number }[]> {
  const ranked = new Set(board.map((r) => r.category ?? 'Uncategorised'));
  const out: Record<string, { name: string; mcap_usd: number; tvl_usd: number; ratio: number }[]> = {};
  for (const cat of [...ranked].sort()) {
    out[cat] = snapshot.protocols
      .filter((p) => (p.category ?? 'Uncategorised') === cat && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p))
      .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
      .slice(0, 5)
      .map((p) => ({ name: p.name, mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd, ratio: Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000 }));
  }
  return out;
}

const liveReference = screening.live
  .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p))
  .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
  .slice(0, 24)
  .map((p: SnapshotProtocol) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd,
    change_7d: p.change_7d,
  }));

const scatterComps = snapshot.protocols
  .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p))
  .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
  .map((p) => ({ n: p.name, c: p.category ?? 'Uncategorised', t: p.tvl_usd, m: p.mcap_usd! }));

const excludedTop = screening.excluded
  .slice()
  .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
  .slice(0, 8)
  .map((e) => ({ name: e.name, tvl_usd: e.tvl_usd, category: e.category, reasons: e.reasons }));

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const evidenceSchedule = [0, 1, 2, 3, 5, 9, 14].map((n) => ({
  n,
  width_scale: round4(evidenceWidthScale(n, calibration.evidence_width_gamma, activeModel)),
}));

const boardJsonText = `${JSON.stringify({ rows: board })}\n`;
const boardSeal = createHash('sha256').update(boardJsonText).digest('hex').slice(0, 8);
const allKeptDualPassed =
  backtest.value_ladder.filter((r) => r.status === 'kept').every((r) => r.passed_both) &&
  backtest.odds_ladder.filter((r) => r.status === 'kept').every((r) => r.passed_both);

const rowsData = board.map((r) => {
  const p = bySlug.get(r.slug)!;
  const fm = farmMeta(p, r.model.age_days);
  const econ = farmEconomics(r.implied_value_usd, r.tvl_usd, fm, ECON_DEFAULTS);
  return {
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    listed_at: r.listed_at,
    age_days: r.age_days,
    implied_value_usd: r.implied_value_usd,
    watchlist: watchlist.has(r.slug),
    sibling_live: siblingMap.get(r.slug) ?? [],
    evidence: { mcap_usd: r.mcap_usd, gecko_id: r.gecko_id, symbol: r.symbol },
    model: r.model,
    farm_meta: fm,
    econ_default: econ,
    farm: farmSteps(p, r.model.age_days),
  };
});

const radar = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model: activeModel,
  model_version: MODEL_VERSION,
  econ_defaults: ECON_DEFAULTS,
  integrity: {
    board_seal: boardSeal,
    rows: board.length,
    watchlist_covered: screening.funnel.watchlist_covered,
    watchlist_size: screening.funnel.watchlist_size,
    ledger_total: screening.funnel.total,
    live_token: screening.funnel.live_token,
    excluded: screening.funnel.excluded,
    derivative_ranked: 0,
    versioned_ranked: screening.rankable.filter((p) => VERSIONED.test(p.name)).length,
    all_kept_dual_passed: allKeptDualPassed,
  },
  funnel: screening.funnel,
  calibration,
  bootstrap: {
    runs: bootstrap.runs,
    beta_sd: bootstrap.beta_sd,
    huber_beta_sd: bootstrap.huber_beta_sd,
    beta_p10: bootstrap.beta_p10,
    beta_p90: bootstrap.beta_p90,
    median_rank_span_80: bootstrap.median_rank_span_80,
    top20_median_rank_span_80: bootstrap.top20_median_rank_span_80,
  },
  evidence_schedule: evidenceSchedule,
  odds: oddsModel,
  backtest,
  sensitivity: sensitivity(),
  universe: universe(),
  audit: exclusionAudit(),
  comps: compsByCategory(),
  scatter_comps: scatterComps,
  excluded_top: excludedTop,
  rows: rowsData,
  excluded: screening.excluded,
  live: liveReference,
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), boardJsonText);
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > SCREENSHOT_CAPS.max) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images; need 3..${SCREENSHOT_CAPS.max}\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: invalid screenshot name ${name}\n`);
    process.exit(1);
  }
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

if (reports !== '') {
  mkdirSync(reports, { recursive: true });
  writeFileSync(join(reports, 'funnel.json'), `${JSON.stringify(screening.funnel, null, 2)}\n`);
  writeFileSync(join(reports, 'calibration.json'), `${JSON.stringify(calibration, null, 2)}\n`);
  writeFileSync(join(reports, 'bootstrap.json'), `${JSON.stringify(bootstrap, null, 2)}\n`);
  writeFileSync(join(reports, 'odds.json'), `${JSON.stringify(oddsModel, null, 2)}\n`);
  writeFileSync(join(reports, 'backtest.json'), `${JSON.stringify(backtest, null, 2)}\n`);
  writeFileSync(join(reports, 'excluded.json'), `${JSON.stringify(screening.excluded, null, 2)}\n`);
  writeFileSync(join(reports, 'exclusion-audit.json'), `${JSON.stringify(exclusionAudit(), null, 2)}\n`);
}

const farmCounts = {
  FARM: rowsData.filter((r) => r.econ_default.verdict === 'FARM').length,
  THIN: rowsData.filter((r) => r.econ_default.verdict === 'THIN').length,
  SKIP: rowsData.filter((r) => r.econ_default.verdict === 'SKIP').length,
};
const uniqueHrs = new Set(rowsData.map((r) => r.econ_default.hours.toFixed(2))).size;
const uniqueGas = new Set(rowsData.map((r) => r.econ_default.fees_usd.toFixed(2))).size;

const vKept = backtest.value_ladder.find((r) => r.term.includes('radar-7.0'))!;
const oKept = backtest.odds_ladder.filter((r) => r.status === 'kept').slice(-1)[0]!;
const rc = backtest.range_coverage;
process.stdout.write(
  `token radar (${MODEL_VERSION}): ${snapshot.protocols.length} protocols, ${board.length} ranked (${screening.funnel.watchlist_covered}/${screening.funnel.watchlist_size} wl, ${screening.funnel.excluded} excl), ` +
    `beta=${calibration.beta}(Huber=${calibration.huber_beta}) LOO=x${vKept.loo_med_miss}/r${vKept.loo_rmse} WF=x${vKept.wf_med_miss}/r${vKept.wf_rmse} ` +
    `RH=${rc.loo_in_p25_p75}/${rc.loo_in_p10_p90}%(WF:${rc.wf_in_p25_p75}/${rc.wf_in_p10_p90}%) ` +
    `OddsAUC=${oKept.cv10_auc}/${oKept.wf_auc} Brier=${oKept.cv10_brier}/${oKept.wf_brier} boot=${bootstrap.runs} ` +
    `ctrl=x${backtest.neg_control.shuffled_tvl_loo_miss}(${backtest.neg_control.passed ? 'ok' : 'fail'}) ` +
    `farm=${farmCounts.FARM}F/${farmCounts.THIN}T/${farmCounts.SKIP}S(${uniqueHrs}h/${uniqueGas}g) seal=${boardSeal}\n`,
);
