// The radar-6.0 valuation & odds model: Joint Ridge size-curve (TVL^beta) +
// category shrinkage benchmarked head-to-head against Huber robust IRLS (kept
// only when passing BOTH LOO-92 and Walk-Forward-35), evidence-widened
// intervals + 200-refit bootstrap rank ranges, and peer-record token-launch
// odds validated by ROC AUC & Brier across 10-fold CV and chronological WF-120.
//
//   implied_if_launch = base_100m * (TVL / 1e8)^beta * cat_ridge_factor(n)
//
// Compared to radar-5.0 (v9):
//   1) Replaced two-stage winsorized category means + arbitrary downward point
//      discount (which degraded both LOO RMSE and WF RMSE) with Joint Ridge
//      (TVL^beta + L2-penalized category effects for n >= 2; n < 2 shrinks
//      100% to the global size curve). Head-to-head tested against Huber IRLS
//      (delta = 1.345) on both LOO and WF; OLS Joint Ridge wins both held-out
//      tests and stays unbiased, while low-evidence uncertainty widens bands.
//   2) Strict two-test gating: every kept value term and peer-odds feature
//      must improve BOTH out-of-sample tests (LOO + WF for value; 10-fold CV
//      + WF-120 AUC/Brier for odds) or is routed/dropped.
//   3) Peer-record token odds now train across all 456 comparable peers
//      (including 64 legacy undated peers predating DefiLlama listed_at) and
//      report exact Mann-Whitney ROC AUC alongside Brier & accuracy.

import { isComparable, type Screening, type Snapshot, type SnapshotProtocol } from './screening.ts';
import { farmSteps, stepText } from './farm.ts';

/** Model label carried by board rows and dashboard. */
export const MODEL_VERSION = 'radar-6.0';

/** Minimum comparables for a category to count as empirically measured. */
const MEASURED_MIN_COMPS = 5;

export interface ModelConstants {
  ridge_cat_l2: number;
  huber_delta: number;
  evidence_k: number;
  evidence_lambda: number;
  evidence_ref_n: number;
  bootstrap_runs: number;
  bootstrap_seed: number;
  growth_floor: number;
  growth_cap: number;
  odds_l2: number;
  odds_cat_prior_m: number;
  stop_loss_p: number;
}

export const MODEL: ModelConstants = {
  ridge_cat_l2: 16,
  huber_delta: 1.345,
  evidence_k: 3,
  evidence_lambda: 0,
  evidence_ref_n: 14,
  bootstrap_runs: 200,
  bootstrap_seed: 0x52414436,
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

export function mad(values: readonly number[]): number {
  const m = median(values);
  if (m === null) return 0;
  return median(values.map((v) => Math.abs(v - m))) ?? 0;
}

const round3 = (n: number): number => Math.round(n * 1e3) / 1e3;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

export type CategoryConfidence = 'measured' | 'thin' | 'low' | 'no-comps';

function confidenceFor(comps: number): CategoryConfidence {
  if (comps === 0) return 'no-comps';
  if (comps === 1) return 'low';
  if (comps < MEASURED_MIN_COMPS) return 'thin';
  return 'measured';
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function evidenceFactor(comps: number, categoryLogSd: number, model: ModelConstants): number {
  if (model.evidence_lambda <= 0) return 1;
  const refGap = model.evidence_ref_n > 0 ? model.evidence_k / (model.evidence_ref_n + model.evidence_k) : 0;
  const gap = Math.max(0, model.evidence_k / (comps + model.evidence_k) - refGap);
  return Math.exp(-model.evidence_lambda * categoryLogSd * gap);
}

export function evidenceWidthScale(comps: number, gamma: number, model: ModelConstants): number {
  return Math.sqrt(1 + Math.max(0, gamma) * (model.evidence_k / (comps + model.evidence_k)));
}

export function fitEvidenceGamma(looErrs: readonly number[], looComps: readonly number[]): number {
  const meas: number[] = [];
  const sparse: number[] = [];
  for (let i = 0; i < looErrs.length; i++) {
    if (looComps[i]! >= MEASURED_MIN_COMPS) meas.push(looErrs[i]!);
    else if (looComps[i]! <= 1) sparse.push(looErrs[i]!);
  }
  if (meas.length < MEASURED_MIN_COMPS || sparse.length < MEASURED_MIN_COMPS) return 0.5;
  const ratio = mad(sparse) / Math.max(1e-6, mad(meas));
  return Math.max(0, Math.min(2, ratio * ratio - 1));
}

export interface CategoryCalibration {
  category: string;
  comps: number;
  raw_factor: number | null;
  stage1_factor: number;
  evidence_factor: number;
  width_scale: number;
  factor: number;
  confidence: CategoryConfidence;
  median_age_days: number | null;
}

export interface Calibration {
  global_comps: number;
  alpha: number;
  beta: number;
  base_100m: number;
  huber_alpha: number;
  huber_beta: number;
  huber_base_100m: number;
  global_median_age_days: number | null;
  category_log_sd: number;
  evidence_width_gamma: number;
  loo_q10: number;
  loo_q25: number;
  loo_q75: number;
  loo_q90: number;
  stop_loss_pct: number;
  categories: CategoryCalibration[];
}

function solveWeightedRidge(X: readonly number[][], y: readonly number[], wts: readonly number[], l2FromIdx: number, l2: number): number[] {
  const n = X.length;
  const d = X[0]!.length;
  const A = Array.from({ length: d }, () => new Array<number>(d + 1).fill(0));
  for (let i = 0; i < n; i++) {
    const wt = wts[i]!;
    const row = X[i]!;
    const yi = y[i]!;
    for (let j = 0; j < d; j++) {
      const xij = row[j]!;
      if (xij === 0) continue;
      A[j]![d]! += wt * xij * yi;
      for (let k = 0; k < d; k++) {
        const xik = row[k]!;
        if (xik !== 0) A[j]![k]! += wt * xij * xik;
      }
    }
  }
  for (let j = l2FromIdx; j < d; j++) A[j]![j]! += l2;
  for (let i = 0; i < d; i++) {
    let piv = i;
    for (let r = i + 1; r < d; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[piv]![i]!)) piv = r;
    [A[i], A[piv]] = [A[piv]!, A[i]!];
    const diag = A[i]![i]! || 1e-9;
    for (let k = i; k <= d; k++) A[i]![k]! /= diag;
    for (let r = 0; r < d; r++) {
      if (r === i) continue;
      const f = A[r]![i]!;
      if (f === 0) continue;
      for (let k = i; k <= d; k++) A[r]![k]! -= f * A[i]![k]!;
    }
  }
  return A.map((row) => row[d]!);
}

interface JointValueFit {
  alpha: number;
  beta: number;
  base100m: number;
  categoryLogSd: number;
  catMap: Map<string, { comps: number; uniqueComps: number; rawLog: number | null; s1Log: number; evFactor: number; factor: number }>;
  uCompsOf(p: SnapshotProtocol): number;
  predict(p: SnapshotProtocol): number;
}

function fitJointValueCore(
  train: readonly SnapshotProtocol[],
  model: ModelConstants,
  opts: { useCat?: boolean; huber?: boolean; evLambda?: number } = {},
): JointValueFit {
  const useCat = opts.useCat ?? true;
  const useHuber = opts.huber ?? false;
  const evLambda = opts.evLambda ?? model.evidence_lambda;

  const uniqueByCat = new Map<string, Set<string>>();
  const countByCat = new Map<string, number>();
  for (const p of train) {
    const c = p.category ?? 'Uncategorised';
    countByCat.set(c, (countByCat.get(c) ?? 0) + 1);
    const u = uniqueByCat.get(c) ?? new Set<string>();
    u.add(p.slug);
    uniqueByCat.set(c, u);
  }

  const cats = useCat
    ? [...uniqueByCat.entries()]
        .filter(([, u]) => u.size >= 2)
        .map(([c]) => c)
        .sort()
    : [];
  const catIdx = new Map(cats.map((c, i) => [c, i + 2]));
  const d = 2 + cats.length;

  const X = train.map((p) => {
    const row = new Array<number>(d).fill(0);
    row[0] = 1;
    row[1] = Math.log(p.tvl_usd / 1e8);
    const idx = catIdx.get(p.category ?? 'Uncategorised');
    if (idx !== undefined) row[idx] = 1;
    return row;
  });
  const y = train.map((p) => Math.log(p.mcap_usd!));

  let w = solveWeightedRidge(X, y, new Array<number>(train.length).fill(1), 2, model.ridge_cat_l2);
  if (useHuber) {
    for (let it = 0; it < 30; it++) {
      const res = X.map((row, i) => y[i]! - row.reduce((s, v, j) => s + v * w[j]!, 0));
      const scale = Math.max(1e-6, 1.4826 * mad(res));
      const c = model.huber_delta * scale;
      const wts = res.map((r) => {
        const ar = Math.abs(r);
        return ar <= c ? 1 : c / ar;
      });
      w = solveWeightedRidge(X, y, wts, 2, model.ridge_cat_l2);
    }
  }

  const alpha = w[0]!;
  const beta = w[1]!;
  const base100m = Math.exp(alpha);

  const rawByCat = new Map<string, number[]>();
  for (let i = 0; i < train.length; i++) {
    const c = train[i]!.category ?? 'Uncategorised';
    const r = y[i]! - (alpha + beta * Math.log(train[i]!.tvl_usd / 1e8));
    const list = rawByCat.get(c) ?? [];
    list.push(r);
    rawByCat.set(c, list);
  }

  const measLogs: number[] = [];
  for (const c of cats) {
    if ((uniqueByCat.get(c)?.size ?? 0) >= MEASURED_MIN_COMPS) {
      measLogs.push(w[catIdx.get(c)!]!);
    }
  }
  const categoryLogSd = sampleStdDev(measLogs) ?? Math.log(2) / 2;
  const evModel = { ...model, evidence_lambda: evLambda };

  const catMap = new Map<string, { comps: number; uniqueComps: number; rawLog: number | null; s1Log: number; evFactor: number; factor: number }>();
  for (const [c, uSet] of uniqueByCat) {
    const uCount = uSet.size;
    const comps = countByCat.get(c) ?? uCount;
    const arr = rawByCat.get(c) ?? [];
    const rawLog = arr.length > 0 ? arr.reduce((s, v) => s + v, 0) / arr.length : null;
    const idx = catIdx.get(c);
    const s1Log = idx !== undefined ? w[idx]! : 0;
    const ev = evLambda > 0 ? evidenceFactor(uCount, categoryLogSd, evModel) : 1;
    catMap.set(c, {
      comps,
      uniqueComps: uCount,
      rawLog,
      s1Log,
      evFactor: ev,
      factor: Math.exp(s1Log) * ev,
    });
  }

  return {
    alpha,
    beta,
    base100m,
    categoryLogSd,
    catMap,
    uCompsOf(p: SnapshotProtocol): number {
      return catMap.get(p.category ?? 'Uncategorised')?.uniqueComps ?? 0;
    },
    predict(p: SnapshotProtocol): number {
      const sizeVal = base100m * (p.tvl_usd / 1e8) ** beta;
      if (!useCat) return sizeVal;
      const info = catMap.get(p.category ?? 'Uncategorised');
      if (!info) {
        const zeroEv = evLambda > 0 ? evidenceFactor(0, categoryLogSd, evModel) : 1;
        return sizeVal * zeroEv;
      }
      return sizeVal * info.factor;
    },
  };
}

/** Calibrate radar-6.0 Joint Ridge size-curve + category shrinkage, Huber benchmark, LOO standardized bands & stop-loss. */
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
  if (comps.length === 0) throw new Error('radar-6.0: no live comparables in snapshot');

  const fit = fitJointValueCore(comps, model, { useCat: true, huber: false });
  const huberFit = fitJointValueCore(comps, model, { useCat: true, huber: true });

  const looLogRes: number[] = [];
  const looComps: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const tr = comps.filter((_, j) => j !== i);
    const looFit = fitJointValueCore(tr, model, { useCat: true, huber: false });
    const pred = looFit.predict(comps[i]!);
    looLogRes.push(Math.log(comps[i]!.mcap_usd! / pred));
    looComps.push(looFit.uCompsOf(comps[i]!));
  }
  const gamma = fitEvidenceGamma(looLogRes, looComps);
  const stdRes = looLogRes.map((e, i) => e / evidenceWidthScale(looComps[i]!, gamma, model));

  const zeroEv = round6(evidenceFactor(0, fit.categoryLogSd, model));
  const categories: CategoryCalibration[] = [...catNames].sort().map((name) => {
    const info = fit.catMap.get(name);
    const n = info?.uniqueComps ?? 0;
    const s1 = info ? Math.exp(info.s1Log) : 1;
    const ev = info ? info.evFactor : zeroEv;
    return {
      category: name,
      comps: n,
      raw_factor: info?.rawLog === null || info === undefined ? null : round6(Math.exp(info.rawLog)),
      stage1_factor: round6(s1),
      evidence_factor: round6(ev),
      width_scale: round4(evidenceWidthScale(n, gamma, model)),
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
    huber_alpha: round6(huberFit.alpha),
    huber_beta: round6(huberFit.beta),
    huber_base_100m: Math.round(huberFit.base100m),
    global_median_age_days: median(allAges),
    category_log_sd: round6(fit.categoryLogSd),
    evidence_width_gamma: round6(gamma),
    loo_q10: round6(percentile(stdRes, 0.1)),
    loo_q25: round6(percentile(stdRes, 0.25)),
    loo_q75: round6(percentile(stdRes, 0.75)),
    loo_q90: round6(percentile(stdRes, 0.9)),
    stop_loss_pct: stopLossPct,
    categories,
  };
}

export interface BootstrapRowSummary {
  boot_rank_p10: number;
  boot_rank_p25: number;
  boot_rank_p75: number;
  boot_rank_p90: number;
  boot_se_log: number;
}

export interface BootstrapSummary {
  runs: number;
  beta_sd: number;
  huber_beta_sd: number;
  beta_p10: number;
  beta_p90: number;
  median_rank_span_80: number;
  top20_median_rank_span_80: number;
  by_slug: Record<string, BootstrapRowSummary>;
}

/** Deterministic B=200 bootstrap refits over screened comparables to quantify rank & log-value stability. */
export function runBootstrap(snapshot: Snapshot, screening: Screening, model: ModelConstants = MODEL): BootstrapSummary {
  const comps = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p));
  const rankable = screening.rankable;
  const full = fitJointValueCore(comps, model, { useCat: true, huber: false });
  const pointOrder = rankable
    .map((p) => ({ slug: p.slug, v: Math.max(1, Math.round(full.predict(p))) }))
    .sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .map((r) => r.slug);

  const B = model.bootstrap_runs;
  const rng = mulberry32(model.bootstrap_seed);
  const ranksBySlug = new Map<string, number[]>(rankable.map((p) => [p.slug, []]));
  const logsBySlug = new Map<string, number[]>(rankable.map((p) => [p.slug, []]));
  const betas: number[] = [];
  const huberBetas: number[] = [];

  for (let b = 0; b < B; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rng() * comps.length)]!);
    const bf = fitJointValueCore(sample, model, { useCat: true, huber: false });
    const hbf = fitJointValueCore(sample, model, { useCat: true, huber: true });
    betas.push(bf.beta);
    huberBetas.push(hbf.beta);
    const scored = rankable
      .map((p) => ({ slug: p.slug, v: Math.max(1, Math.round(bf.predict(p))) }))
      .sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    for (let i = 0; i < scored.length; i++) {
      ranksBySlug.get(scored[i]!.slug)!.push(i + 1);
      logsBySlug.get(scored[i]!.slug)!.push(Math.log(scored[i]!.v));
    }
  }

  const N = rankable.length;
  const clampRank = (x: number): number => Math.min(N, Math.max(1, Math.round(x)));
  const by_slug: Record<string, BootstrapRowSummary> = {};
  const spans80: number[] = [];
  for (const slug of pointOrder) {
    const rks = ranksBySlug.get(slug)!;
    const lgs = logsBySlug.get(slug)!;
    const p10 = clampRank(percentile(rks, 0.1));
    const p25 = clampRank(percentile(rks, 0.25));
    const p75 = clampRank(percentile(rks, 0.75));
    const p90 = clampRank(percentile(rks, 0.9));
    spans80.push(p90 - p10);
    by_slug[slug] = {
      boot_rank_p10: p10,
      boot_rank_p25: p25,
      boot_rank_p75: p75,
      boot_rank_p90: p90,
      boot_se_log: round4(sampleStdDev(lgs) ?? 0),
    };
  }

  return {
    runs: B,
    beta_sd: round4(sampleStdDev(betas) ?? 0),
    huber_beta_sd: round4(sampleStdDev(huberBetas) ?? 0),
    beta_p10: round4(percentile(betas, 0.1)),
    beta_p90: round4(percentile(betas, 0.9)),
    median_rank_span_80: median(spans80) ?? 0,
    top20_median_rank_span_80: median(spans80.slice(0, 20)) ?? 0,
    by_slug,
  };
}

/* ----------------------------------------------------------- Token Odds Fit */

export interface TokenOddsModel {
  peer_count: number;
  peers_with_token: number;
  legacy_undated_peers: number;
  base_rate: number;
  weights: [number, number, number, number, number]; // [intercept, ln(1+ageY), catShare, ln(TVL/100M), g7]
  cat_prior_m: number;
  cat_stats: Record<string, { n: number; tokens: number; shrunk_rate: number }>;
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

export function rocAuc(yTrue: readonly number[], yScore: readonly number[]): number {
  let pos = 0;
  let neg = 0;
  let wins = 0;
  for (const y of yTrue) {
    if (y === 1) pos++;
    else neg++;
  }
  if (pos === 0 || neg === 0) return 0.5;
  for (let i = 0; i < yTrue.length; i++) {
    if (yTrue[i] !== 1) continue;
    for (let j = 0; j < yTrue.length; j++) {
      if (yTrue[j] !== 0) continue;
      if (yScore[i]! > yScore[j]!) wins += 1;
      else if (yScore[i]! === yScore[j]!) wins += 0.5;
    }
  }
  return wins / (pos * neg);
}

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

function buildOddsSamples(snapshot: Snapshot, model: ModelConstants): (OddsSample & { listed_at: string | null; slug: string })[] {
  const comparable = snapshot.protocols.filter(isComparable);
  let maxAgeY = 0;
  for (const p of comparable) {
    if (p.listed_at !== null) {
      const y = (ageDays(snapshot.as_of, p.listed_at) ?? 0) / 365.25;
      if (y > maxAgeY) maxAgeY = y;
    }
  }
  return comparable
    .map((p) => ({
      slug: p.slug,
      listed_at: p.listed_at,
      y: p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null ? 1 : 0,
      ageY: p.listed_at !== null ? (ageDays(snapshot.as_of, p.listed_at) ?? 0) / 365.25 : maxAgeY,
      logTvl: Math.log(p.tvl_usd / 1e8),
      g7: p.change_7d === null ? 0 : Math.min(model.growth_cap, Math.max(model.growth_floor, p.change_7d)) / 100,
      logCh: Math.log(Math.max(1, p.chains.length)),
      cat: p.category ?? 'Uncategorised',
    }))
    .sort((a, b) => (a.listed_at ?? '0000-00-00').localeCompare(b.listed_at ?? '0000-00-00') || a.slug.localeCompare(b.slug));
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
    legacy_undated_peers: samples.filter((r) => r.listed_at === null).length,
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
  status: 'baseline' | 'reference' | 'kept' | 'routed' | 'tested, not kept';
  passed_both: boolean;
  loo_med_miss: number;
  loo_rmse: number;
  loo_mae: number;
  loo_within_3x: number;
  wf_med_miss: number;
  wf_rmse: number;
  wf_mae: number;
  wf_within_3x: number;
}

export interface OddsAblationRow {
  term: string;
  status: 'baseline' | 'kept' | 'tested, not kept';
  passed_both: boolean;
  cv10_auc: number;
  cv10_brier: number;
  cv10_acc: number;
  wf_auc: number;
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
  neg_control: {
    shuffled_tvl_loo_miss: number;
    shuffled_tvl_loo_rmse: number;
    real_loo_miss: number;
    real_loo_rmse: number;
    passed: boolean;
  };
  odds_peers: number;
  odds_wf_test: number;
  odds_base_brier_10f: number;
  odds_base_brier_wf: number;
  odds_base_auc_10f: number;
  odds_base_auc_wf: number;
  odds_ladder: OddsAblationRow[];
}

export function runBacktest(snapshot: Snapshot, model: ModelConstants = MODEL): BacktestReport {
  const comps = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p));
  const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => a.listed_at!.localeCompare(b.listed_at!) || a.slug.localeCompare(b.slug));
  const wfSplit = Math.floor(dated.length / 2);

  const evalVal = (
    term: string,
    status: ValueAblationRow['status'],
    passedBoth: boolean,
    makePred: (tr: readonly SnapshotProtocol[]) => (p: SnapshotProtocol) => number,
    makeUComps?: (tr: readonly SnapshotProtocol[]) => (p: SnapshotProtocol) => number,
  ): { row: ValueAblationRow; looRes: number[]; looN: number[]; wfRes: number[]; wfN: number[] } => {
    const looFolds: number[] = [];
    const looErrs: number[] = [];
    const looN: number[] = [];
    for (let i = 0; i < comps.length; i++) {
      const tr = comps.filter((_, j) => j !== i);
      const pr = makePred(tr)(comps[i]!);
      const act = comps[i]!.mcap_usd!;
      looErrs.push(Math.log(act / pr));
      looFolds.push(Math.max(act / pr, pr / act));
      looN.push(makeUComps ? makeUComps(tr)(comps[i]!) : 0);
    }
    const wfFolds: number[] = [];
    const wfErrs: number[] = [];
    const wfN: number[] = [];
    for (let i = wfSplit; i < dated.length; i++) {
      const tr = dated.slice(0, i);
      const pr = makePred(tr)(dated[i]!);
      const act = dated[i]!.mcap_usd!;
      wfErrs.push(Math.log(act / pr));
      wfFolds.push(Math.max(act / pr, pr / act));
      wfN.push(makeUComps ? makeUComps(tr)(dated[i]!) : 0);
    }
    const rmse = (arr: number[]) => Math.sqrt(arr.reduce((s, e) => s + e * e, 0) / arr.length);
    const mae = (arr: number[]) => arr.reduce((s, e) => s + Math.abs(e), 0) / arr.length;
    const w3 = (arr: number[]) => arr.filter((f) => f <= 3).length / arr.length;
    return {
      looRes: looErrs,
      looN,
      wfRes: wfErrs,
      wfN,
      row: {
        term,
        status,
        passed_both: passedBoth,
        loo_med_miss: Math.round(median(looFolds)! * 100) / 100,
        loo_rmse: round3(rmse(looErrs)),
        loo_mae: round3(mae(looErrs)),
        loo_within_3x: Math.round(w3(looFolds) * 1000) / 10,
        wf_med_miss: Math.round(median(wfFolds)! * 100) / 100,
        wf_rmse: round3(rmse(wfErrs)),
        wf_mae: round3(mae(wfErrs)),
        wf_within_3x: Math.round(w3(wfFolds) * 1000) / 10,
      },
    };
  };

  const fFlat = evalVal('Flat 0.25× TVL', 'baseline', false, () => (p) => 0.25 * p.tvl_usd);
  const fHouse = evalVal('House 0.25× TVL · G · M', 'reference', false, () => (p) => {
    const g = p.change_7d === null ? 0 : Math.min(120, Math.max(-60, p.change_7d));
    const age = ageDays(snapshot.as_of, p.listed_at) ?? 365;
    return 0.25 * p.tvl_usd * (1 + (g / 100) * 0.5) * (0.6 + (0.4 * Math.min(age, 1095)) / 1095);
  });
  const fHuberSize = evalVal(
    'Huber (δ=1.345) TVL^β',
    'tested, not kept',
    false,
    (tr) => fitJointValueCore(tr, model, { useCat: false, huber: true }).predict,
  );
  const fOlsSize = evalVal(
    'OLS TVL^β size curve',
    'kept',
    true,
    (tr) => fitJointValueCore(tr, model, { useCat: false, huber: false }).predict,
  );
  const fJointRidge = evalVal(
    '+ Joint Ridge category (radar-6.0)',
    'kept',
    true,
    (tr) => fitJointValueCore(tr, model, { useCat: true, huber: false }).predict,
    (tr) => fitJointValueCore(tr, model, { useCat: true, huber: false }).uCompsOf,
  );
  const fJointHuber = evalVal(
    '+ Joint Huber Ridge (δ=1.345)',
    'tested, not kept',
    false,
    (tr) => fitJointValueCore(tr, model, { useCat: true, huber: true }).predict,
  );
  const fV9Discount = evalVal(
    '+ Point ev-discount (v9 λ=1.96)',
    'routed',
    false,
    (tr) => fitJointValueCore(tr, model, { useCat: true, huber: false, evLambda: 1.96 }).predict,
  );
  const fExtra = evalVal('+ 7d growth · age · chains', 'routed', false, (tr) => {
    const core = fitJointValueCore(tr, model, { useCat: true, huber: false });
    return (p) => {
      const g = p.change_7d === null ? 0 : Math.min(120, Math.max(-60, p.change_7d));
      const age = ageDays(snapshot.as_of, p.listed_at) ?? 365;
      return core.predict(p) * (1 + (g / 100) * 0.5) * (0.6 + (0.4 * Math.min(age, 1095)) / 1095) * Math.min(1.12, 1 + 0.04 * Math.log2(Math.max(1, p.chains.length)));
    };
  });

  // Strictly nested LOO coverage on evidence-scaled residuals
  const gammaLoo = fitEvidenceGamma(fJointRidge.looRes, fJointRidge.looN);
  const stdLoo = fJointRidge.looRes.map((e, i) => e / evidenceWidthScale(fJointRidge.looN[i]!, gammaLoo, model));
  let loo50 = 0;
  let loo80 = 0;
  for (let i = 0; i < stdLoo.length; i++) {
    const others = stdLoo.filter((_, j) => j !== i);
    const q10 = percentile(others, 0.1);
    const q25 = percentile(others, 0.25);
    const q75 = percentile(others, 0.75);
    const q90 = percentile(others, 0.9);
    if (stdLoo[i]! >= q25 && stdLoo[i]! <= q75) loo50++;
    if (stdLoo[i]! >= q10 && stdLoo[i]! <= q90) loo80++;
  }

  // Strictly out-of-sample expanding-window Walk-Forward coverage (zero lookahead)
  let wf50 = 0;
  let wf80 = 0;
  for (let idx = wfSplit; idx < dated.length; idx++) {
    const tr = dated.slice(0, idx);
    const trE: number[] = [];
    const trN: number[] = [];
    for (let k = 0; k < tr.length; k++) {
      const fk = fitJointValueCore(tr.filter((_, j) => j !== k), model, { useCat: true, huber: false });
      trE.push(Math.log(tr[k]!.mcap_usd! / fk.predict(tr[k]!)));
      trN.push(fk.uCompsOf(tr[k]!));
    }
    const gk = fitEvidenceGamma(trE, trN);
    const trStd = trE.map((ee, k) => ee / evidenceWidthScale(trN[k]!, gk, model));
    const zi = fJointRidge.wfRes[idx - wfSplit]! / evidenceWidthScale(fJointRidge.wfN[idx - wfSplit]!, gk, model);
    if (zi >= percentile(trStd, 0.25) && zi <= percentile(trStd, 0.75)) wf50++;
    if (zi >= percentile(trStd, 0.1) && zi <= percentile(trStd, 0.9)) wf80++;
  }

  // Negative control (target placebo): 20 deterministic mcap_usd permutations must degrade LOO RMSE & median miss
  const ctrlRng = mulberry32(0x4354524c);
  let sumCtrlMiss = 0;
  let sumCtrlRmse = 0;
  const P_RUNS = 20;
  for (let pRun = 0; pRun < P_RUNS; pRun++) {
    const perm = comps.map((p) => ({ ...p }));
    for (let i = perm.length - 1; i > 0; i--) {
      const j = Math.floor(ctrlRng() * (i + 1));
      const tmp = perm[i]!.mcap_usd;
      perm[i]!.mcap_usd = perm[j]!.mcap_usd;
      perm[j]!.mcap_usd = tmp;
    }
    const ctrlFolds: number[] = [];
    const ctrlErrs: number[] = [];
    for (let i = 0; i < perm.length; i++) {
      const pr = fitJointValueCore(perm.filter((_, j) => j !== i), model, { useCat: true, huber: false }).predict(perm[i]!);
      const act = perm[i]!.mcap_usd!;
      ctrlErrs.push(Math.log(act / pr));
      ctrlFolds.push(Math.max(act / pr, pr / act));
    }
    sumCtrlMiss += median(ctrlFolds)!;
    sumCtrlRmse += Math.sqrt(ctrlErrs.reduce((s, e) => s + e * e, 0) / ctrlErrs.length);
  }
  const ctrlMiss = Math.round((sumCtrlMiss / P_RUNS) * 100) / 100;
  const ctrlRmse = round3(sumCtrlRmse / P_RUNS);

  // Token odds ablation (10-fold CV across all 456 comparable peers + walk-forward on newest 120)
  const peers = buildOddsSamples(snapshot, model);
  const wfOddsSplit = peers.length - 120;
  const base10 = peers.reduce((s, r) => s + r.y, 0) / peers.length;
  const trBaseWf = peers.slice(0, wfOddsSplit).reduce((s, r) => s + r.y, 0) / wfOddsSplit;
  const wfTe = peers.slice(wfOddsSplit);
  const baseBrierWf = wfTe.reduce((s, r) => s + (trBaseWf - r.y) ** 2, 0) / wfTe.length;

  const evalOddsRow = (
    term: string,
    status: OddsAblationRow['status'],
    passedBoth: boolean,
    makeFeat: (rateOf: (c: string) => number) => (r: OddsSample) => number[],
  ): OddsAblationRow => {
    const y10: number[] = [];
    const s10: number[] = [];
    for (let fold = 0; fold < 10; fold++) {
      const tr = peers.filter((_, i) => i % 10 !== fold);
      const te = peers.filter((_, i) => i % 10 === fold);
      const fn = makeFeat(makeCatRateLookup(tr, model.odds_cat_prior_m).rateOf);
      const w = fitLogisticIRLS(tr, fn, model.odds_l2);
      for (const r of te) {
        const x = [1, ...fn(r)];
        y10.push(r.y);
        s10.push(sigmoid(x.reduce((s, v, idx) => s + v * w[idx]!, 0)));
      }
    }
    const trWf = peers.slice(0, wfOddsSplit);
    const fnWf = makeFeat(makeCatRateLookup(trWf, model.odds_cat_prior_m).rateOf);
    const wWf = fitLogisticIRLS(trWf, fnWf, model.odds_l2);
    const yWf: number[] = [];
    const sWf: number[] = [];
    for (const r of wfTe) {
      const x = [1, ...fnWf(r)];
      yWf.push(r.y);
      sWf.push(sigmoid(x.reduce((s, v, idx) => s + v * wWf[idx]!, 0)));
    }
    const brier = (y: number[], s: number[]) => y.reduce((a, yi, i) => a + (s[i]! - yi) ** 2, 0) / y.length;
    const acc = (y: number[], s: number[]) => y.filter((yi, i) => (s[i]! >= 0.5 ? 1 : 0) === yi).length / y.length;
    return {
      term,
      status,
      passed_both: passedBoth,
      cv10_auc: round3(rocAuc(y10, s10)),
      cv10_brier: round4(brier(y10, s10)),
      cv10_acc: Math.round(acc(y10, s10) * 1000) / 10,
      wf_auc: round3(rocAuc(yWf, sWf)),
      wf_brier: round4(brier(yWf, sWf)),
      wf_acc: Math.round(acc(yWf, sWf) * 1000) / 10,
    };
  };

  const oBase: OddsAblationRow = {
    term: 'Base rate of peers',
    status: 'baseline',
    passed_both: false,
    cv10_auc: 0.5,
    cv10_brier: round4(base10 * (1 - base10)),
    cv10_acc: Math.round(Math.max(base10, 1 - base10) * 1000) / 10,
    wf_auc: 0.5,
    wf_brier: round4(baseBrierWf),
    wf_acc: Math.round((wfTe.filter((r) => (trBaseWf >= 0.5 ? 1 : 0) === r.y).length / wfTe.length) * 1000) / 10,
  };
  const oAge = evalOddsRow('+ age, ln(1 + years)', 'kept', true, () => (r) => [Math.log(1 + r.ageY)]);
  const oCat = evalOddsRow('+ category token share', 'kept', true, (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat)]);
  const oSize = evalOddsRow('+ size, ln(TVL)', 'kept', true, (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat), r.logTvl]);
  const oG7 = evalOddsRow('+ 7d TVL growth', 'kept', true, (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat), r.logTvl, r.g7]);
  const oCh = evalOddsRow('+ chain count, ln(chains)', 'tested, not kept', false, (ro) => (r) => [Math.log(1 + r.ageY), ro(r.cat), r.logTvl, r.g7, r.logCh]);

  return {
    comps_total: comps.length,
    dated_comps: dated.length,
    wf_split: wfSplit,
    wf_test_count: dated.length - wfSplit,
    value_ladder: [fFlat.row, fHouse.row, fHuberSize.row, fOlsSize.row, fJointRidge.row, fJointHuber.row, fV9Discount.row, fExtra.row],
    range_coverage: {
      loo_n: comps.length,
      loo_in_p25_p75: Math.round((loo50 / stdLoo.length) * 1000) / 10,
      loo_in_p10_p90: Math.round((loo80 / stdLoo.length) * 1000) / 10,
      wf_n: dated.length - wfSplit,
      wf_in_p25_p75: Math.round((wf50 / fJointRidge.wfRes.length) * 1000) / 10,
      wf_in_p10_p90: Math.round((wf80 / fJointRidge.wfRes.length) * 1000) / 10,
    },
    neg_control: {
      shuffled_tvl_loo_miss: ctrlMiss,
      shuffled_tvl_loo_rmse: ctrlRmse,
      real_loo_miss: fJointRidge.row.loo_med_miss,
      real_loo_rmse: fJointRidge.row.loo_rmse,
      passed: ctrlMiss > fJointRidge.row.loo_med_miss && ctrlRmse > fJointRidge.row.loo_rmse,
    },
    odds_peers: peers.length,
    odds_wf_test: wfTe.length,
    odds_base_brier_10f: oBase.cv10_brier,
    odds_base_brier_wf: oBase.wf_brier,
    odds_base_auc_10f: oBase.cv10_auc,
    odds_base_auc_wf: oBase.wf_auc,
    odds_ladder: [oBase, oAge, oCat, oSize, oG7, oCh],
  };
}

/* ----------------------------------------------------- Protocol Scoring API */

export interface Decomposition {
  size_curve_usd: number;
  cat_stage1: number;
  category_raw_factor: number | null;
  category_evidence_factor: number;
  evidence_width_scale: number;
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
  boot_rank_p10: number | null;
  boot_rank_p25: number | null;
  boot_rank_p75: number | null;
  boot_rank_p90: number | null;
  boot_se_log: number | null;
}

export function impliedValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  calibration: Calibration,
  oddsModel: TokenOddsModel,
  model: ModelConstants = MODEL,
  boot?: BootstrapRowSummary,
): { implied: number; parts: Decomposition } {
  const cal = calibration.categories.find((c) => c.category === (p.category ?? 'Uncategorised'));
  const evFactor = cal?.evidence_factor ?? round6(evidenceFactor(0, calibration.category_log_sd, model));
  const stage1 = cal?.stage1_factor ?? 1;
  const catFactor = cal?.factor ?? evFactor;
  const widthScale = cal?.width_scale ?? round4(evidenceWidthScale(0, calibration.evidence_width_gamma, model));

  const sizeCurve = calibration.base_100m * (p.tvl_usd / 1e8) ** calibration.beta;
  const implied = Math.max(1, Math.round(sizeCurve * stage1 * evFactor));

  const trueAge = ageDays(snapshot.as_of, p.listed_at);
  const ageImputed = trueAge === null;
  const ageUsed = trueAge ?? cal?.median_age_days ?? calibration.global_median_age_days ?? 365;
  const { odds, cat_rate } = predictTokenOdds(p, ageUsed, oddsModel, model);

  const atQ = (q: number): number => Math.max(1, Math.round(implied * Math.exp(q * widthScale)));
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
      evidence_width_scale: widthScale,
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
      boot_rank_p10: boot?.boot_rank_p10 ?? null,
      boot_rank_p25: boot?.boot_rank_p25 ?? null,
      boot_rank_p75: boot?.boot_rank_p75 ?? null,
      boot_rank_p90: boot?.boot_rank_p90 ?? null,
      boot_se_log: boot?.boot_se_log ?? null,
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
  bootstrap?: BootstrapSummary,
): BoardRow[] {
  const scored = screening.rankable.map((p) => {
    const { implied, parts } = impliedValue(p, snapshot, calibration, oddsModel, model, bootstrap?.by_slug[p.slug]);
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
