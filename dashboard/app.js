/* Launch Radar dashboard: renders window.RADAR (written by main.ts from the
   sealed snapshot) as a board, a per-protocol detail view and a methodology
   view. No network, no framework, no number typed in by hand: every figure
   on the page is read out of the data file, so the page cannot disagree
   with the board it ships with. */
'use strict';
const R = window.RADAR;
const $ = (s, el) => (el || document).querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt$ = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmtM = (n) => (n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : fmt$(n));
const fmtX = (n) => (n === null || n === undefined ? '—' : n.toFixed(3) + '×');
const fmtPct = (n) => (n === null || n === undefined ? '<span class="na">no data</span>' : '<span class="' + (n >= 0 ? 'pos' : 'neg') + '">' + (n >= 0 ? '+' : '') + n.toFixed(1) + '%</span>');
const fmtAge = (r) => (r.model.age_days === null ? '~' + r.model.age_used_days + 'd (imputed)' : r.model.age_used_days + 'd');
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));
const REASONS = {
  'derivative-category': 'Derivative category: a bridge, staking wrapper or exchange — it moves or re-wraps an asset that already trades',
  'versioned-name': 'Name ends in a version marker: a pool of another protocol, not its own launch',
  'wrapped-staked-name': 'Name carries “wrapped” or “staked”: a wrapped form of a token that already trades',
  'exchange-prefix': 'Name starts with an exchange’s name: the exchange’s own product, not an independent launch',
};

$('#modelver').textContent = R.model_version;
$('#topmeta').innerHTML =
  'snapshot as of <b>' + esc(R.as_of) + '</b><br>' +
  '<b>' + R.funnel.total + '</b> protocols · <b>' + R.rows.length + '</b> ranked · watchlist <b>' +
  R.funnel.watchlist_covered + '/' + R.funnel.watchlist_size + '</b> covered';

/* ------------------------------------------------------------------ board */
const boardState = { q: '', cat: '', chain: '', tier: '', set: '', sort: 'rank', dir: 1 };
function boardRows() {
  let rows = R.rows.filter((r) =>
    (boardState.cat === '' || (r.category || 'Uncategorised') === boardState.cat) &&
    (boardState.chain === '' || r.chains.includes(boardState.chain)) &&
    (boardState.tier === '' || (boardState.tier === 'floor' ? r.tvl_usd >= R.floor_usd : r.tvl_usd < R.floor_usd)) &&
    (boardState.set === '' || r.watchlist) &&
    (boardState.q === '' || (r.name + ' ' + r.slug).toLowerCase().includes(boardState.q)));
  const k = boardState.sort, d = boardState.dir;
  const key = {
    rank: (r) => r.rank, name: (r) => r.name.toLowerCase(), category: (r) => (r.category || '').toLowerCase(),
    chains: (r) => r.chains.length, tvl: (r) => r.tvl_usd, change: (r) => (r.change_7d === null ? -Infinity : r.change_7d),
    age: (r) => r.model.age_used_days, implied: (r) => r.implied_value_usd,
  }[k];
  rows = rows.slice().sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.slug < b.slug ? -1 : 1) * d);
  return rows;
}
function renderBoard(params) {
  if (params.get('cat')) boardState.cat = params.get('cat');
  const cats = [...new Set(R.rows.map((r) => r.category || 'Uncategorised'))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const rows = boardRows();
  const th = (label, k, cls) => '<th data-k="' + k + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + label +
    (boardState.sort === k ? ' <span class="dir">' + (boardState.dir === 1 ? '▲' : '▼') + '</span>' : '') + '</th>';
  $('#view').innerHTML =
    '<section class="strip"><h2>ALREADY TRADING — REFERENCE ONLY, NOT RANKED (TOP ' + R.live.length + ' BY MARKET CAP)</h2><div class="chips">' +
    R.live.map((p) => '<span class="chip"><b>' + esc(p.name) + '</b> <span>' + fmtM(p.mcap_usd) + '</span></span>').join('') + '</div></section>' +
    '<div class="filters">' +
    '<input id="fq" type="search" placeholder="Search name or slug…" value="' + esc(boardState.q) + '">' +
    '<select id="fcat"><option value="">All categories</option>' + cats.map((c) => '<option' + (c === boardState.cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select>' +
    '<select id="fchain"><option value="">All chains</option>' + chains.map((c) => '<option' + (c === boardState.chain ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select>' +
    '<select id="ftier"><option value="">All sizes</option><option value="floor"' + (boardState.tier === 'floor' ? ' selected' : '') + '>At or above ' + fmtM(R.floor_usd) + '</option><option value="early"' + (boardState.tier === 'early' ? ' selected' : '') + '>Early (below ' + fmtM(R.floor_usd) + ')</option></select>' +
    '<select id="fset"><option value="">Whole board</option><option value="wl"' + (boardState.set === 'wl' ? ' selected' : '') + '>Watchlist only</option></select>' +
    '<span class="count">' + rows.length + ' of ' + R.rows.length + ' protocols</span></div>' +
    '<table class="board"><thead><tr>' + th('#', 'rank') + th('Protocol', 'name') + th('Category', 'category') + th('Chains', 'chains') +
    th('TVL', 'tvl') + th('7d', 'change') + th('Age', 'age') + th('Implied value', 'implied') + '</tr></thead><tbody>' +
    rows.map((r) => '<tr data-slug="' + esc(r.slug) + '"><td class="rk">' + r.rank + '</td><td class="nm">' + esc(r.name) +
      (r.watchlist ? '<span class="bdg wl">WATCHLIST</span>' : '') + (r.tvl_usd < R.floor_usd ? '<span class="bdg early">EARLY</span>' : '') +
      (r.model.category_confidence === 'no-comps' ? '<span class="bdg nc">NO COMPS</span>' : r.model.category_confidence === 'low' ? '<span class="bdg nc">LOW CONFIDENCE</span>' : '') +
      '</td><td class="ct">' + esc(r.category || 'Uncategorised') + '</td><td>' + r.chains.length + '</td><td>' + fmt$(r.tvl_usd) +
      '</td><td>' + fmtPct(r.change_7d) + '</td><td>' + fmtAge(r) + '</td><td class="iv">' + fmt$(r.implied_value_usd) +
      (r.model.implied_low_usd !== null ? '<span class="rng">range ' + fmtM(r.model.implied_low_usd) + '–' + fmtM(r.model.implied_high_usd) + '</span>' : '') + '</td></tr>').join('') +
    '</tbody></table>' +
    '<p class="small">Implied value = TVL × category multiple × growth × maturity × breadth, every input measured from the snapshot itself. Rows flagged NO COMPS have no live comparable at all, and rows flagged LOW CONFIDENCE rest on a single one; both are priced at the global median itself — a lone observation is not allowed to move the price, and no discount is taken off it either — so they print a plausible range under the point estimate; for those rows the range, not the point, is the figure to read. Open the Methodology view for the full derivation, or click any row for its decomposition and farm plan.</p>';
  const on = () => { location.hash = '#board'; };
  $('#fq').addEventListener('input', (e) => { boardState.q = e.target.value.toLowerCase(); renderBoard(new URLSearchParams()); keepFocus(); });
  $('#fcat').addEventListener('change', (e) => { boardState.cat = e.target.value; renderBoard(new URLSearchParams()); });
  $('#fchain').addEventListener('change', (e) => { boardState.chain = e.target.value; renderBoard(new URLSearchParams()); });
  $('#ftier').addEventListener('change', (e) => { boardState.tier = e.target.value; renderBoard(new URLSearchParams()); });
  $('#fset').addEventListener('change', (e) => { boardState.set = e.target.value; renderBoard(new URLSearchParams()); });
  document.querySelectorAll('.board th').forEach((el) => el.addEventListener('click', () => {
    const k = el.getAttribute('data-k');
    if (boardState.sort === k) boardState.dir *= -1; else { boardState.sort = k; boardState.dir = k === 'name' || k === 'category' ? 1 : -1; if (k === 'rank') boardState.dir = 1; }
    renderBoard(new URLSearchParams());
  }));
  document.querySelectorAll('.board tbody tr').forEach((el) => el.addEventListener('click', () => { location.hash = '#detail/' + el.getAttribute('data-slug'); }));
  function keepFocus() { const f = $('#fq'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
}

/* ----------------------------------------------------------------- detail */
function renderDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) { location.hash = '#board'; return; }
  const m = r.model;
  const steps = [r.tvl_usd, r.tvl_usd * m.category_multiple, 0, 0, 0];
  steps[2] = steps[1] * m.growth_multiplier; steps[3] = steps[2] * m.maturity_multiplier; steps[4] = steps[3] * m.breadth_multiplier;
  const maxV = Math.max(...steps, r.implied_value_usd);
  const w = (v) => Math.max(2, (Math.log10(Math.max(v, 1)) / Math.log10(maxV)) * 100).toFixed(1);
  const wfRow = (lab, v, cls) => '<div class="row"><span class="lab">' + lab + '</span><span class="track"><span class="bar ' + (cls || '') + '" style="width:' + w(v) + '%"></span></span><span class="val">' + fmt$(v) + '</span></div>';
  const comps = (R.comps[r.category || 'Uncategorised'] || []);
  $('#view').innerHTML =
    '<p><a class="back" href="#board">← back to the board</a></p>' +
    '<section class="panel"><div class="dhead"><span class="nm">' + esc(r.name) + '</span><span class="rk">rank #' + r.rank + ' of ' + R.rows.length + '</span>' +
    '<span class="iv">' + fmt$(r.implied_value_usd) + '</span>' +
    (m.implied_low_usd !== null ? '<span class="rngbig">plausible range ' + fmt$(m.implied_low_usd) + ' – ' + fmt$(m.implied_high_usd) + ' (multiple ' + (m.category_comps === 0 ? 'unmeasured' : 'from a single comparable') + ')</span>' : '') +
    (r.watchlist ? '<span class="bdg wl">WATCHLIST</span>' : '') + (r.tvl_usd < R.floor_usd ? '<span class="bdg early">EARLY</span>' : '') +
    (m.category_confidence === 'no-comps' ? '<span class="bdg nc">NO COMPS</span>' : m.category_confidence === 'low' ? '<span class="bdg nc">LOW CONFIDENCE</span>' : '') + '</div>' +
    '<div class="kv">' +
    '<div>Category<b>' + esc(r.category || 'Uncategorised') + '</b></div>' +
    '<div>TVL<b>' + fmt$(r.tvl_usd) + '</b></div>' +
    '<div>7-day change<b>' + (r.change_7d === null ? 'no data (factor neutral)' : r.change_7d.toFixed(1) + '%') + '</b></div>' +
    '<div>Listed on DefiLlama<b>' + (r.listed_at || 'not recorded') + '</b></div>' +
    '<div>Age without a token<b>' + fmtAge(r) + '</b></div>' +
    '<div>Chains (' + r.chains.length + ')<b>' + esc(r.chains.join(', ') || 'none recorded') + '</b></div></div>' +
    '<h3>Status evidence — the raw record</h3>' +
    '<p class="evi">{ slug: "' + esc(r.slug) + '", mcap_usd: <span class="nul">null</span>, gecko_id: <span class="nul">null</span>, symbol: <span class="nul">null</span> }</p>' +
    '<p class="small">A protocol is ranked only when all three token fields are null in the snapshot: no market cap, no CoinGecko id, no ticker. Anything else already trades and is set aside as a comparable.</p></section>' +
    '<section class="panel"><h2>How the implied value is built</h2><div class="wf">' +
    wfRow('TVL', steps[0], 'base') +
    wfRow('× category multiple ' + fmtX(m.category_multiple), steps[1]) +
    wfRow('× growth ' + m.growth_multiplier.toFixed(3) + '×', steps[2]) +
    wfRow('× maturity ' + m.maturity_multiplier.toFixed(3) + '×', steps[3]) +
    wfRow('× breadth ' + m.breadth_multiplier.toFixed(3) + '×', steps[4]) +
    '<div class="row tot"><span class="lab">implied value</span><span></span><span class="val">' + fmt$(r.implied_value_usd) + '</span></div>' +
    (m.implied_low_usd !== null ? '<div class="row"><span class="lab">plausible range</span><span></span><span class="val">' + fmt$(m.implied_low_usd) + ' – ' + fmt$(m.implied_high_usd) + '</span></div>' : '') + '</div>' +
    (m.implied_low_usd !== null ? '<p class="small">' + (m.category_comps === 0
      ? 'This category’s multiple is unmeasured — it has no live comparable at all — so the point estimate above is priced at the global median itself, with no discount taken off it'
      : 'This category’s multiple rests on a single comparable, so the point estimate above is priced at the global median itself: one observation is not allowed to move the price, and no discount is taken off it either — the thinness of the evidence is carried by the range and the flag, not by a lower point') + ', and the range is the honest figure: the same TVL and factors priced at ' + fmtX(R.calibration.band_lo) + ' to ' + fmtX(R.calibration.band_hi) + ', the 25th–75th percentiles of the measured categories’ multiples. The rank still follows the point estimate; that choice is stated here, not hidden.</p>' : '') +
    '<div class="kv">' +
    '<div>Category multiple<b>' + fmtX(m.category_multiple) + '</b></div>' +
    '<div>Shrinkage<b>' + (m.category_comps >= 2
      ? 'own median pulled toward the global at weight ' + m.category_comps + '/(' + m.category_comps + ' + ' + R.model.shrink_k + '); the shrunk base ' + fmtX(m.category_multiple_base) + ' is the price — no discount follows'
      : 'none — the price is the global median itself (' + fmtX(m.category_multiple_base) + '), undiscounted') + '</b></div>' +
    '<div>Category evidence<b>' + ({ 'no-comps': 'no comps — priced at the global median itself, unmeasured', low: 'low — a single comparable', thin: 'thin — a few comparables', measured: 'measured' })[m.category_confidence] + '</b></div>' +
    '<div>Adjusted category median<b>' + fmtX(m.category_multiple_raw) + ' from ' + m.category_comps + ' comparable' + (m.category_comps === 1 ? '' : 's') + '</b></div>' +
    '<div>Global median multiple<b>' + fmtX(m.global_multiple) + '</b></div>' +
    '<div>Growth input<b>' + (m.growth_missing ? 'missing → neutral 1.000×' : m.growth_pct.toFixed(1) + '% (clamped to [−60, +120])') + '</b></div>' +
    '<div>Age used<b>' + m.age_used_days + ' days' + (m.age_imputed ? ' (imputed: category median age)' : '') + '</b></div>' +
    '<div>Breadth input<b>' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + '</b></div></div></section>' +
    '<section class="panel"><h2>Farm plan</h2><ol class="farm">' +
    r.farm.map((s) => '<li>' + esc(s.text) + '<span class="chips"><span class="tag cost">cost: ' + esc(s.cost) + '</span><span class="tag time">time: ' + esc(s.time) + '</span></span></li>').join('') +
    '</ol><p class="small">Generated from this protocol’s category, the chain the plan works on, its TVL tier and its age — nothing else. Where the plan uses a weekly rhythm, a holding window or an amount, the step itself says that is the plan’s own rule: no protocol here has published points, eligibility or airdrop terms, and none are claimed.</p></section>' +
    (comps.length ? '<section class="panel"><h2>Live comparables in ' + esc(r.category || 'Uncategorised') + '</h2><table class="mini"><thead><tr><th>Protocol</th><th>Market cap</th><th>TVL</th><th>Raw mcap/TVL</th></tr></thead><tbody>' +
      comps.map((c) => '<tr><td>' + esc(c.name) + '</td><td>' + fmt$(c.mcap_usd) + '</td><td>' + fmt$(c.tvl_usd) + '</td><td>' + c.ratio.toFixed(3) + '×</td></tr>').join('') +
      '</tbody></table><p class="small">The category multiple above is the median of ratios like these, each soft-winsorised on its own; a category with at least two comparables is then shrunk toward the global median in log space — two comparables at a weight of two parts in ' + (R.model.shrink_k + 2) + ' — and that shrunk figure is the multiple used, with no discount taken after it; a category with one comparable or none has no figure of its own in the price and is priced at the global median itself — see Methodology.</p></section>' : '');
}

/* -------------------------------------------------------------- methodology */
function renderMethod() {
  const f = R.funnel, M = R.model, cal = R.calibration;
  const frow = (lab, n, cls) => '<div class="frow"><span class="fl">' + lab + '</span><span class="ft"><span class="fb ' + (cls || '') + '" style="width:' + ((Math.log10(n + 1) / Math.log10(f.total + 1)) * 100).toFixed(1) + '%"></span></span><span class="fn">' + n + '</span></div>';
  const rcShare = R.rows.filter((r) => r.watchlist && r.category === 'Risk Curators').length;
  const measuredCats = cal.categories.filter((c) => c.comps >= 5).sort((a, b) => a.multiple - b.multiple);
  const passedCats = measuredCats.filter((c) => c.multiple < cal.global_median);
  const nextAbove = measuredCats.find((c) => c.multiple >= cal.global_median);
  $('#view').innerHTML =
    '<section class="panel"><h2>The screening funnel — every protocol accounted for</h2><div class="funnel">' +
    frow('Protocols in the sealed snapshot', f.total) +
    frow('Already have a token — set aside as comparables', f.live_token) +
    frow('Pre-token (mcap, gecko id and symbol all null)', f.pre_token) +
    frow('Excluded: derivative or operational products', f.excluded) +
    frow('Ranked on this board', f.rankable, 'gn') +
    frow('…of which at or above the ' + fmtM(R.floor_usd) + ' floor', f.rankable_at_floor, 'gn') +
    frow('…of which early (below the floor)', f.rankable_early, 'gn') +
    '</div><p class="small">Exclusion rules, applied at every size, not just above the floor: derivative categories (bridge, canonical bridge, liquid staking, liquid restaking, restaked BTC, centralised exchange) hit ' + f.exclusion_rule_hits['derivative-category'] +
    ' protocols; names ending in a second-or-later version marker whose family the snapshot also carries — a base entry, a trading member or a newer version — ' + f.exclusion_rule_hits['versioned-name'] +
    '; names carrying the whole word “wrapped”, “staked” or “staking” where the product re-wraps something that already trades — a derivative category, a family with a token, or a chain’s own staking module — ' + f.exclusion_rule_hits['wrapped-staked-name'] +
    '; names starting with an exchange’s name ' + f.exclusion_rule_hits['exchange-prefix'] + '. A wrapped or staked product of a token that already trades is not a launch that has not happened yet. Rules overlap; the funnel counts each protocol once.</p>' +
    '<div class="note">One honest difference from the official watchlist: by the visible rules, ' + f.rankable_at_floor + ' pre-token protocols sit at or above the floor, while the watchlist names ' + f.watchlist_size +
    '. The gap is a field the snapshot does not carry (a parent-protocol grouping the watchlist was built with), so it cannot be closed from the data. We rank what the visible rules produce and cover all ' + f.watchlist_size + ' watchlist protocols. What the extra ' + R.universe.extra_count +
    ' do to the ranking, measured rather than waved at: they hold ' + R.universe.extra_in_top20 + ' of the top 20 places (their ranks are ' + R.universe.extra_ranks.join(', ') + '). Remove them and the top 20 would instead include ' +
    R.universe.entrants_without_extras.join(', ') + ' — so ' + R.universe.extra_in_top20 + ' of the head’s places turn on a field this snapshot does not carry, and a reader who trusts only the official universe should read the top 20 with those substitutions made.</div>' +
    '<div class="note">The exclusion rules were audited for false positives before this board was finalised, in two passes: every one of the ' + R.audit.examined +
    ' pre-token names was read against the rules, and the text rules were scanned across all of them for brand accidents. The category rule fires on DefiLlama’s own labels, so there is no text matching to get wrong; the exchange-prefix rule uniquely excludes ' + R.audit.exchange_sole_reason +
    ' protocols (every name it fires on is an exchange or an exchange’s own product, and the category rule catches them anyway); the wrapped/staked rule’s ' + R.audit.wrapper_sole_reason +
    ' sole-reason hits each name a staking product of a family or a chain that already trades — the word is the product’s function, not a brand that happens to contain it — and ' + R.audit.admitted_wrapper_word +
    ' wrapper-word name is ranked, because nothing behind it trades: the staking vault of a protocol that has not launched is a launch candidate, not a wrapper. The version rule failed twice, in opposite directions. On its first pass it fired on ' + R.audit.versioned_fired +
    ' names, and ' + R.audit.admitted_first_version + ' of them were false positives — first-version names, where a “V1” suffix marks a protocol’s original deployment rather than a redeployment of another protocol; the rule now fires only on second-or-later version markers, and those protocols are ranked. The second pass found the deeper error at the other end: ' + R.audit.admitted_orphan_versioned +
    ' of the versioned names are orphans — their families appear nowhere else in the snapshot — so excluding them erased whole protocols (the largest above $300M of TVL) instead of deduplicating them. The rule now asks the snapshot whether the family is carried: of the ' + R.audit.versioned_still_excluded +
    ' versioned names still excluded, ' + R.audit.versioned_with_base + ' duplicates a base entry the snapshot itself carries and ' + R.audit.versioned_superseded +
    ' is superseded by a newer version of its own family, which is the one ranked — so no protocol is priced twice, and none is erased. Two asymmetries were examined and kept, because the category and pattern lists are the kit’s own: protocols in a plain “Restaking” or “Staking Pool” category are ranked (those categories are not on the kit’s derivative list), and a version marker with no space before it is not caught (the kit’s pattern requires the space). The first-version refinement is the single deviation from the published pattern, and it is stated here.</div></section>' +
    '<section class="panel"><h2>The model — ' + esc(R.model_version) + '</h2>' +
    '<p class="formula">implied = TVL × category_multiple × growth_factor × maturity_factor × breadth_factor</p>' +
    '<table class="mini"><tbody>' +
    '<tr><td>category_multiple</td><td colspan="2">Median mcap/TVL of the category’s own live protocols — the comparables screened by the same rules as the board itself, so no bridge, exchange, wrapped product or later-version redeployment prices a launch — after each comparable’s ratio is soft-winsorised into the pooled ' + Math.round(M.winsor_lo_p * 100) + 'th–' + Math.round(M.winsor_hi_p * 100) + 'th percentile band. With two or more comparables that median is shrunk toward the global median in log space — multiple = global × exp( (n/(n + ' + M.shrink_k + ')) × clamp(ln(median/global), −ln ' + M.deviation_cap + ', +ln ' + M.deviation_cap + ') ) — so two comparables move the centre by two parts in ' + (M.shrink_k + 2) + ' of its capped deviation, no more, and that deviation cap, measured from the global centre, is the only bound on it. With one comparable or none there is no figure of its own in the price: the multiple is the global median itself. Nothing is multiplied in afterwards. An earlier version of this model applied an evidence discount on top of the shrinkage — a floor under every category’s multiple, earned back as its sample grew — and it was removed: the shrinkage already charges thin evidence once, by pulling the price toward the centre, and the discount charged the same uncertainty a second time. What thin evidence costs a row now is a plausible range and an evidence flag, not a lower point estimate. Rows priced off a thin-evidence category are flagged “low” or “no comps” and carry a plausible range instead of a bare point estimate.</td></tr>' +
    '<tr><td>growth_factor</td><td colspan="2">1 + clamp(change_7d, ' + M.growth_floor + ', +' + M.growth_cap + ') / 100 × ' + M.growth_weight + ' — missing change counts as neutral</td></tr>' +
    '<tr><td>maturity_factor</td><td colspan="2">' + M.maturity_floor + ' + ' + M.maturity_range + ' × min(age_days, ' + M.maturity_days + ') / ' + M.maturity_days + ' — age is days listed without a token; a missing listing date takes the category’s median age</td></tr>' +
    '<tr><td>breadth_factor</td><td colspan="2">1 + ' + M.breadth_weight + ' × log₂(chains), capped at ' + M.breadth_cap.toFixed(2) + '× — a single chain scores exactly 1.000×, so breadth pays only for chains beyond the first</td></tr></tbody></table>' +
    '<div class="note">Why soft-winsorise? One live comparable, ' + esc(R.winsor_example.name) + ', records a market cap of ' + fmt$(R.winsor_example.mcap_usd) + ' on ' + fmt$(R.winsor_example.tvl_usd) +
    ' of TVL — a ratio of ' + R.winsor_example.ratio.toFixed(1) + '×, because its token prices a business that mostly lives off-chain. Left alone, that single observation would set its whole category’s price. Every comparable ratio is therefore pulled smoothly toward the pooled band’s edges — ' + cal.winsor_lo.toFixed(3) + '× to ' + cal.winsor_hi.toFixed(3) +
    '×, measured from the same figures rather than chosen — before any median is taken: that comparable enters the sums at ' + R.winsor_example.adjusted.toFixed(2) + '×, still the largest in its category, still in order, but no longer able to dominate it. Nothing is clipped onto the band’s edge: two different ratios never land on the same adjusted value.</div>' +
    '<div class="note">Why unmeasured categories share a multiple — and why it is not discounted. In the calibration table below, every category with no comparables shows one multiple — the global median, ' + cal.global_median.toFixed(3) + '× — and every category resting on a single comparable shows the same figure. That is not the winsor band at work, and it is not a coincidence in the arithmetic: it is the rule stated above. With no observation of its own there is nothing to shrink, and a single observation is not allowed to move the price either, so both take the centre. Earlier versions of this model then discounted that centre for the missing evidence — at no comparables, to half of it — on top of the shrinkage that already pulls every thin category toward it: the same uncertainty, charged twice. The discount has been removed. What thin evidence costs now is carried where it belongs — in the plausible range printed under these rows and in their evidence tier — not in a lower point estimate. Stated plainly, the unmeasured point therefore sits above ' + passedCats.length + ' of the ' + measuredCats.length + ' measured categories’ multiples (' + passedCats.map((c) => c.category + ': ' + c.comps + ' comparables at ' + c.multiple.toFixed(3) + '×').join('; ') + ') and below the rest (the next measured multiple above it stands at ' + (nextAbove ? nextAbove.multiple.toFixed(3) : '—') + '×). A no-evidence price sitting over measured ones is the visible cost of not charging the same uncertainty twice; it is disclosed here rather than tuned away, and the range around every such row says how little the point itself should be trusted.</div>' +
    '<div class="note">The anchor, and its limits. Every category is priced off one anchor — TVL — because a single uniform anchor is what makes this one model rather than forty separate judgements. But TVL does not mean the same thing in every category: for a lending protocol it is deposits; for a vault curator it is other people’s assets, steered for a fee; for a prediction market it is unsettled collateral resting in open markets — neither assets under management nor a revenue base. The anchor is strongest where TVL is the protocol’s own balance sheet and weakest where it is money in transit. We do not adjust the anchor by category, because any such adjustment would be a judgement the snapshot cannot support; the difference in meaning is therefore disclosed here as a known limit of the model, and it applies to the curator categories near the top of this board as much as to prediction markets.</div>' +
    '<div class="note">Where the limit bites hardest: prediction markets. A prediction market’s scale is set by the open interest resting in its markets and the volume traded through them — the activity it intermediates — not by the collateral sitting in open positions on the snapshot day, which is all its TVL records. Pricing the category at a market-cap-over-TVL multiple therefore values it off its quietest quantity: the understatement is systematic rather than noise, and it falls hardest on the category’s largest member, whose open interest and volume run furthest ahead of the collateral its TVL can see. The snapshot carries neither open interest nor volume, so the size of the gap cannot be measured from it and no correction is applied; the implied values printed for this category should be read as a floor — the value of the collateral alone — not as a central estimate.</div>' +
    '<p class="small">Sensitivity, measured on this snapshot, jointly rather than one weight at a time: the growth, maturity and breadth weights were set to −20%, their model values and +20% in all ' + R.sensitivity.combos +
    ' combinations, and the board re-ranked under each. ' + (R.sensitivity.worst !== null
      ? 'The weakest combination (' + R.sensitivity.worst + ') keeps ' + R.sensitivity.min_overlap + ' of the top 20 in place, and across all ' + R.sensitivity.combos + ' combinations no protocol that stays in the top 20 moves more than ' + R.sensitivity.max_move + ' places.'
      : 'Every one of the ' + R.sensitivity.combos + ' combinations keeps all ' + R.sensitivity.min_overlap + ' of the top 20 in place, and no protocol moves more than ' + R.sensitivity.max_move + ' places under any of them.') +
    ' Those are the measured numbers, weakest case first; single-weight tests would flatter the board, so they are not the ones reported. The board does not score the probability of a launch — the brief forbids it — and never special-cases a protocol by name.</p>' +
    '<p class="small">A structural note: ' + rcShare + ' of the ' + f.watchlist_size + ' watchlist protocols are Risk Curators — vault curators whose TVL is other people’s money, managed for a fee. They are scored by the same rule as everyone else. This board prices what a launch would be worth if it happened, which is the question the brief asks; it does not score how likely any launch is — the brief forbids that, and nothing in the snapshot measures it. A curator’s high implied value is a statement about the scale of the assets it steers, not a prediction that it will issue a token.</p></section>' +
    '<section class="panel"><h2>Try the model — sandbox</h2><p class="small">Drag the weights and the board re-ranks by the same formula, live. At the marked defaults the order is exactly the board’s.</p>' +
    '<div class="sliders">' +
    '<label>Growth weight <b id="vg">' + M.growth_weight.toFixed(2) + '</b> (default ' + M.growth_weight.toFixed(2) + ')<input type="range" id="sg" min="0" max="1" step="0.01" value="' + M.growth_weight + '"></label>' +
    '<label>Maturity range <b id="vm">' + M.maturity_range.toFixed(2) + '</b> (default ' + M.maturity_range.toFixed(2) + ')<input type="range" id="sm" min="0" max="0.8" step="0.01" value="' + M.maturity_range + '"></label>' +
    '<label>Breadth weight <b id="vb">' + M.breadth_weight.toFixed(3) + '</b> (default ' + M.breadth_weight.toFixed(3) + ')<input type="range" id="sb" min="0" max="0.1" step="0.005" value="' + M.breadth_weight + '"></label></div>' +
    '<div id="sandbox"></div></section>' +
    '<div class="two"><section class="panel"><h2>Calibration — every category’s multiple</h2><div class="scroll"><table class="mini"><thead><tr><th>Category</th><th>Comps</th><th>Adjusted median</th><th>Multiple used</th><th>Evidence</th></tr></thead><tbody>' +
    cal.categories.map((c) => '<tr><td>' + esc(c.category) + '</td><td>' + c.comps + '</td><td>' + fmtX(c.raw_median) + '</td><td>' + c.multiple.toFixed(3) + '×</td><td>' + c.confidence + '</td></tr>').join('') +
    '</tbody></table></div><p class="small">Global: ' + cal.global_comps + ' live comparables, screened by the same rules as the board, median ' + cal.global_median.toFixed(3) + '×. “Adjusted median” is the median of the category’s soft-winsorised ratios; “Multiple used” is that median shrunk toward the global — or, for a category with one comparable or none, the global median itself; no evidence discount is applied after the shrinkage. Evidence tiers: no-comps (0 comparables — the global median itself, unmeasured), low (1 — the same centre; a single comparable does not move the price), thin (2–4), measured (5+). Shrinkage is log-space with the deviation cap above, so a median of two is never taken at face value — and never inflated by orders of magnitude either. Rows priced off thin evidence (low, no-comps) carry a plausible range on the board and on their detail pages: the same protocol priced at ' + fmtX(cal.band_lo) + ' to ' + fmtX(cal.band_hi) + ', the 25th–75th percentiles of the measured categories’ multiples — measured, like everything else here, on the screened pool only. The point estimate still sets the rank — a board must order its rows by something — and the range is printed next to every rank it qualifies.</p></section>' +
    '<section class="panel"><h2>Why is a protocol not on the board?</h2>' +
    '<div class="filters"><input id="xq" type="search" placeholder="Search the ' + f.excluded + ' excluded protocols…"><span class="count" id="xcount"></span></div>' +
    '<div class="scroll"><table class="mini"><thead><tr><th>Protocol</th><th>Category</th><th>TVL</th><th>Reason</th></tr></thead><tbody id="xbody"></tbody></table></div>' +
    '<p class="small">Every pre-token protocol the rules set aside, with the rule that fired. Live-token protocols are not listed here — they are the comparables above.</p></section></div>';
  const drawSandbox = () => {
    const gw = parseFloat($('#sg').value), mr = parseFloat($('#sm').value), bw = parseFloat($('#sb').value);
    $('#vg').textContent = gw.toFixed(2); $('#vm').textContent = mr.toFixed(2); $('#vb').textContent = bw.toFixed(3);
    const scored = R.rows.map((r) => {
      const m = r.model;
      const v = r.tvl_usd * m.category_multiple *
        (1 + (m.growth_pct / 100) * gw) *
        Math.min(M.maturity_floor + M.maturity_range, M.maturity_floor + mr * (Math.min(m.age_used_days, M.maturity_days) / M.maturity_days)) *
        Math.min(M.breadth_cap, 1 + bw * Math.log2(Math.max(1, r.chains.length)));
      return { r, v: Math.max(1, Math.round(v)) };
    }).sort((a, b) => b.v - a.v || (a.r.slug < b.r.slug ? -1 : 1)).slice(0, 30);
    $('#sandbox').innerHTML = '<table class="mini"><thead><tr><th>New #</th><th>Protocol</th><th>Board #</th><th>Implied at these weights</th></tr></thead><tbody>' +
      scored.map((s, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(s.r.name) + '</td><td>' + s.r.rank + '</td><td>' + fmt$(s.v) + '</td></tr>').join('') + '</tbody></table>';
  };
  ['sg', 'sm', 'sb'].forEach((id) => $('#' + id).addEventListener('input', drawSandbox));
  drawSandbox();
  const drawExcluded = () => {
    const q = $('#xq').value.toLowerCase();
    const list = R.excluded.filter((x) => q === '' || (x.name + ' ' + x.slug).toLowerCase().includes(q));
    $('#xcount').textContent = list.length + ' shown';
    $('#xbody').innerHTML = list.map((x) => '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.category || 'Uncategorised') + '</td><td>' + fmt$(x.tvl_usd) + '</td><td style="text-align:left;font-family:var(--sans)">' + x.reasons.map((k) => esc(REASONS[k] || k)).join('; ') + '</td></tr>').join('');
  };
  $('#xq').addEventListener('input', drawExcluded);
  drawExcluded();
}

/* ------------------------------------------------------------------ shell */
function route() {
  const raw = location.hash.replace(/^#/, '');
  const [path, qs] = raw.split('?');
  const params = new URLSearchParams(qs || '');
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.getAttribute('data-tab') === (path.startsWith('method') ? 'method' : 'board')));
  if (path.startsWith('detail/')) renderDetail(decodeURIComponent(path.slice(7)));
  else if (path.startsWith('method')) renderMethod();
  else renderBoard(params);
  $('#view').setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
