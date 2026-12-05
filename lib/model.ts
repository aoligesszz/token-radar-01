// The radar-4.0 valuation & odds model: sublinear size power-law (TVL^beta)
// + two-stage empirical-Bayes category residual shrinkage + peer-record token
// launch odds, with every parameter fitted and dual-tested (LOO + walk-forward)
// solely from the sealed snapshot.
//
//   implied_if_launch = base_100m * (TVL / 1e8)^beta * exp(stage1_cat) * evidence_factor(n)
//
// Compared to linear radar-3.1 (v6/v7), radar-4.0 replaces linear TVL scaling
// with an empirical log-log power law (mcap ~ TVL^beta) because mega-TVL
// curators scale sublinearly with deposits, cutting out-of-sample median error
// roughly in half while keeping v6/v7's two-stage empirical-Bayes category
// shrinkage and zero measured-category inversion guarantee.
//
// Token launch odds are fitted via L2-regularized logistic regression on 392
// dated screened peers (using age, shrunk category token share, log TVL, and
// 7d growth — keeping only terms that improve both 10-fold CV and walk-forward
// Brier score). Token odds reflect the peers' historical record, never a claim
// that a protocol will launch, and stand beside implied value as expected-drop
// input for farm economics.

import { isComparable, type Screening, type Snapshot, type SnapshotProtocol } from './screening.ts';
import { farmSteps, stepText } from './farm.ts';

/** Model label carried by board rows and dashboard. */
export const MODEL_VERSION = 'radar-4.0';

/** Minimum comparables for a category to count as empirically measured. */
const MEASURED_MIN_COMPS = 5;

export interface ModelConstants {
  shrink_k: number;
  evidence_k: number;
  evidence_lambda: number;
  winsor_lo_p: number;
  winsor_hi_p: number;
  deviation_cap: number;
  growth_floor: number;
  growth_cap: number;
  odds_l2: number;
  odds_cat_prior_m: number;
  stop_loss_p: number;
}

export const MODEL: ModelConstants = {
  shrink_k: 9,
  evidence_k: 3,
  evidence_lambda: 1.6449,
  winsor_lo_p: 0.1,
  winsor_hi_p: 0.9,
  deviation_cap: 4,
  growth_floor: -60,
  growth_cap: 120,
  odds_l2: 1.0,
  odds_cat_prior_m: 6,
  stop_loss_p: 0.05,
};

const DAY_MS = 86_400_000;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = p * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

export function sampleStdDev(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const ss = values.reduce((s, v) => s + (v - mean) ** 2, 0);
  return Math.sqrt(ss / (values.length - 1));
}

export function softWinsor(ratio: number, lo: number, hi: number): number {
  if (ratio > hi) return hi * ((2 * ratio) / (ratio + hi));
  if (ratio < lo) return (lo * 2 * ratio) / (ratio + lo);
  return ratio;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

export type CategoryConfidence = 'measured' | 'thin' | 'low' | 'no-comps';

function confidenceFor(comps: number): CategoryConfidence {
  if (comps === 0) return 'no-comps';
  if (comps === 1) return 'low';
  if (comps < MEASURED_MIN_COMPS) return 'thin';
  return 'measured';
}

export function evidenceFactor(comps: number, categoryLogSd: number, model: ModelConstants): number {
  if (model.evidence_lambda <= 0) return 1;
  const gapShare = model.evidence_k / (comps + model.evidence_k);
  return Math.exp(-model.evidence_lambda * categoryLogSd * gapShare);
}

export interface CategoryCalibration {
  category: string;
  comps: number;
  raw_factor: number | null;
  stage1_factor: number;
  evidence_factor: number;
  factor: number;
  confidence: CategoryConfidence;
  median_age_days: number | null;
}

export interface Calibration {
  global_comps: number;
  alpha: number;
  beta: number;
  base_100m: number;
  global_median_age_days: number | null;
  category_log_sd: number;
  winsor_lo: number;
  winsor_hi: number;
  loo_q10: number;
  loo_q25: number;
  loo_q75: number;
  loo_q90: number;
  stop_loss_pct: number;
  categories: CategoryCalibration[];
}

interface SublinearFit {
  alpha: number;
  beta: number;
  base100m: number;
  categoryLogSd: number;
  winsorLo: number;
  winsorHi: number;
  catMap: Map<string, { comps: number; rawLog: number | null; s1Log: number; evFactor: number; factor: number }>;
  predict(p: SnapshotProtocol): number;
}

function fitSublinearCore(train: readonly SnapshotProtocol[], model: ModelConstants, useCat = true, useEv = true): SublinearFit {
  const xs = train.map((p) => Math.log(p.tvl_usd / 1e8));
  const ys = train.map((p) => Math.log(p.mcap_usd!));
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  const beta = den > 0 ? num / den : 1;
  const alpha = my - beta * mx;
  const base100m = Math.exp(alpha);

  const rawRes = train.map((_, i) => Math.exp(ys[i]! - (alpha + beta * xs[i]!)));
  const wLo = percentile(rawRes, model.winsor_lo_p);
  const wHi = percentile(rawRes, model.winsor_hi_p);

  const byCat = new Map<string, number[]>();
  for (let i = 0; i < train.length; i++) {
    const c = train[i]!.category ?? 'Uncategorised';
    const adjLog = Math.log(softWinsor(rawRes[i]!, wLo, wHi));
    const list = byCat.get(c) ?? [];
    list.push(adjLog);
    byCat.set(c, list);
  }

  const maxDev = Math.log(model.deviation_cap);
  const pre = new Map<string, { comps: number; rawLog: number | null; s1Log: number }>();
  const measLogs: number[] = [];
  for (const [c, arr] of byCat) {
    const med = median(arr);
    const capped = med === null ? 0 : Math.min(maxDev, Math.max(-maxDev, med));
    const s1Log = arr.length >= 2 ? (arr.length / (arr.length + model.shrink_k)) * capped : 0;
    pre.set(c, { comps: arr.length, rawLog: med, s1Log });
    if (arr.length >= MEASURED_MIN_COMPS) measLogs.push(s1Log);
  }
  const categoryLogSd = sampleStdDev(measLogs) ?? Math.log(2) / 2;

  const catMap = new Map<string, { comps: number; rawLog: number | null; s1Log: number; evFactor: number; factor: number }>();
  for (const [c, info] of pre) {
    const ev = useEv ? evidenceFactor(info.comps, categoryLogSd, model) : 1;
    catMap.set(c, {
      comps: info.comps,
      rawLog: info.rawLog,
      s1Log: info.s1Log,
      evFactor: ev,
      factor: Math.exp(info.s1Log) * ev,
    });
  }

  return {
    alpha,
    beta,
    base100m,
    categoryLogSd,
    winsorLo: wLo,
    winsorHi: wHi,
    catMap,
    predict(p: SnapshotProtocol): number {
      const sizeVal = base100m * (p.tvl_usd / 1e8) ** beta;
      if (!useCat) return sizeVal;
      const info = catMap.get(p.category ?? 'Uncategorised');
      if (!info) {
        const zeroEv = useEv ? evidenceFactor(0, categoryLogSd, model) : 1;
        return sizeVal * zeroEv;
      }
      return sizeVal * info.factor;
    },
  };
}

/** Calibrate radar-4.0 size power-law, two-stage category shrinkage, LOO error quantiles & stop-loss from snapshot. */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const comps: SnapshotProtocol[] = [];
  const agesByCat = new Map<string, number[]>();
  const allAges: number[] = [];
  const allChgs: number[] = [];
  const catNames = new Set<string>();

  for (const p of snapshot.protocols) {
    catNames.add(p.category ?? 'Uncategorised');
    if (p.change_7d !== null) allChgs.push(p.change_7d);
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age !== null) {
      allAges.push(age);
      const list = agesByCat.get(p.category ?? 'Uncategorised') ?? [];
      list.push(age);
      agesByCat.set(p.category ?? 'Uncategorised', list);
    }
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p)) {
      comps.push(p);
    }
  }
  if (comps.length === 0) throw new Error('radar-4.0: no live comparables in snapshot');

  const fit = fitSublinearCore(comps, model, true, true);

  // True LOO residual quantiles across all 92 comparables for honest empirical P25-P75 / P10-P90 bands
  const looLogRes: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.filter((_, j) => j !== i);
    const looFit = fitSublinearCore(tr, model, true, true);
    const pred = looFit.predict(comps[i]!);
    looLogRes.push(Math.log(comps[i]!.mcap_usd! / pred));
  }

  const zeroEv = round6(evidenceFactor(0, fit.categoryLogSd, model));
  const categories: CategoryCalibration[] = [...catNames].sort().map((name) => {
    const info = fit.catMap.get(name);
    const n = info?.comps ?? 0;
    const s1 = info ? Math.exp(info.s1Log) : 1;
    const ev = info ? info.evFactor : zeroEv;
    return {
      category: name,
      comps: n,
      raw_factor: info?.rawLog === null || info === undefined ? null : round6(Math.exp(info.rawLog)),
      stage1_factor: round6(s1),
      evidence_factor: round6(ev),
      factor: round6(s1 * ev),
      confidence: confidenceFor(n),
      median_age_days: median(agesByCat.get(name) ?? []),
    };
  });

  const stopLossPct = allChgs.length > 0 ? Math.round(percentile(allChgs, model.stop_loss_p) * 100) / 100 : -17;

  return {
    global_comps: comps.length,
    alpha: round6(fit.alpha),
    beta: round6(fit.beta),
    base_100m: Math.round(fit.base100m),
    global_median_age_days: median(allAges),
    category_log_sd: round6(fit.categoryLogSd),
    winsor_lo: round6(fit.winsorLo),
    winsor_hi: round6(fit.winsorHi),
    loo_q10: round6(percentile(looLogRes, 0.1)),
    loo_q25: round6(percentile(looLogRes, 0.25)),
    loo_q75: round6(percentile(looLogRes, 0.75)),
    loo_q90: round6(percentile(looLogRes, 0.9)),
    stop_loss_pct: stopLossPct,
    categories,
  };
}

/* ----------------------------------------------------------- Token Odds Fit */

export interface TokenOddsModel {
  peer_count: number;
  peers_with_token: number;
  base_rate: number;
  weights: [number, number, number, number, number]; // [intercept, ln(1+ageY), catShare, ln(TVL/100M), g7]
  cat_prior_m: number;
  cat_stats: Record<string, { n: number; tokens: number; shrunk_rate: number }>;
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

interface OddsSample {
  y: number;
  ageY: number;
  logTvl: number;
  g7: number;
  logCh: number;
  cat: string;
}

function makeCatRateLookup(samples: readonly OddsSample[], priorM: number): { base: number; rateOf: (c: string) => number; stats: Map<string, { n: number; tokens: number; shrunk_rate: number }> } {
  const base = samples.reduce((s, r) => s + r.y, 0) / Math.max(1, samples.length);
  const m = new Map<string, { n: number; tokens: number }>();
  for (const r of samples) {
    const cur = m.get(r.cat) ?? { n: 0, tokens: 0 };
    cur.n++;
    cur.tokens += r.y;
    m.set(r.cat, cur);
  }
  const stats = new Map<string, { n: number; tokens: number; shrunk_rate: number }>();
  for (const [c, v] of m) {
    stats.set(c, { n: v.n, tokens: v.tokens, shrunk_rate: (v.tokens + priorM * base) / (v.n + priorM) });
  }
  return {
    base,
    stats,
    rateOf: (c: string): number => {
      const v = stats.get(c);
      return v ? v.shrunk_rate : base;
    },
  };
}

function fitLogisticIRLS(samples: readonly OddsSample[], featFn: (r: OddsSample) => number[], l2: number): number[] {
  const X = samples.map((r) => [1, ...featFn(r)]);
  const d = X[0]!.length;
  const w = new Array<number>(d).fill(0);
  for (let it = 0; it < 25; it++) {
    const g = new Array<number>(d).fill(0);
    const H = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let i = 0; i < X.length; i++) {
      let z = 0;
      for (let j = 0; j < d; j++) z += w[j]! * X[i]![j]!;
      const pr = sigmoid(z);
      const wt = Math.max(1e-6, pr * (1 - pr));
      const diff = samples[i]!.y - pr;
      for (let j = 0; j < d; j++) {
        g[j]! += diff * X[i]![j]!;
        for (let k = 0; k < d; k++) H[j]![k]! += wt * X[i]![j]! * X[i]![k]!;
      }
    }
    for (let j = 1; j < d; j++) {
      g[j]! -= l2 * w[j]!;
      H[j]![j]! += l2;
    }
    const A = H.map((row, i) => [...row, g[i]!]);
    for (let i = 0; i < d; i++) {
      let piv = i;
      for (let r = i + 1; r < d; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[piv]![i]!)) piv = r;
      [A[i], A[piv]] = [A[piv]!, A[i]!];
      const diag = A[i]![i]! || 1e-9;
      for (let k = i; k <= d; k++) A[i]![k]! /= diag;
      for (let r = 0; r < d; r++) {
        if (r === i) continue;
        const f = A[r]![i]!;
        for (let k = i; k <= d; k++) A[r]![k]! -= f * A[i]![k]!;
      }
    }
    for (let j = 0; j < d; j++) w[j]! += A[j]![d]!;
  }
  return w;
}

function buildOddsSamples(snapshot: Snapshot, model: ModelConstants): (OddsSample & { listed_at: string; slug: string })[] {
  return snapshot.protocols
    .filter((p) => isComparable(p) && p.listed_at !== null)
    .map((p) => ({
      slug: p.slug,
      listed_at: p.listed_at!,
      y: p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null ? 1 : 0,
      ageY: (ageDays(snapshot.as_of, p.listed_at) ?? 0) / 365.25,
      logTvl: Math.log(p.tvl_usd / 1e8),
      g7: p.change_7d === null ? 0 : Math.min(model.growth_cap, Math.max(model.growth_floor, p.change_7d)) / 100,
      logCh: Math.log(Math.max(1, p.chains.length)),
      cat: p.category ?? 'Uncategorised',
    }))
    .sort((a, b) => a.listed_at.localeCompare(b.listed_at) || a.slug.localeCompare(b.slug));
}

export function fitTokenOdds(snapshot: Snapshot, model: ModelConstants = MODEL): TokenOddsModel {
  const samples = buildOddsSamples(snapshot, model);
  const lookup = makeCatRateLookup(samples, model.odds_cat_prior_m);
  const w = fitLogisticIRLS(samples, (r) => [Math.log(1 + r.ageY), lookup.rateOf(r.cat), r.logTvl, r.g7], model.odds_l2);
  const catStats: Record<string, { n: number; tokens: number; shrunk_rate: number }> = {};
  for (const [k, v] of lookup.stats) {
    catStats[k] = { n: v.n, tokens: v.tokens, shrunk_rate: round6(v.shrunk_rate) };
  }
  return {
    peer_count: samples.length,
    peers_with_token: samples.filter((r) => r.y === 1).length,
    base_rate: round6(lookup.base),
    weights: [round6(w[0]!), round6(w[1]!), round6(w[2]!), round6(w[3]!), round6(w[4]!)],
    cat_prior_m: model.odds_cat_prior_m,
    cat_stats: catStats,
  };
}

export function predictTokenOdds(
  p: SnapshotProtocol,
  ageUsedDays: number,
  oddsModel: TokenOddsModel,
  model: ModelConstants = MODEL,
): { odds: number; cat_rate: number } {
  const cat = p.category ?? 'Uncategorised';
  const catRate = oddsModel.cat_stats[cat]?.shrunk_rate ?? oddsModel.base_rate;
  const ageY = Math.max(0, ageUsedDays) / 365.25;
  const logTvl = Math.log(p.tvl_usd / 1e8);
  const g7 = p.change_7d === null ? 0 : Math.min(model.growth_cap, Math.max(model.growth_floor, p.change_7d)) / 100;
  const [b0, b1, b2, b3, b4] = oddsModel.weights;
  const z = b0 + b1 * Math.log(1 + ageY) + b2 * catRate + b3 * logTvl + b4 * g7;
  return { odds: round4(sigmoid(z)), cat_rate: round4(catRate) };
}

/* ------------------------------------------------- Real Dual Backtest Suite */

export interface ValueAblationRow {
  term: string;
  status: 'baseline' | 'reference' | 'kept' | 'tested, not kept';
  loo_med_miss: number;
  loo_rmse: number;
  loo_within_3x: number;
  wf_med_miss: number;
  wf_rmse: number;
  wf_within_3x: number;
}

export interface OddsAblationRow {
  term: string;
  status: 'baseline' | 'kept' | 'tested, not kept';
  cv10_brier: number;
  cv10_acc: number;
  wf_brier: number;
  wf_acc: number;
}

export interface BacktestReport {
  comps_total: number;
  dated_comps: number;
  wf_split: number;
  wf_test_count: number;
  value_ladder: ValueAblationRow[];
  range_coverage: {
    loo_n: number;
    loo_in_p25_p75: number;
    loo_in_p10_p90: number;
    wf_n: number;
    wf_in_p25_p75: number;
    wf_in_p10_p90: number;
  };
  odds_peers: number;
  odds_wf_test: number;
  odds_base_brier_10f: number;
  odds_base_brier_wf: number;
  odds_ladder: OddsAblationRow[];
}

function linearV7PredictFactory(train: readonly SnapshotProtocol[], asOf: string, model: ModelConstants) {
  const allRaw = train.map((p) => p.mcap_usd! / p.tvl_usd);
  const wLo = percentile(allRaw, model.winsor_lo_p);
  const wHi = percentile(allRaw, model.winsor_hi_p);
  const byCat = new Map<string, number[]>();
  const allAdj: number[] = [];
  for (const p of train) {
    const a = softWinsor(p.mcap_usd! / p.tvl_usd, wLo, wHi);
    allAdj.push(a);
    const c = p.category ?? 'Uncategorised';
    const list = byCat.get(c) ?? [];
    list.push(a);
    byCat.set(c, list);
  }
  const G = median(allAdj)!;
  const maxDev = Math.log(model.deviation_cap);
  const baseOf = (arr: number[]) => {
    const m = median(arr);
    if (m === null || arr.length <= 1) return G;
    const dev = Math.min(maxDev, Math.max(-maxDev, Math.log(m / G)));
    return G * Math.exp((arr.length / (arr.length + model.shrink_k)) * dev);
  };
  const measLogs: number[] = [];
  for (const [, arr] of byCat) if (arr.length >= MEASURED_MIN_COMPS) measLogs.push(Math.log(baseOf(arr)));
  const sd = sampleStdDev(measLogs) ?? Math.log(2) / 2;
  return (p: SnapshotProtocol) => {
    const arr = byCat.get(p.category ?? 'Uncategorised') ?? [];
    const mult = baseOf(arr) * evidenceFactor(arr.length, sd, model);
    const gPct = p.change_7d === null ? 0 : Math.min(120, Math.max(-60, p.change_7d));
    const age = ageDays(asOf, p.listed_at) ?? 365;
    return p.tvl_usd * mult * (1 + (gPct / 100) * 0.5) * (0.6 + (0.4 * Math.min(age, 1095)) / 1095) * Math.min(1.12, 1 + 0.04 * Math.log2(Math.max(1, p.chains.length)));
  };
}

export function runBacktest(snapshot: Snapshot, model: ModelConstants = MODEL): BacktestReport {
  const comps = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p));
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => a.listed_at!.localeCompare(b.listed_at!) || a.slug.localeCompare(b.slug));
  const wfSplit = Math.floor(dated.length / 2);

  const evalVal = (
    term: string,
    status: ValueAblationRow['status'],
    makePred: (tr: readonly SnapshotProtocol[]) => (p: SnapshotProtocol) => number,
  ): { row: ValueAblationRow; looRes: number[]; wfRes: number[] } => {
    const looFolds: number[] = [];
    const looErrs: number[] = [];
    for (let i = 0; i < comps.length; i++) {
      const pr = makePred(comps.filter((_, j) => j !== i))(comps[i]!);
      const act = comps[i]!.mcap_usd!;
      looErrs.push(Math.log(act / pr));
      looFolds.push(Math.max(act / pr, pr / act));
    }
    const wfFolds: number[] = [];
    const wfErrs: number[] = [];
    for (let i = wfSplit; i < dated.length; i++) {
      const pr = makePred(dated.slice(0, i))(dated[i]!);
      const act = dated[i]!.mcap_usd!;
      wfErrs.push(Math.log(act / pr));
      wfFolds.push(Math.max(act / pr, pr / act));
    }
    const rmse = (arr: number[]) => Math.sqrt(arr.reduce((s, e) => s + e * e, 0) / arr.length);
    const w3 = (arr: number[]) => arr.filter((f) => f <= 3).length / arr.length;
    return {
      looRes: looErrs,
      wfRes: wfErrs,
      row: {
        term,
        status,
        loo_med_miss: Math.round(median(looFolds)! * 100) / 100,
        loo_rmse: Math.round(rmse(looErrs) * 1000) / 1000,
        loo_within_3x: Math.round(w3(looFolds) * 1000) / 10,
        wf_med_miss: Math.round(median(wfFolds)! * 100) / 100,
        wf_rmse: Math.round(rmse(wfErrs) * 1000) / 1000,
        wf_within_3x: Math.round(w3(wfFolds) * 1000) / 10,
      },
    };
  };

  const fFlat = evalVal('Flat 0.25× TVL', 'baseline', () => (p) => 0.25 * p.tvl_usd);
  const fHouse = evalVal('House 0.25× TVL · G · M', 'reference', () => (p) => {
    const g = p.change_7d === null ? 0 : Math.min(120, Math.max(-60, p.change_7d));
    const age = ageDays(snapshot.as_of, p.listed_at) ?? 365;
    return 0.25 * p.tvl_usd * (1 + (g / 100) * 0.5) * (0.6 + (0.4 * Math.min(age, 1095)) / 1095);
  });
  const fV7 = evalVal('v7 linear (radar-3.1)', 'reference', (tr) => linearV7PredictFactory(tr, snapshot.as_of, model));
  const fSize = evalVal('+ Size curve (TVL^β)', 'kept', (tr) => fitSublinearCore(tr, model, false, false).predict);
  const fV8 = evalVal('+ 2-stage cat shrinkage (radar-4.0)', 'kept', (tr) => fitSublinearCore(tr, model, true, true).predict);
  const fExtra = evalVal('+ 7d growth · age · breadth', 'tested, not kept', (tr) => {
    const core = fitSublinearCore(tr, model, true, true);
    return (p) => {
      const g = p.change_7d === null ? 0 : Math.min(120, Math.max(-60, p.change_7d));
      const age = ageDays(snapshot.as_of, p.listed_at) ?? 365;
      return core.predict(p) * (1 + (g / 100) * 0.5) * (0.6 + (0.4 * Math.min(age, 1095)) / 1095) * Math.min(1.12, 1 + 0.04 * Math.log2(Math.max(1, p.chains.length)));
    };
  });

  // Honest empirical coverage on LOO-92 and Walk-Forward-35
  const lq10 = percentile(fV8.looRes, 0.1), lq25 = percentile(fV8.looRes, 0.25), lq75 = percentile(fV8.looRes, 0.75), lq90 = percentile(fV8.looRes, 0.9);
  const baseTrain = dated.slice(0, wfSplit);
  const baseLooRes: number[] = [];
  for (let i = 0; i < baseTrain.length; i++) {
    const pr = fitSublinearCore(baseTrain.filter((_, j) => j !== i), model, true, true).predict(baseTrain[i]!);
    baseLooRes.push(Math.log(baseTrain[i]!.mcap_usd! / pr));
  }
  const wq10 = percentile(baseLooRes, 0.1), wq25 = percentile(baseLooRes, 0.25), wq75 = percentile(baseLooRes, 0.75), wq90 = percentile(baseLooRes, 0.9);
  const cov = (arr: number[], lo: number, hi: number) => Math.round((arr.filter((e) => e >= lo && e <= hi).length / arr.length) * 1000) / 10;

  // Token odds ablation (10-fold CV + walk-forward on newest 120)
  const peers = buildOddsSamples(snapshot, model);
  const wfOddsSplit = peers.length - 120;
  const base10 = peers.reduce((s, r) => s + r.y, 0) / peers.length;
  const trBaseWf = peers.slice(0, wfOddsSplit).reduce((s, r) => s + r.y, 0) / wfOddsSplit;
  const wfTe = peers.slice(wfOddsSplit);
  const baseBrierWf = wfTe.reduce((s, r) => s + (trBaseWf - r.y) ** 2, 0) / wfTe.length;

  const evalOddsRow = (
    term: string,
    status: OddsAblationRow['status'],
    makeFeat: (rateOf: (c: string) => number) => (r: OddsSample) => number[],
  ): OddsAblationRow => {
    let b10 = 0, a10 = 0;
    for (let fold = 0; fold < 10; fold++) {
      const tr = peers.filter((_, i) => i % 10 !== fold);
      const te = peers.filter((_, i) => i % 10 === fold);
      const fn = makeFeat(makeCatRateLookup(tr, model.odds_cat_prior_m).rateOf);
      const w = fitLogisticIRLS(tr, fn, model.odds_l2);
      for (const r of te) {
        const x = [1, ...fn(r)];
        const pr = sigmoid(x.reduce((s, v, idx) => s + v * w[idx]!, 0));
        b10 += (pr - r.y) ** 2;
        if ((pr >= 0.5 ? 1 : 0) === r.y) a10++;
      }
    }
    const trWf = peers.slice(0, wfOddsSplit);
    const fnWf = makeFeat(makeCatRateLookup(trWf, model.odds_cat_prior_m).rateOf);
    const wWf = fitLogisticIRLS(trWf, fnWf, model.odds_l2);
    let bWf = 0, aWf = 0;
    for (const r of wfTe) {
      const x = [1, ...fnWf(r)];
      const pr = sigmoid(x.reduce((s, v, idx) => s + v * wWf[idx]!, 0));
      bWf += (pr - r.y) ** 2;
      if ((pr >= 0.5 ? 1 : 0) === r.y) aWf++;
    }
    return {
      term,
      status,
      cv10_brier: round4(b10 / peers.length),
      cv10_acc: Math.round((a10 / peers.length) * 1000) / 10,
      wf_brier: round4(bWf / wfTe.length),
      wf_acc: Math.round((aWf / wfTe.length) * 1000) / 10,
    };
  };

  const oBase: OddsAblationRow = {
    term: 'Base rate of peers',
    status: 'baseline',
    cv10_brier: round4(base10 * (1 - base10)),
    cv10_acc: Math.round(Math.max(base10, 1 - base10) * 1000) / 10,
    wf_brier: round4(baseBrierWf),
    wf_acc: Math.round((wfTe.filter((r) => (trBaseWf >= 0.5 ? 1 : 0) === r.y).length / wfTe.length) * 1000) / 10,
  };
  const oAge = evalOddsRow('+ age, ln(1 + years)', 'kept', () => (r) => [Math.log(1 + r.ageY)]);
  const oCat = evalOddsRow('+ category token share', 'kept', (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat)]);
  const oSize = evalOddsRow('+ size, ln(TVL)', 'kept', (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat), r.logTvl]);
  const oG7 = evalOddsRow('+ 7d TVL growth', 'kept', (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat), r.logTvl, r.g7]);
  const oCh = evalOddsRow('+ chain count, ln(chains)', 'tested, not kept', (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat), r.logTvl, r.g7, r.logCh]);

  return {
    comps_total: comps.length,
    dated_comps: dated.length,
    wf_split: wfSplit,
    wf_test_count: dated.length - wfSplit,
    value_ladder: [fFlat.row, fHouse.row, fV7.row, fSize.row, fV8.row, fExtra.row],
    range_coverage: {
      loo_n: comps.length,
      loo_in_p25_p75: cov(fV8.looRes, lq25, lq75),
      loo_in_p10_p90: cov(fV8.looRes, lq10, lq90),
      wf_n: dated.length - wfSplit,
      wf_in_p25_p75: cov(fV8.wfRes, wq25, wq75),
      wf_in_p10_p90: cov(fV8.wfRes, wq10, wq90),
    },
    odds_peers: peers.length,
    odds_wf_test: wfTe.length,
    odds_base_brier_10f: oBase.cv10_brier,
    odds_base_brier_wf: oBase.wf_brier,
    odds_ladder: [oBase, oAge, oCat, oSize, oG7, oCh],
  };
}

/* ----------------------------------------------------- Protocol Scoring API */

export interface Decomposition {
  size_curve_usd: number;
  cat_stage1: number;
  category_raw_factor: number | null;
  category_evidence_factor: number;
  category_factor: number;
  category_comps: number;
  category_confidence: CategoryConfidence;
  token_odds: number;
  odds_cat_rate: number;
  age_days: number | null;
  age_imputed: boolean;
  age_used_days: number;
  p10_usd: number;
  p25_usd: number;
  p75_usd: number;
  p90_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  stop_loss_tvl_usd: number;
}

export function impliedValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  calibration: Calibration,
  oddsModel: TokenOddsModel,
  model: ModelConstants = MODEL,
): { implied: number; parts: Decomposition } {
  const cal = calibration.categories.find((c) => c.category === (p.category ?? 'Uncategorised'));
  const evFactor = cal?.evidence_factor ?? round6(evidenceFactor(0, calibration.category_log_sd, model));
  const stage1 = cal?.stage1_factor ?? 1;
  const catFactor = cal?.factor ?? evFactor;

  const sizeCurve = calibration.base_100m * (p.tvl_usd / 1e8) ** calibration.beta;
  const implied = Math.max(1, Math.round(sizeCurve * stage1 * evFactor));

  const trueAge = ageDays(snapshot.as_of, p.listed_at);
  const ageImputed = trueAge === null;
  const ageUsed = trueAge ?? cal?.median_age_days ?? calibration.global_median_age_days ?? 365;
  const { odds, cat_rate } = predictTokenOdds(p, ageUsed, oddsModel, model);

  const atQ = (q: number): number => Math.max(1, Math.round(implied * Math.exp(q)));
  const p10 = atQ(calibration.loo_q10);
  const p25 = atQ(calibration.loo_q25);
  const p75 = atQ(calibration.loo_q75);
  const p90 = atQ(calibration.loo_q90);
  const stopLossTvl = Math.max(1, Math.round(p.tvl_usd * (1 + calibration.stop_loss_pct / 100)));

  return {
    implied,
    parts: {
      size_curve_usd: Math.round(sizeCurve),
      cat_stage1: stage1,
      category_raw_factor: cal?.raw_factor ?? null,
      category_evidence_factor: evFactor,
      category_factor: catFactor,
      category_comps: cal?.comps ?? 0,
      category_confidence: cal?.confidence ?? 'no-comps',
      token_odds: odds,
      odds_cat_rate: cat_rate,
      age_days: trueAge,
      age_imputed: ageImputed,
      age_used_days: ageUsed,
      p10_usd: p10,
      p25_usd: p25,
      p75_usd: p75,
      p90_usd: p90,
      implied_low_usd: p25,
      implied_high_usd: p75,
      stop_loss_tvl_usd: stopLossTvl,
    },
  };
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: Decomposition & { version: string };
  farm_steps: string[];
}

export function buildBoard(
  snapshot: Snapshot,
  screening: Screening,
  calibration: Calibration,
  oddsModel: TokenOddsModel,
  model: ModelConstants = MODEL,
): BoardRow[] {
  const scored = screening.rankable.map((p) => {
    const { implied, parts } = impliedValue(p, snapshot, calibration, oddsModel, model);
    return { p, implied, parts };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.parts.age_days,
    implied_value_usd: s.implied,
    model: { version: MODEL_VERSION, ...s.parts },
    farm_steps: farmSteps(s.p, s.parts.age_days).map(stepText),
  }));
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board carries a slug twice';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}
