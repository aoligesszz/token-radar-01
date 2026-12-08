// Screening pipeline for the token radar: the sealed snapshot in, an auditable
// classification of every protocol out. Every protocol lands in exactly one of
// three buckets — live-token, pre-token but excluded (with reason codes), or
// rankable — and the funnel counts are derived from the buckets, never typed in
// by hand, so the methodology page can re-state them and anyone can recount.
//
// The exclusion rules apply the exact house watchlist criteria (kit input
// README) uniformly to every pre-token protocol across all TVL tiers:
// a wrapped, staked, bridged, versioned, or exchange-prefixed product is
// accounted for in the excluded ("Never ranked / set aside") ledger rather
// than appearing on the launch radar.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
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
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why the snapshot is not one this entry can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape the entry scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Whether a protocol records no token at all: all three token fields null. Stricter than the
 *  watchlist's two-field reading, so a token DefiLlama half-recorded is never ranked as unlaunched. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories that are derivative or operational by construction: a bridge or a staking
 *  wrapper moves or re-wraps someone else's asset; a centralised exchange is not a launch. */
export const DERIVATIVE_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/**
 * The exact house version-marker rule: any name ending in a version token
 * (V1, v2, 2.0, etc.) is excluded from the pre-token launch board.
 */
export const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A first-version marker (V1, v1, 1.x), retained for audit reporting. */
export const FIRST_VERSIONED = /\s(V1(\.\d+)?|v1(\.\d+)?|1\.\d+)$/;

/** The release number a name's later-version marker carries (V12 -> 12, 2.0 -> 2), or null when it carries none. */
export function versionNumber(name: string): number | null {
  const m = VERSIONED.exec(name);
  if (m === null) return null;
  const digits = m[2] ?? m[4] ?? m[6];
  return digits === undefined ? null : Number.parseInt(digits, 10);
}

/** Whole-word wrapped/staked/staking only: a brand that merely contains the letters is not a wrapper. */
export const WRAPPER_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * A protocol's family inside the snapshot: the entries that share the first
 * segment of its slug (aera-v2 and aera-v3; bucket-cdp and bucket-protocol-v2).
 * The version and wrapper rules read a protocol's family, never its name
 * alone, so the grouping is a slug fact, not a judgement about brands.
 */
export function familyKey(slug: string): string {
  return slug.split('-')[0]!.toLowerCase();
}

/** A name's stem: its first token, split on whitespace or a dot, letters and digits only, lowercased ("WEMIX.FI" -> "wemix"). */
function nameStem(name: string): string {
  return (name.trim().split(/[\s.]+/)[0] ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** A chain's name reduced the same way as a name stem, for the comparison in the wrapper rule. */
function chainStem(chain: string): string {
  return chain.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Exchange names a product may not begin with: that product is the exchange's, not its own launch. */
export const EXCHANGE_PREFIXES: readonly string[] = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** The machine-readable reason codes a pre-token protocol can be excluded under. */
export type ExclusionReason = 'derivative-category' | 'versioned-name' | 'wrapped-staked-name' | 'exchange-prefix';

/** The snapshot context the family-reading rules need: every protocol grouped by family key. */
export interface ScreeningContext {
  families: Map<string, SnapshotProtocol[]>;
}

/** Group a snapshot's protocols by family key, in snapshot order inside each family. */
export function buildContext(snapshot: Snapshot): ScreeningContext {
  const families = new Map<string, SnapshotProtocol[]>();
  for (const p of snapshot.protocols) {
    const key = familyKey(p.slug);
    const list = families.get(key) ?? [];
    list.push(p);
    families.set(key, list);
  }
  return { families };
}

/**
 * Every exclusion rule that fires on one pre-token protocol, in rule order.
 * Empty means rankable. Matches the exact house watchlist screening rules
 * across all TVL sizes.
 */
export function exclusionReasons(p: SnapshotProtocol, _ctx?: ScreeningContext): ExclusionReason[] {
  const reasons: ExclusionReason[] = [];
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) reasons.push('derivative-category');
  if (VERSIONED.test(p.name)) reasons.push('versioned-name');
  if (WRAPPER_WORD.test(p.name)) reasons.push('wrapped-staked-name');
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) reasons.push('exchange-prefix');
  return reasons;
}

/** Map each rankable protocol slug to any live-token protocol slugs sharing its first slug segment. */
export function liveSiblingSlugs(snapshot: Snapshot): Map<string, string[]> {
  const liveByFamily = new Map<string, string[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    const key = familyKey(p.slug);
    const list = liveByFamily.get(key) ?? [];
    list.push(p.slug);
    liveByFamily.set(key, list);
  }
  const out = new Map<string, string[]>();
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const sibs = liveByFamily.get(familyKey(p.slug));
    if (sibs && sibs.length > 0) out.set(p.slug, [...sibs].sort());
  }
  return out;
}

/**
 * Whether a live-token protocol may stand as a calibration comparable: the
 * same four rules the screening applies, read literally, as the second
 * review required — a comparable pool drawn from a different universe than
 * the board it prices would contaminate every multiple. The family
 * refinements do not apply here: a trading protocol under a later-version
 * name is a redeployment of a launched protocol whatever its family looks
 * like, and a trading wrapped product is a wrapper by construction.
 */
export function isComparable(p: SnapshotProtocol): boolean {
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPER_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** One excluded pre-token protocol and every rule that fired on it. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reasons: ExclusionReason[];
}

/** The funnel, counted from the buckets themselves. */
export interface Funnel {
  total: number;
  live_token: number;
  pre_token: number;
  excluded: number;
  exclusion_rule_hits: Record<ExclusionReason, number>;
  rankable: number;
  rankable_at_floor: number;
  rankable_early: number;
  watchlist_size: number;
  watchlist_covered: number;
}

/** The whole classification: rankable protocols, excluded rows with reasons, and the funnel. */
export interface Screening {
  rankable: SnapshotProtocol[];
  excluded: ExcludedRow[];
  live: SnapshotProtocol[];
  funnel: Funnel;
}

/** Classify every protocol in the snapshot. Input order is preserved inside each bucket. */
export function screen(snapshot: Snapshot): Screening {
  const ctx = buildContext(snapshot);
  const live: SnapshotProtocol[] = [];
  const rankable: SnapshotProtocol[] = [];
  const excluded: ExcludedRow[] = [];
  const hits: Record<ExclusionReason, number> = {
    'derivative-category': 0,
    'versioned-name': 0,
    'wrapped-staked-name': 0,
    'exchange-prefix': 0,
  };
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      live.push(p);
      continue;
    }
    const reasons = exclusionReasons(p, ctx);
    if (reasons.length === 0) {
      rankable.push(p);
    } else {
      for (const r of reasons) hits[r] += 1;
      excluded.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reasons });
    }
  }
  const rankableSlugs = new Set(rankable.map((p) => p.slug));
  const funnel: Funnel = {
    total: snapshot.protocols.length,
    live_token: live.length,
    pre_token: rankable.length + excluded.length,
    excluded: excluded.length,
    exclusion_rule_hits: hits,
    rankable: rankable.length,
    rankable_at_floor: rankable.filter((p) => p.tvl_usd >= snapshot.floor_usd).length,
    rankable_early: rankable.filter((p) => p.tvl_usd < snapshot.floor_usd).length,
    watchlist_size: snapshot.watchlist.length,
    watchlist_covered: snapshot.watchlist.filter((s) => rankableSlugs.has(s)).length,
  };
  return { rankable, excluded, live, funnel };
}
