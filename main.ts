// Token radar (radar-3): the sealed snapshot in, a ranked board of pre-token
// protocols out, every number derived from the snapshot itself.
//
// The program reads /input/snapshot.json (or --input <file|dir>), screens every
// protocol through lib/screening.ts (live-token apart, derivative and wrapped
// products excluded with reason codes), calibrates the radar-3 model in
// lib/model.ts against the snapshot's own live-token protocols, scores the
// rankable set, and writes /output/board.json plus the dashboard's data.js.
// It then copies this repository's dashboard/ and screenshots/ into the output
// and writes dossier.json last with the vendored make.fun library, byte for
// byte as the scorer rebuilds it. The gate's checks run here first
// (boardIssue), so a board the gate would refuse never leaves this program.
//
// Run it twice and the outputs are identical: no clock, no randomness, ages
// counted from the snapshot's own as_of, every sort keyed down to the slug.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIRST_VERSIONED, isComparable, parseSnapshot, screen, VERSIONED, WRAPPER_WORD, type SnapshotProtocol } from './lib/screening.ts';
import { boardIssue, buildBoard, calibrate, impliedValue, MODEL, MODEL_VERSION, softWinsor, type ModelConstants } from './lib/model.ts';
import { farmSteps } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the dossier, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const reports = arg('reports', '');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const screening = screen(snapshot);
const calibration = calibrate(snapshot, MODEL);
const board = buildBoard(snapshot, screening, calibration, MODEL);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

const watchlist = new Set(snapshot.watchlist);
const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));

/** The board's top 20 under a patched model: the sensitivity record's raw material. */
function topSlugs(model: ModelConstants): string[] {
  const cal = calibrate(snapshot, model);
  return screening.rankable
    .map((p) => ({ slug: p.slug, v: impliedValue(p, snapshot, cal, model).implied }))
    .sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : 1))
    .slice(0, 20)
    .map((r) => r.slug);
}

/**
 * How far the top 20 moves under joint perturbation, measured, not asserted:
 * the growth, maturity and breadth weights are each set to 80%, 100% and
 * 120% of their model values in every combination (27 settings, the model's
 * own among them), the board is re-ranked under each, and the weakest
 * top-20 overlap and the largest single move across all 27 are reported,
 * with the setting that produced the weakest overlap named.
 */
function sensitivity(): { combos: number; min_overlap: number; max_move: number; worst: string | null } {
  const base = topSlugs(MODEL);
  const scales = [0.8, 1, 1.2];
  const label = (s: number): string => (s === 1 ? 'base' : s < 1 ? '−20%' : '+20%');
  let combos = 0;
  let minOverlap = base.length;
  let maxMove = 0;
  let worst: string | null = null;
  for (const g of scales) {
    for (const m of scales) {
      for (const b of scales) {
        combos += 1;
        const t = topSlugs({
          ...MODEL,
          growth_weight: MODEL.growth_weight * g,
          maturity_range: MODEL.maturity_range * m,
          breadth_weight: MODEL.breadth_weight * b,
        });
        const overlap = t.filter((s) => base.includes(s)).length;
        if (overlap < minOverlap) {
          minOverlap = overlap;
          worst = `growth ${label(g)}, maturity ${label(m)}, breadth ${label(b)}`;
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

/**
 * The universe gap, quantified: the rankable protocols at or above the floor
 * that the official watchlist does not name (its parent-protocol field is not
 * in the snapshot, so the gap cannot be closed from the data), where they
 * land on this board, and which watchlist protocols would enter the top 20
 * if those extra protocols were not ranked.
 */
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

/**
 * The exclusion audit's mechanical record, recomputed from the snapshot on
 * every run (the reading behind it is recorded in build/exclusion-audit.md):
 * every excluded protocol was examined against the rule that fired on it,
 * and every admission the refined rules make is counted here from the
 * board itself — first-version names, orphan versioned names whose family
 * the snapshot does not otherwise carry, and wrapper-word names with
 * nothing already trading behind them.
 */
function exclusionAudit(): {
  examined: number;
  admitted_first_version: number;
  admitted_orphan_versioned: number;
  admitted_wrapper_word: number;
  versioned_fired: number;
  versioned_still_excluded: number;
  versioned_with_base: number;
  versioned_superseded: number;
  exchange_sole_reason: number;
  wrapper_sole_reason: number;
} {
  const admittedFirst = screening.rankable.filter((p) => FIRST_VERSIONED.test(p.name));
  const admittedOrphan = screening.rankable.filter((p) => VERSIONED.test(p.name));
  const admittedWrapper = screening.rankable.filter((p) => WRAPPER_WORD.test(p.name));
  const versioned = screening.excluded.filter((e) => e.reasons.includes('versioned-name'));
  const rankableSlugs = new Set(screening.rankable.map((p) => p.slug));
  const fam = (slug: string): string => slug.split('-')[0]!.toLowerCase();
  // An excluded versioned name is accounted for in exactly one of two ways:
  // its family carries a base entry the name would duplicate, or a newer
  // version of its family is the one on the board.
  let withBase = 0;
  let superseded = 0;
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

/** The comparable the soft-winsor band exists for: the screened comparable priced furthest beyond its own TVL, with the adjusted ratio the model actually used for it. */
function winsorExample(): { name: string; tvl_usd: number; mcap_usd: number; ratio: number; adjusted: number } | null {
  let best: { name: string; tvl_usd: number; mcap_usd: number; ratio: number; adjusted: number } | null = null;
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0 || !isComparable(p)) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (best === null || ratio > best.ratio) {
      best = {
        name: p.name,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd,
        ratio: Math.round(ratio * 10) / 10,
        adjusted: Math.round(softWinsor(ratio, calibration.winsor_lo, calibration.winsor_hi) * 100) / 100,
      };
    }
  }
  return best;
}

/** The strongest live comparables of each ranked category: name, size and the raw multiple they trade at. */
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

/** The reference strip: the calibration pool itself, largest first — the same screened comparables the multiples are measured from, nothing the rules reject. */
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

const radar = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model: MODEL,
  model_version: MODEL_VERSION,
  funnel: screening.funnel,
  calibration: {
    global_comps: calibration.global_comps,
    global_median: calibration.global_median,
    global_median_age_days: calibration.global_median_age_days,
    winsor_lo: calibration.winsor_lo,
    winsor_hi: calibration.winsor_hi,
    band_lo: calibration.band_lo,
    band_hi: calibration.band_hi,
    categories: calibration.categories,
  },
  winsor_example: winsorExample(),
  sensitivity: sensitivity(),
  universe: universe(),
  audit: exclusionAudit(),
  comps: compsByCategory(),
  rows: board.map((r) => {
    const p = bySlug.get(r.slug)!;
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
      farm: farmSteps(p, r.model.age_days),
    };
  }),
  excluded: screening.excluded,
  live: liveReference,
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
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
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

if (reports !== '') {
  mkdirSync(reports, { recursive: true });
  writeFileSync(join(reports, 'funnel.json'), `${JSON.stringify(screening.funnel, null, 2)}\n`);
  writeFileSync(join(reports, 'calibration.json'), `${JSON.stringify(calibration, null, 2)}\n`);
  writeFileSync(join(reports, 'excluded.json'), `${JSON.stringify(screening.excluded, null, 2)}\n`);
  writeFileSync(join(reports, 'exclusion-audit.json'), `${JSON.stringify(exclusionAudit(), null, 2)}\n`);
}

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols (${screening.funnel.live_token} live, ${screening.funnel.pre_token} pre-token), ` +
    `${screening.funnel.excluded} excluded, ${board.length} rows ranked (${screening.funnel.watchlist_covered}/${screening.funnel.watchlist_size} watchlist covered)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, dashboard and ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
