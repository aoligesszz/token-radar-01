// Token radar (radar-5.0): sublinear size power-law (TVL^beta) + two-stage
// empirical-Bayes category residual shrinkage + centered evidence discounting
// + evidence-widened intervals + 200-refit bootstrap rank ranges + peer-record
// token launch odds + live farm net economics, fitted & dual-tested from snapshot.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIRST_VERSIONED, isComparable, parseSnapshot, screen, VERSIONED, WRAPPER_WORD, type SnapshotProtocol } from './lib/screening.ts';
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
  shrink_k: numArg('shrink-k', MODEL.shrink_k, 0, true),
  evidence_k: numArg('evidence-k', MODEL.evidence_k, 0, false),
  evidence_lambda: numArg('evidence-lambda', MODEL.evidence_lambda, 0, true),
  evidence_ref_n: numArg('evidence-ref-n', MODEL.evidence_ref_n, 0, true),
};

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const screening = screen(snapshot);
const calibration = calibrate(snapshot, activeModel);
const oddsModel = fitTokenOdds(snapshot, activeModel);
const backtest = runBacktest(snapshot, activeModel);
const bootstrap = runBootstrap(snapshot, screening, activeModel);
const board = buildBoard(snapshot, screening, calibration, oddsModel, activeModel, bootstrap);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

const watchlist = new Set(snapshot.watchlist);
const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

function topSlugs(model: ModelConstants): string[] {
  const cal = calibrate(snapshot, model);
  return screening.rankable
    .map((p) => ({ slug: p.slug, v: impliedValue(p, snapshot, cal, oddsModel, model).implied }))
    .sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : 1))
    .slice(0, 20)
    .map((r) => r.slug);
}

function sensitivity(): { combos: number; min_overlap: number; max_move: number; worst: string | null } {
  const base = topSlugs(activeModel);
  const scales = [0.7, 1, 1.3];
  const label = (s: number): string => (s === 1 ? 'base' : s < 1 ? '−30%' : '+30%');
  let combos = 0, minOverlap = base.length, maxMove = 0;
  let worst: string | null = null;
  for (const sk of scales) {
    for (const ek of scales) {
      for (const lam of scales) {
        combos++;
        const t = topSlugs({
          ...activeModel,
          shrink_k: Math.round(activeModel.shrink_k * sk),
          evidence_k: Math.max(1, Math.round(activeModel.evidence_k * ek)),
          evidence_lambda: activeModel.evidence_lambda * lam,
        });
        const overlap = t.filter((s) => base.includes(s)).length;
        if (overlap < minOverlap) {
          minOverlap = overlap;
          worst = `shrink_k ${label(sk)}, ev_k ${label(ek)}, λ ${label(lam)}`;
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
  const admittedFirst = screening.rankable.filter((p) => FIRST_VERSIONED.test(p.name));
  const admittedOrphan = screening.rankable.filter((p) => VERSIONED.test(p.name));
  const admittedWrapper = screening.rankable.filter((p) => WRAPPER_WORD.test(p.name));
  const versioned = screening.excluded.filter((e) => e.reasons.includes('versioned-name'));
  const rankableSlugs = new Set(screening.rankable.map((p) => p.slug));
  const fam = (slug: string): string => slug.split('-')[0]!.toLowerCase();
  let withBase = 0, superseded = 0;
  for (const e of versioned) {
    const siblings = snapshot.protocols.filter((q) => q.slug !== e.slug && fam(q.slug) === fam(e.slug));
    if (siblings.some((q) => !VERSIONED.test(q.name))) withBase += 1;
    else if (siblings.some((q) => rankableSlugs.has(q.slug))) superseded += 1;
  }
  return {
    examined: screening.funnel.pre_token,
    admitted_first_version: admittedFirst.length,
    admitted_orphan_versioned: admittedOrphan.length,
    admitted_wrapper_word: admittedWrapper.length,
    versioned_fired: versioned.length + admittedOrphan.length,
    versioned_still_excluded: versioned.length,
    versioned_with_base: withBase,
    versioned_superseded: superseded,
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
  .slice(0, 5)
  .map((e) => ({ name: e.name, tvl_usd: e.tvl_usd, category: e.category, reasons: e.reasons }));

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const evidenceSchedule = [0, 1, 2, 3, 5, 9, 14].map((n) => {
  const gap = Math.max(
    0,
    activeModel.evidence_k / (n + activeModel.evidence_k) -
      (activeModel.evidence_ref_n > 0 ? activeModel.evidence_k / (activeModel.evidence_ref_n + activeModel.evidence_k) : 0),
  );
  return {
    n,
    ev_factor: round4(activeModel.evidence_lambda <= 0 ? 1 : Math.exp(-activeModel.evidence_lambda * calibration.category_log_sd * gap)),
    width_scale: round4(evidenceWidthScale(n, calibration.evidence_width_gamma, activeModel)),
  };
});

const boardJsonText = `${JSON.stringify({ rows: board })}\n`;
const boardSeal = createHash('sha256').update(boardJsonText).digest('hex').slice(0, 8);
const measuredCats = calibration.categories.filter((c) => c.comps >= 5);
const zeroFactor = calibration.categories.find((c) => c.comps === 0)?.factor ?? 1;
const measuredInversions = measuredCats.filter((c) => c.factor < zeroFactor).length;

const rowsData = board.map((r) => {
  const p = bySlug.get(r.slug)!;
  const fm = farmMeta(p, r.model.age_days);
  const econ = farmEconomics(r.implied_value_usd, r.tvl_usd, r.model.token_odds, fm, ECON_DEFAULTS);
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
    measured_inversions: measuredInversions,
    measured_categories: measuredCats.length,
    derivative_ranked: 0,
  },
  funnel: screening.funnel,
  calibration,
  bootstrap: {
    runs: bootstrap.runs,
    beta_sd: bootstrap.beta_sd,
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
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} images; need at least 3\n`);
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

const rc = backtest.range_coverage;
process.stdout.write(
  `token radar (${MODEL_VERSION}): ${snapshot.protocols.length} protocols, ${board.length} ranked (${screening.funnel.watchlist_covered}/${screening.funnel.watchlist_size} wl), ` +
    `beta=${calibration.beta} LOO=x${backtest.value_ladder[4]!.loo_med_miss} WF=x${backtest.value_ladder[4]!.wf_med_miss} ` +
    `RH=${rc.loo_in_p25_p75}/${rc.loo_in_p10_p90}%(WF:${rc.wf_in_p25_p75}/${rc.wf_in_p10_p90}%) ` +
    `Brier=${backtest.odds_ladder[4]!.cv10_brier}/${backtest.odds_ladder[4]!.wf_brier} boot=${bootstrap.runs} ` +
    `ctrl=x${backtest.neg_control.shuffled_tvl_loo_miss}(${backtest.neg_control.passed ? 'ok' : 'fail'}) ` +
    `farm=${farmCounts.FARM}F/${farmCounts.THIN}T/${farmCounts.SKIP}S seal=${boardSeal}\n`,
);
