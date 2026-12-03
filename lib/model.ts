// The radar-3 valuation model: what a pre-token protocol's launch would be
// worth, derived only from figures inside the sealed snapshot.
//
//   implied = TVL x category_multiple x growth_factor x maturity_factor x breadth_factor
//
// The one number the house model guesses — a flat 0.25 multiple for every
// category — is the one this model measures. Each category's multiple starts
// from the median market-cap/TVL of that category's own live-token protocols,
// but the per-category samples are small (some as small as one) and a raw
// median of two is a coin toss, so the guardrails keep thin evidence from
// pricing the board. The comparable pool itself is screened by the same
// rules as the board (lib/screening.ts, isComparable): a bridge, an
// exchange or a wrapped product is no more a comparable for a launch than
// it is a launch candidate, and leaving 36 of them in the pool priced the
// whole board off a different universe than the one being ranked. First,
// every comparable's ratio is soft-winsorised on its own, before any median
// is taken: ratios outside the pooled 10th–90th percentile band are pulled
// smoothly toward the band's edge — never clipped onto it — so an extreme
// comparable (the snapshot holds one priced at 400x its recorded TVL) still
// counts, still in order, but cannot dominate. Second, shrinkage toward the
// global median happens in log space with a sample weight of n/(n+9) and
// the log-deviation itself capped: that cap, measured from the global
// centre, is the only bound on a category's multiple. (An earlier version
// also kept the result within 5x of the category's own median; when the
// own median is itself the outlier — two staking comparables whose
// recorded TVL is validator stake they intermediate, priced at 0.003x —
// that bound, not the data, set the price, and a $65M watchlist protocol
// landed near the bottom of the board. The bound is gone.) And that is the whole of the guardrails: the multiple a category is
// priced at is its shrunk base itself, with no further discount for thin
// evidence. Shrinkage already is the evidence mechanism — the fewer
// comparables a category has, the harder its own figure is pulled toward
// the global centre, and a category with one comparable or none has no
// figure of its own in the price at all: it takes the global median
// itself. (An earlier version multiplied every category's multiple by
// an evidence discount on top of the shrinkage — a floor of one half,
// earned back as the sample grew. That charged the same uncertainty
// twice, once in the pull toward the centre and once in the discount,
// and systematically underpriced every thin-evidence category by the
// product of the two; the discount is gone.) What thin evidence costs a
// row now is not a lower point estimate but a wider admission of
// uncertainty: every row priced off a category with one comparable or
// none still carries a plausible range (the interquartile band of the
// measured categories' multiples, applied to the same TVL and factors)
// and an evidence tier, instead of pretending to a precise figure.
// Every other factor keeps the shape the brief names — 7-day growth, age
// without a token, chain breadth — with its constant stated here and restated
// on the methodology view, and every board row carries its full decomposition
// so any reader can recompute its implied value from the snapshot alone.
//
// What the model never does: score the probability of a launch (the brief
// forbids it), special-case a protocol by name, or read anything outside the
// snapshot.

import { isComparable, screen, type Screening, type Snapshot, type SnapshotProtocol } from './screening.ts';
import { farmSteps, stepText } from './farm.ts';

/** The model's version label: the dashboard names it and the board rows carry it. */
export const MODEL_VERSION = 'radar-3.0';

/** radar-3's constants, as the methodology view states them. */
export interface ModelConstants {
  /** Sample-weight denominator for log-space shrinkage: a category's own evidence weighs n/(n+shrink_k). */
  shrink_k: number;
  /** Comparable ratios are soft-winsorised into the pooled band between these two percentiles. */
  winsor_lo_p: number;
  winsor_hi_p: number;
  /** A category's evidence may move its log-multiple at most ln(deviation_cap) from the global centre, before sample weighting. */
  deviation_cap: number;
  /** The plausible-range band for rows whose category multiple rests on thin evidence (one comparable or none): these percentiles of the measured categories' multiples. */
  band_lo_p: number;
  band_hi_p: number;
  /** How much of the clamped 7-day change moves the value, per 100 per cent. */
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  /** Maturity runs from maturity_floor (listed today) to floor + range (at maturity_days). */
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  /** Breadth: this much per doubling of the chain count, capped; a single chain scores exactly 1. */
  breadth_weight: number;
  breadth_cap: number;
}

export const MODEL: ModelConstants = {
  shrink_k: 9,
  winsor_lo_p: 0.1,
  winsor_hi_p: 0.9,
  deviation_cap: 4,
  band_lo_p: 0.25,
  band_hi_p: 0.75,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  breadth_weight: 0.04,
  breadth_cap: 1.12,
};

const DAY_MS = 86_400_000;

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when the date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list, or null. Sorts a copy; the input is untouched. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** How much evidence stands behind a category's multiple, named on the board and the methodology view. */
export type CategoryConfidence = 'no-comps' | 'low' | 'thin' | 'measured';

/** The confidence tier for a comparable count: none, a single observation, a few, or a real sample. */
export function confidenceFor(comps: number): CategoryConfidence {
  if (comps <= 0) return 'no-comps';
  if (comps === 1) return 'low';
  if (comps < MEASURED_MIN_COMPS) return 'thin';
  return 'measured';
}

/** The comparable count at or above which a category's multiple counts as measured (a real sample, not a hint). */
export const MEASURED_MIN_COMPS = 5;

/** One category's calibration: how many live comparables, their adjusted median, and the guarded multiple used. */
export interface CategoryCalibration {
  category: string;
  comps: number;
  raw_median: number | null;
  /** The shrunk category median, or the global median itself when the category has one comparable or none. The multiple used is this base itself — there is no evidence discount. */
  base_multiple: number;
  multiple: number;
  confidence: CategoryConfidence;
  /** Median known age in days of the category's protocols, for age imputation; null when none is known. */
  median_age_days: number | null;
}

/** Everything the model measured from the snapshot before scoring a single row. */
export interface Calibration {
  global_comps: number;
  global_median: number;
  global_median_age_days: number | null;
  /** The pooled-percentile band every comparable ratio was soft-winsorised into: its lower and upper edges. */
  winsor_lo: number;
  winsor_hi: number;
  /** The plausible-range band for thin-evidence rows: the interquartile range of the measured categories' multiples. */
  band_lo: number;
  band_hi: number;
  categories: CategoryCalibration[];
}

/** The nearest-rank percentile of a non-empty list: the value at or below which `p` of it falls. */
export function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((x, y) => x - y);
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[rank - 1]!;
}

/**
 * Soft-winsorise one comparable ratio against the pooled band [lo, hi].
 * Inside the band the ratio stands as measured. Beyond an edge it keeps
 * moving in the same direction but with diminishing effect, approaching
 * twice the edge at most: strictly increasing, so two different ratios never
 * land on the same adjusted value and no category median is ever a copy of
 * another's by construction.
 */
export function softWinsor(ratio: number, lo: number, hi: number): number {
  if (ratio > hi) return (hi * 2 * ratio) / (ratio + hi);
  if (ratio < lo) return (lo * 2 * ratio) / (ratio + lo);
  return ratio;
}

/**
 * One category's multiple from its adjusted median: the shrunk base,
 * taken as the price itself. With at least two comparables the
 * category's own median is shrunk toward the global median in log space
 * (sample weight n/(n+k), the log-deviation itself capped at
 * ln(deviation_cap)) — the cap, measured from the global centre, is the
 * only bound on it, so a category whose own median is an artifact of
 * mis-recorded TVL is tempered toward the centre, never chained to the
 * artifact. With one comparable or none the category takes the global
 * median itself: a single observation is not allowed to move the price
 * at all. Nothing is multiplied in afterwards — an earlier version
 * applied an evidence discount on top of this shrinkage, which charged
 * the same uncertainty twice; radar-3 removes it, and thin evidence is
 * priced by the pull toward the centre alone, with the row's plausible
 * range and evidence tier carrying the rest of the admission.
 */
export function baseMultiple(rawMedian: number | null, comps: number, globalMedian: number, model: ModelConstants): number {
  if (rawMedian === null || comps <= 1) return globalMedian;
  const maxDev = Math.log(model.deviation_cap);
  const dev = Math.min(maxDev, Math.max(-maxDev, Math.log(rawMedian / globalMedian)));
  const weight = comps / (comps + model.shrink_k);
  return globalMedian * Math.exp(weight * dev);
}

/**
 * Measure the calibration from the snapshot's live-token protocols: those with
 * a recorded market cap above zero and a positive TVL are the comparables,
 * provided they pass the same screening rules as the board (isComparable) —
 * the pool the multiples are measured from is the ranked universe's own
 * trading half, not a wider one. A protocol that has a token but no recorded
 * market cap (272 of the 416) proves a launch happened but prices nothing,
 * so it calibrates no multiple; it still counts for its category's median
 * age, where only the listing date matters.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const agesByCategory = new Map<string, number[]>();
  const rawByCategory = new Map<string, number[]>();
  const allRaw: number[] = [];
  const allAges: number[] = [];
  for (const p of snapshot.protocols) {
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age !== null) {
      allAges.push(age);
      const list = agesByCategory.get(p.category ?? 'Uncategorised') ?? [];
      list.push(age);
      agesByCategory.set(p.category ?? 'Uncategorised', list);
    }
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && isComparable(p)) {
      const ratio = p.mcap_usd / p.tvl_usd;
      allRaw.push(ratio);
      const list = rawByCategory.get(p.category ?? 'Uncategorised') ?? [];
      list.push(ratio);
      rawByCategory.set(p.category ?? 'Uncategorised', list);
    }
  }
  if (allRaw.length === 0) throw new Error('radar-3: the snapshot holds no live protocol with a market cap to calibrate against');
  // Soft-winsorise every comparable on its own, before any median is taken:
  // one comparable whose token trades far beyond its on-chain TVL (a card
  // business recorded at a sliver of itself) must not set a whole category's
  // price, and clipping medians after the fact would force unrelated
  // categories onto one identical number. The band edges are pooled
  // percentiles of the same figures, so they are measured, not chosen.
  const lo = percentile(allRaw, model.winsor_lo_p);
  const hi = percentile(allRaw, model.winsor_hi_p);
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const [name, list] of rawByCategory) {
    const adjusted = list.map((r) => softWinsor(r, lo, hi));
    ratiosByCategory.set(name, adjusted);
    allRatios.push(...adjusted);
  }
  const globalMedian = median(allRatios)!;
  const categoryNames = new Set<string>();
  for (const p of snapshot.protocols) categoryNames.add(p.category ?? 'Uncategorised');
  const categories: CategoryCalibration[] = [...categoryNames].sort().map((name) => {
    const ratios = ratiosByCategory.get(name) ?? [];
    const raw = median(ratios);
    const base = baseMultiple(raw, ratios.length, globalMedian, model);
    return {
      category: name,
      comps: ratios.length,
      raw_median: raw === null ? null : round6(raw),
      base_multiple: round6(base),
      multiple: round6(base),
      confidence: confidenceFor(ratios.length),
      median_age_days: median(agesByCategory.get(name) ?? []),
    };
  });
  // The plausible-range band for thin-evidence rows: the interquartile range
  // of the multiples of the categories that were actually measured, taken
  // from the same screened pool as every other figure — a band edge set by
  // an excluded category's multiple would price the range off the universe
  // the board rejects. It is a spread of real category prices, not a chosen
  // error bar; with fewer than two measured categories there is no spread
  // to read, so the band falls back to half and twice the global median.
  // The unmeasured price — the global median itself — sits inside this
  // band on this snapshot, so a ranged row's point estimate sits inside
  // its own range; the bracketing is checked row by row in verification.
  const measuredMultiples = categories.filter((c) => c.comps >= MEASURED_MIN_COMPS).map((c) => c.multiple);
  const bandLo = measuredMultiples.length >= 2 ? percentile(measuredMultiples, model.band_lo_p) : globalMedian / 2;
  const bandHi = measuredMultiples.length >= 2 ? percentile(measuredMultiples, model.band_hi_p) : globalMedian * 2;
  return {
    global_comps: allRatios.length,
    global_median: round6(globalMedian),
    global_median_age_days: median(allAges),
    winsor_lo: round6(lo),
    winsor_hi: round6(hi),
    band_lo: round6(bandLo),
    band_hi: round6(bandHi),
    categories,
  };
}

/** The full decomposition of one protocol's implied value: every factor, as the detail view draws it. */
export interface Decomposition {
  category_multiple: number;
  category_multiple_raw: number | null;
  /** The category's shrunk base multiple — the multiple used is this base itself, undiscounted; the global median when the category has one comparable or none. */
  category_multiple_base: number;
  category_comps: number;
  /** Evidence tier behind the multiple: 'no-comps' rows are priced at the global median, flagged as such. */
  category_confidence: CategoryConfidence;
  global_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  growth_missing: boolean;
  maturity_multiplier: number;
  breadth_multiplier: number;
  age_days: number | null;
  age_imputed: boolean;
  /** The age the maturity factor was actually computed from: the true age, or the imputed median. */
  age_used_days: number;
  /**
   * The plausible range of the implied value when the category's evidence
   * is thin (one comparable or none): the same TVL and factors priced at
   * the calibration band's edges instead of the category's own multiple.
   * Null when the category has at least two comparables.
   */
  implied_low_usd: number | null;
  implied_high_usd: number | null;
}

/** One protocol scored: the implied value and the decomposition that produced it. */
export function impliedValue(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  calibration: Calibration,
  model: ModelConstants = MODEL,
): { implied: number; parts: Decomposition } {
  const cal = calibration.categories.find((c) => c.category === (p.category ?? 'Uncategorised'));
  const multiple = cal?.multiple ?? calibration.global_median;

  const growthMissing = p.change_7d === null;
  const growthPct = growthMissing ? 0 : Math.min(model.growth_cap, Math.max(model.growth_floor, p.change_7d!));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;

  const trueAge = ageDays(snapshot.as_of, p.listed_at);
  const ageImputed = trueAge === null;
  const age = trueAge ?? cal?.median_age_days ?? calibration.global_median_age_days ?? 365;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;

  const breadthMult = Math.min(model.breadth_cap, 1 + model.breadth_weight * Math.log2(Math.max(1, p.chains.length)));

  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * breadthMult));
  const unmeasured = (cal?.comps ?? 0) <= 1;
  const ranged = (bandMultiple: number): number =>
    Math.max(1, Math.round(p.tvl_usd * bandMultiple * growthMult * maturityMult * breadthMult));
  return {
    implied,
    parts: {
      category_multiple: multiple,
      category_multiple_raw: cal?.raw_median ?? null,
      category_multiple_base: cal?.base_multiple ?? calibration.global_median,
      category_comps: cal?.comps ?? 0,
      category_confidence: cal?.confidence ?? 'no-comps',
      global_multiple: calibration.global_median,
      growth_pct: growthPct,
      growth_multiplier: round4(growthMult),
      growth_missing: growthMissing,
      maturity_multiplier: round4(maturityMult),
      breadth_multiplier: round4(breadthMult),
      age_days: trueAge,
      age_imputed: ageImputed,
      age_used_days: age,
      implied_low_usd: unmeasured ? ranged(calibration.band_lo) : null,
      implied_high_usd: unmeasured ? ranged(calibration.band_hi) : null,
    },
  };
}

/** One row of board.json: the ranked board's row, in the gate's shape, with the radar-3 decomposition. */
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

/** The ranked board: every rankable protocol, strongest first, ranks 1..n, implied non-increasing. */
export function buildBoard(snapshot: Snapshot, screening: Screening, calibration: Calibration, model: ModelConstants = MODEL): BoardRow[] {
  const scored = screening.rankable.map((p) => {
    const { implied, parts } = impliedValue(p, snapshot, calibration, model);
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

/**
 * Why a board is not one the gate will take, or null. Mirrors the gate's own
 * checks (coverage, ranks, order, no single shared value, farm-step shape,
 * positive integer values) so a refusal is caught here, not at submission.
 */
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
