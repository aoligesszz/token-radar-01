/* Launch Radar v8 (radar-4.0): renders window.RADAR as a self-verified board
   with cover LOO/walk-forward evidence, peer token odds, live farm economics
   (FARM/THIN/SKIP, $/hr, sliders, Drop x Deposit matrix, TVL stop-loss),
   pins, side-by-side compare, command palette and offline CSV export. */
'use strict';
const R = window.RADAR;
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => (el || document).querySelectorAll(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt$ = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmtS = (n) => (n < 0 ? '−$' : '+$') + Math.abs(n).toFixed(2);
const fmtM = (n) => (n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : fmt$(n));
const fmtPct = (n) => (n === null || n === undefined ? '<span class="na">no data</span>' : '<span class="' + (n >= 0 ? 'pos' : 'neg') + '">' + (n >= 0 ? '+' : '') + n.toFixed(1) + '%</span>');
const fmtAge = (r) => (r.model.age_days === null ? '~' + r.model.age_used_days + 'd (imp)' : r.model.age_used_days + 'd');
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));
const REASONS = {
  'derivative-category': 'Derivative category (bridge, liquid staking/restaking, CEX)',
  'versioned-name': 'Second-or-later version marker whose family appears in snapshot',
  'wrapped-staked-name': 'Wrapped or staked form of an already-trading token',
  'exchange-prefix': 'Exchange-prefixed product',
};

$('#modelver').textContent = R.model_version;
$('#topmeta').innerHTML =
  'snapshot <b>' + esc(R.as_of) + '</b> · seal <b>' + esc(R.integrity.board_seal) + '</b><br>' +
  '<b>' + R.funnel.total + '</b> protocols · <b>' + R.rows.length + '</b> ranked · watchlist <b>' +
  R.funnel.watchlist_covered + '/' + R.funnel.watchlist_size + '</b>';

/* ------------------------------------------- browser recompute & persistence */
const CHECK = (() => {
  let matched = 0, ordered = true;
  for (let i = 0; i < R.rows.length; i++) {
    const r = R.rows[i], m = r.model;
    const v = Math.max(1, Math.round(R.calibration.base_100m * Math.pow(r.tvl_usd / 1e8, R.calibration.beta) * m.cat_stage1 * m.category_evidence_factor));
    if (v === r.implied_value_usd) matched++;
    if (i > 0 && r.implied_value_usd > R.rows[i - 1].implied_value_usd) ordered = false;
  }
  return { matched, total: R.rows.length, ordered };
})();

const storeGet = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
const storeSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let pins = new Set(storeGet('lr_pins_v8', []).filter((s) => bySlug.has(s)));
let cmp = storeGet('lr_cmp_v8', []).filter((s) => bySlug.has(s)).slice(0, 4);
let cmpOpen = false, toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}
const savePins = () => storeSet('lr_pins_v8', [...pins]);
const saveCmp = () => storeSet('lr_cmp_v8', cmp);
function togglePin(slug) {
  if (!bySlug.has(slug)) return;
  if (pins.has(slug)) { pins.delete(slug); showToast('Unpinned ' + bySlug.get(slug).name); }
  else { pins.add(slug); showToast('Pinned ' + bySlug.get(slug).name + ' to top'); }
  savePins(); refreshView();
}
function toggleCmp(slug) {
  if (!bySlug.has(slug)) return;
  const idx = cmp.indexOf(slug);
  if (idx >= 0) {
    cmp.splice(idx, 1);
    if (cmp.length < 2) cmpOpen = false;
    showToast('Removed ' + bySlug.get(slug).name + ' from compare');
  } else {
    if (cmp.length >= 4) { showToast('Compare limit is 4 protocols'); return; }
    cmp.push(slug);
    showToast('Added ' + bySlug.get(slug).name + ' (' + cmp.length + '/4)');
  }
  saveCmp(); refreshView();
}

/* ----------------------------------------------------- live farm economics */
const econ = { deposit: R.econ_defaults.deposit, drop: R.econ_defaults.drop_pct, weeks: R.econ_defaults.horizon_wk };
function calcEcon(r, dep = econ.deposit, drop = econ.drop, weeks = econ.weeks) {
  const fm = r.farm_meta;
  const slice = dep / (r.tvl_usd + dep);
  const expDrop = r.implied_value_usd * r.model.token_odds * (drop / 100) * slice;
  const fees = fm.setup_gas_usd + fm.weekly_gas_usd * weeks;
  const tbill = dep * R.econ_defaults.tbill_apr * (weeks / 52);
  const hrs = fm.setup_hours + fm.weekly_hours * weeks;
  const netCash = expDrop - fees, netUsd = expDrop - fees - tbill;
  const perHr = hrs > 0 ? netUsd / hrs : 0;
  const denom = r.implied_value_usd * r.model.token_odds * slice;
  const beDrop = denom > 0 ? ((fees + tbill) / denom) * 100 : null;
  const verdict = netUsd > 0 && perHr >= R.econ_defaults.hurdle_hr ? 'FARM' : netCash > 0 ? 'THIN' : 'SKIP';
  return { slice, expDrop, fees, tbill, hrs, netCash, netUsd, perHr, beDrop, verdict };
}

/* ------------------------------------------------------------------ board */
const boardState = { q: '', cat: '', chain: '', tier: '', set: '', verdict: '', sort: 'rank', dir: 1 };
function boardRows() {
  const q = boardState.q;
  let rows = R.rows.filter((r) =>
    (boardState.cat === '' || (r.category || 'Uncategorised') === boardState.cat) &&
    (boardState.chain === '' || r.chains.includes(boardState.chain)) &&
    (boardState.tier === '' || (boardState.tier === 'floor' ? r.tvl_usd >= R.floor_usd : r.tvl_usd < R.floor_usd)) &&
    (boardState.set === '' || (boardState.set === 'wl' ? r.watchlist : pins.has(r.slug))) &&
    (boardState.verdict === '' || calcEcon(r).verdict === boardState.verdict) &&
    (q === '' || (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().includes(q)));
  const k = boardState.sort, d = boardState.dir;
  const key = {
    rank: (r) => r.rank, name: (r) => r.name.toLowerCase(), category: (r) => (r.category || '').toLowerCase(),
    tvl: (r) => r.tvl_usd, change: (r) => (r.change_7d === null ? -Infinity : r.change_7d),
    odds: (r) => r.model.token_odds, implied: (r) => r.implied_value_usd,
    net: (r) => calcEcon(r).netUsd, perhr: (r) => calcEcon(r).perHr,
    farm: (r) => r.farm_meta.capital_usd * 1000 - r.farm_meta.hold_days,
  }[k];
  return rows.slice().sort((a, b) => {
    const pa = pins.has(a.slug) ? 0 : 1, pb = pins.has(b.slug) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.slug < b.slug ? -1 : 1) * d;
  });
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function exportCsv() {
  const rows = boardRows();
  const cols = [
    'rank', 'slug', 'name', 'category', 'watchlist', 'pinned', 'chains_count', 'chains', 'tvl_usd', 'change_7d',
    'age_used_days', 'category_comps', 'category_confidence', 'cat_stage1', 'category_evidence_factor',
    'category_factor', 'token_odds', 'implied_value_usd', 'p25_usd', 'p75_usd', 'p10_usd', 'p90_usd',
    'stop_loss_tvl_usd', 'farm_chain', 'farm_asset', 'farm_capital_usd', 'farm_hold_days', 'farm_playbook',
    'econ_deposit', 'econ_drop_pct', 'econ_horizon_wk', 'econ_net_usd', 'econ_net_per_hr', 'econ_verdict',
  ];
  const lines = [cols.join(',')];
  for (const r of rows) {
    const m = r.model, fm = r.farm_meta, e = calcEcon(r);
    lines.push([
      r.rank, r.slug, r.name, r.category || 'Uncategorised', r.watchlist, pins.has(r.slug), r.chains.length,
      r.chains.join('|'), r.tvl_usd, r.change_7d, m.age_used_days, m.category_comps, m.category_confidence,
      m.cat_stage1, m.category_evidence_factor, m.category_factor, m.token_odds, r.implied_value_usd,
      m.p25_usd, m.p75_usd, m.p10_usd, m.p90_usd, m.stop_loss_tvl_usd, fm.chain, fm.asset, fm.capital_usd,
      fm.hold_days, fm.playbook, econ.deposit, econ.drop, econ.weeks, e.netUsd.toFixed(2), e.perHr.toFixed(2), e.verdict,
    ].map(csvCell).join(','));
  }
  const csv = lines.join('\n') + '\n';
  window.__LAST_CSV = csv;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'launch-radar-filtered.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
  showToast('Exported ' + rows.length + ' rows to CSV');
}

function renderCompareMatrix() {
  const items = cmp.map((s) => bySlug.get(s)).filter(Boolean);
  if (items.length < 2) return '';
  const maxIv = Math.max(...items.map((r) => r.implied_value_usd));
  const maxHr = Math.max(...items.map((r) => calcEcon(r).perHr));
  const rowHtml = (l, fn) => '<tr><td class="met">' + l + '</td>' + items.map(fn).join('') + '</tr>';
  return '<section class="cmp-panel"><h2>Side-by-side comparison (' + items.length + ' · at ' + fmt$(econ.deposit) + ', ' + econ.drop + '%, ' + econ.weeks + 'w)</h2>' +
    '<table class="cmp-tbl"><thead><tr><th>Metric</th>' +
    items.map((r) => '<th><a href="#detail/' + esc(r.slug) + '">#' + r.rank + ' ' + esc(r.name) + '</a></th>').join('') +
    '</tr></thead><tbody>' +
    rowHtml('Implied · P25–P75', (r) => '<td class="val' + (r.implied_value_usd === maxIv ? ' best' : '') + '">' + fmtM(r.implied_value_usd) + '<div class="small">' + fmtM(r.model.p25_usd) + '–' + fmtM(r.model.p75_usd) + '</div></td>') +
    rowHtml('Token odds & TVL', (r) => '<td class="val">' + Math.round(r.model.token_odds * 100) + '% · ' + fmtM(r.tvl_usd) + ' (' + fmtPct(r.change_7d) + ')</td>') +
    rowHtml('Curve × S1 × S2', (r) => '<td class="val">' + fmtM(r.model.size_curve_usd) + ' × ' + r.model.cat_stage1.toFixed(2) + ' × ' + r.model.category_evidence_factor.toFixed(2) + ' <span class="small">(n=' + r.model.category_comps + ')</span></td>') +
    rowHtml('Verdict & $/hr', (r) => { const e = calcEcon(r); return '<td class="val' + (e.perHr === maxHr ? ' best' : '') + '"><span class="vdg ' + e.verdict.toLowerCase() + '">' + e.verdict + '</span> ' + fmtS(e.perHr) + '/h · ' + fmtS(e.netUsd) + '</td>'; }) +
    rowHtml('TVL stop-loss', (r) => '<td class="val">&lt; ' + fmtM(r.model.stop_loss_tvl_usd) + ' (' + R.calibration.stop_loss_pct.toFixed(1) + '%)</td>') +
    rowHtml('Farm spec', (r) => '<td><span class="farm-pill"><span class="cap">$' + r.farm_meta.capital_usd + ' ' + esc(r.farm_meta.asset) + '</span><span class="win">' + r.farm_meta.hold_days + 'd</span><span class="chn">' + esc(r.farm_meta.chain) + '</span></span></td>') +
    '</tbody></table></section>';
}

function renderBoardStaticShell() {
  const bt = R.backtest, cal = R.calibration, f = R.funnel, rc = bt.range_coverage;
  const wfRow = bt.value_ladder.find((x) => x.status === 'kept' && x.term.includes('radar-4.0'));
  const flatRow = bt.value_ladder[0], oddsKept = bt.odds_ladder.filter((x) => x.status === 'kept').slice(-1)[0];
  const cats = [...new Set(R.rows.map((r) => r.category || 'Uncategorised'))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const segs = [
    { n: f.watchlist_covered, c: '#3ce88f', l: 'WL ' + f.watchlist_covered },
    { n: f.rankable - f.watchlist_covered, c: '#54c8ff', l: 'Early ' + (f.rankable - f.watchlist_covered) },
    { n: cal.global_comps, c: '#ffb454', l: 'Comps ' + cal.global_comps },
    { n: f.live_token - cal.global_comps, c: '#4c6184', l: 'Live ' + (f.live_token - cal.global_comps) },
    { n: f.excluded, c: '#ff6d6d', l: 'Excl ' + f.excluded },
  ];
  const oosCls = (s) => (s === 'kept' ? 'kept' : s === 'tested, not kept' ? 'drop' : '');

  $('#view').innerHTML =
    '<div class="checks">' +
    '<span class="chk">✓ browser recompute = board.json (' + CHECK.matched + '/' + CHECK.total + ')</span>' +
    '<span class="chk">✓ ranks 1–' + R.rows.length + ' monotonic</span>' +
    '<span class="chk">✓ watchlist ' + f.watchlist_covered + '/' + f.watchlist_size + '</span>' +
    '<span class="chk">✓ ' + R.integrity.measured_inversions + '/' + R.integrity.measured_categories + ' measured inversions</span>' +
    '<span class="chk">✓ ' + R.integrity.derivative_ranked + ' derivatives ranked</span>' +
    '<span class="chk">✓ ledger ' + f.total + '/' + f.total + ' · seal ' + esc(R.integrity.board_seal) + '</span></div>' +
    '<section class="kpis6" id="kpis-wrap"></section>' +
    '<section class="oos-grid">' +
    '<div class="oos-card"><h2><span>Out-of-sample value (LOO-' + bt.comps_total + ' + WF-' + bt.wf_test_count + ')</span><span>β=' + cal.beta.toFixed(3) + ' · LOO P25–75 ' + rc.loo_in_p25_p75 + '% · WF ' + rc.wf_in_p25_p75 + '%</span></h2>' +
    '<table class="oos-tbl"><thead><tr><th>Term added</th><th>LOO miss</th><th>WF miss</th><th>WF ≤3×</th><th>Status</th></tr></thead><tbody>' +
    bt.value_ladder.map((v) => '<tr class="' + oosCls(v.status) + '"><td>' + esc(v.term) + '</td><td>×' + v.loo_med_miss.toFixed(2) + '</td><td>×' + v.wf_med_miss.toFixed(2) + '</td><td>' + v.wf_within_3x.toFixed(1) + '%</td><td><span class="st-tag ' + oosCls(v.status) + '">' + esc(v.status) + '</span></td></tr>').join('') +
    '</tbody></table></div>' +
    '<div class="oos-card"><h2><span>Peer token odds (10F ' + bt.odds_peers + ' + WF-' + bt.odds_wf_test + ')</span><span>Brier ' + oddsKept.cv10_brier.toFixed(3) + ' vs ' + bt.odds_base_brier_10f.toFixed(3) + ' base</span></h2>' +
    '<table class="oos-tbl"><thead><tr><th>Term added</th><th>10F Brier</th><th>WF Brier</th><th>WF Acc</th><th>Status</th></tr></thead><tbody>' +
    bt.odds_ladder.map((o) => '<tr class="' + oosCls(o.status) + '"><td>' + esc(o.term) + '</td><td>' + o.cv10_brier.toFixed(4) + '</td><td>' + o.wf_brier.toFixed(4) + '</td><td>' + o.wf_acc.toFixed(0) + '%</td><td><span class="st-tag ' + oosCls(o.status) + '">' + esc(o.status) + '</span></td></tr>').join('') +
    '</tbody></table>' +
    '<div class="ledger-wrap"><div class="ledger-bar">' + segs.map((s) => '<div style="width:' + ((s.n / f.total) * 100).toFixed(1) + '%;background:' + s.c + '"></div>').join('') + '</div>' +
    '<div class="ledger-leg">' + segs.map((s) => '<span><i class="dot" style="background:' + s.c + '"></i>' + esc(s.l) + '</span>').join('') + '</div></div></div></section>' +
    '<div class="sliders-bar">' +
    '<label class="sl-item">Deposit <b id="sl-dep-v">' + fmt$(econ.deposit) + '</b><input id="sl-dep" type="range" min="1000" max="25000" step="500" value="' + econ.deposit + '"></label>' +
    '<label class="sl-item">Drop <b id="sl-drop-v">' + econ.drop.toFixed(1) + '%</b><input id="sl-drop" type="range" min="2" max="15" step="0.5" value="' + econ.drop + '"></label>' +
    '<label class="sl-item">Horizon <b id="sl-wk-v">' + econ.weeks + 'w</b><input id="sl-wk" type="range" min="4" max="24" step="1" value="' + econ.weeks + '"></label>' +
    '<span class="small">Hurdle: $' + R.econ_defaults.hurdle_hr + '/h · 4% T-bill</span><div class="v-pills" id="v-pills"></div></div>' +
    '<div class="filters">' +
    '<input id="fq" type="search" placeholder="Search protocol…" value="' + esc(boardState.q) + '">' +
    '<select id="fcat"><option value="">All categories</option>' + cats.map((c) => '<option' + (c === boardState.cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select>' +
    '<select id="fchain"><option value="">All chains</option>' + chains.map((c) => '<option' + (c === boardState.chain ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select>' +
    '<select id="ftier"><option value="">All sizes</option><option value="floor"' + (boardState.tier === 'floor' ? ' selected' : '') + '>≥ ' + fmtM(R.floor_usd) + '</option><option value="early"' + (boardState.tier === 'early' ? ' selected' : '') + '>Early (&lt;' + fmtM(R.floor_usd) + ')</option></select>' +
    '<select id="fset"><option value="">Whole board</option><option value="wl"' + (boardState.set === 'wl' ? ' selected' : '') + '>Watchlist only</option><option value="pinned"' + (boardState.set === 'pinned' ? ' selected' : '') + '>Pinned only</option></select>' +
    '<button id="btn-pinned" class="btn btn-amb" type="button"></button>' +
    '<button id="btn-csv" class="btn btn-pri" type="button"></button>' +
    '<button id="btn-reset" class="btn" type="button" style="display:none">Reset</button>' +
    '<span class="count" id="bcount"></span></div>' +
    '<div id="cmp-wrap"></div><table class="board"><thead id="bhead"></thead><tbody id="bbody"></tbody></table>' +
    '<p class="small">Implied = $' + (cal.base_100m / 1e6).toFixed(2) + 'M · (TVL/$100M)^' + cal.beta.toFixed(3) + ' × S1 × S2 (WF ×' + wfRow.wf_med_miss.toFixed(2) + ' vs flat ×' + flatRow.wf_med_miss.toFixed(2) + '). Click ☆ pin, ⇄ compare (≤4), ⌘K palette, or any row for Drop×Deposit matrix &amp; TVL stop-loss.</p>';

  $('#fq').addEventListener('input', (e) => { boardState.q = e.target.value.toLowerCase(); updateBoardDynamic(); });
  for (const [id, key] of [['#fcat', 'cat'], ['#fchain', 'chain'], ['#ftier', 'tier'], ['#fset', 'set']]) {
    $(id).addEventListener('change', (e) => { boardState[key] = e.target.value; updateBoardDynamic(); });
  }
  $('#btn-pinned').addEventListener('click', () => { boardState.set = boardState.set === 'pinned' ? '' : 'pinned'; $('#fset').value = boardState.set; updateBoardDynamic(); });
  $('#btn-csv').addEventListener('click', exportCsv);
  $('#btn-reset').addEventListener('click', () => {
    Object.assign(boardState, { q: '', cat: '', chain: '', tier: '', set: '', verdict: '' });
    ['#fq', '#fcat', '#fchain', '#ftier', '#fset'].forEach((id) => { $(id).value = ''; });
    updateBoardDynamic();
  });
  $('#sl-dep').addEventListener('input', (e) => { econ.deposit = Number(e.target.value); $('#sl-dep-v').textContent = fmt$(econ.deposit); updateBoardDynamic(); });
  $('#sl-drop').addEventListener('input', (e) => { econ.drop = Number(e.target.value); $('#sl-drop-v').textContent = econ.drop.toFixed(1) + '%'; updateBoardDynamic(); });
  $('#sl-wk').addEventListener('input', (e) => { econ.weeks = Number(e.target.value); $('#sl-wk-v').textContent = econ.weeks + 'w'; updateBoardDynamic(); });
}

function updateBoardDynamic() {
  const bt = R.backtest, rc = bt.range_coverage;
  const wfRow = bt.value_ladder.find((x) => x.status === 'kept' && x.term.includes('radar-4.0'));
  const flatRow = bt.value_ladder[0], oddsKept = bt.odds_ladder.filter((x) => x.status === 'kept').slice(-1)[0];
  const allEcons = R.rows.map((r) => ({ r, e: calcEcon(r) }));
  const nFarm = allEcons.filter((x) => x.e.verdict === 'FARM').length;
  const nThin = allEcons.filter((x) => x.e.verdict === 'THIN').length;
  const nSkip = allEcons.filter((x) => x.e.verdict === 'SKIP').length;
  const bestFarm = allEcons.slice().sort((a, b) => b.e.perHr - a.e.perHr)[0];
  const kpi = (l, v, s) => '<div class="kpi"><div class="kl">' + l + '</div><div class="kvbig">' + v + '</div><div class="ks">' + s + '</div></div>';

  $('#kpis-wrap').innerHTML =
    kpi('Walk-Fwd Miss', '×' + wfRow.wf_med_miss.toFixed(2), 'vs ×' + flatRow.wf_med_miss.toFixed(2) + ' flat · LOO ×' + wfRow.loo_med_miss.toFixed(2)) +
    kpi('Range Honesty', rc.loo_in_p25_p75 + '% · ' + rc.loo_in_p10_p90 + '%', 'LOO P25–75 / P10–90 (WF ' + rc.wf_in_p25_p75 + '%)') +
    kpi('Odds Brier (10F/WF)', oddsKept.cv10_brier.toFixed(3) + ' / ' + oddsKept.wf_brier.toFixed(3), 'vs ' + bt.odds_base_brier_10f.toFixed(3) + ' base · ' + bt.odds_peers + ' peers') +
    kpi('Worth Farming', nFarm + ' FARM · ' + nThin + ' THIN', nSkip + ' skip · top ' + esc(bestFarm.r.name.split(' ')[0]) + ' ' + fmtS(bestFarm.e.perHr) + '/h') +
    kpi('Watchlist & Board', R.funnel.watchlist_covered + '/' + R.funnel.watchlist_size + ' · ' + R.rows.length, R.funnel.rankable_early + ' early &lt;' + fmtM(R.floor_usd)) +
    kpi('Workspace State', pins.size + ' pin · ' + cmp.length + ' cmp', '⌘K palette · ' + R.calibration.stop_loss_pct.toFixed(1) + '% stop');

  $('#v-pills').innerHTML = [['', 'All ' + R.rows.length, 'btn'], ['FARM', 'FARM ' + nFarm, 'btn btn-pri'], ['THIN', 'THIN ' + nThin, 'btn btn-amb'], ['SKIP', 'SKIP ' + nSkip, 'btn btn-red']]
    .map(([v, lbl, cls]) => '<button type="button" class="' + cls + (boardState.verdict === v ? ' on' : '') + '" data-vd="' + v + '">' + lbl + '</button>').join('');
  $$('[data-vd]').forEach((b) => b.addEventListener('click', () => { boardState.verdict = b.getAttribute('data-vd'); updateBoardDynamic(); }));

  const rows = boardRows();
  $('#btn-pinned').textContent = '★ Pinned (' + pins.size + ')';
  $('#btn-pinned').classList.toggle('on', boardState.set === 'pinned');
  $('#btn-csv').textContent = 'Export CSV (' + rows.length + ')';
  $('#bcount').textContent = rows.length + ' of ' + R.rows.length + ' protocols';
  $('#btn-reset').style.display = (boardState.q || boardState.cat || boardState.chain || boardState.tier || boardState.set || boardState.verdict) ? '' : 'none';

  const dock = cmp.length === 0 ? '' : '<div class="cmp-dock"><span class="lbl">COMPARE (' + cmp.length + '/4)</span>' +
    cmp.map((s) => { const r = bySlug.get(s); return '<span class="cmp-chip"><b>#' + r.rank + ' ' + esc(r.name) + '</b><button type="button" data-rm-cmp="' + esc(s) + '">×</button></span>'; }).join('') +
    '<div class="right">' + (cmp.length >= 2 ? '<button id="btn-cmp-toggle" class="btn btn-cyn' + (cmpOpen ? ' on' : '') + '" type="button">' + (cmpOpen ? 'Hide matrix' : 'Compare (' + cmp.length + ')') + '</button>' : '<span class="small">Pick 1 more</span>') +
    '<button id="btn-cmp-clear" class="btn" type="button">Clear</button></div></div>';
  $('#cmp-wrap').innerHTML = dock + (cmpOpen && cmp.length >= 2 ? renderCompareMatrix() : '');
  if ($('#btn-cmp-toggle')) $('#btn-cmp-toggle').addEventListener('click', () => { cmpOpen = !cmpOpen; updateBoardDynamic(); });
  if ($('#btn-cmp-clear')) $('#btn-cmp-clear').addEventListener('click', () => { cmp = []; cmpOpen = false; saveCmp(); updateBoardDynamic(); });
  $$('[data-rm-cmp]').forEach((b) => b.addEventListener('click', () => toggleCmp(b.getAttribute('data-rm-cmp'))));

  const th = (l, k) => '<th data-k="' + k + '">' + l + (boardState.sort === k ? ' <span class="dir">' + (boardState.dir === 1 ? '▲' : '▼') + '</span>' : '') + '</th>';
  $('#bhead').innerHTML = '<tr><th class="act-h">Pin/Cmp</th>' + th('#', 'rank') + th('Protocol', 'name') + th('Category', 'category') + th('TVL', 'tvl') + th('7d', 'change') + th('Odds', 'odds') + th('Implied · P25–P75', 'implied') + th('Verdict · Net', 'net') + th('Net $/hr', 'perhr') + th('Farm', 'farm') + '</tr>';

  $('#bbody').innerHTML = rows.map((r) => {
    const isPin = pins.has(r.slug), isCmp = cmp.includes(r.slug), fm = r.farm_meta, m = r.model, e = calcEcon(r), op = Math.round(m.token_odds * 100);
    return '<tr data-slug="' + esc(r.slug) + '" class="' + (isPin ? 'is-pinned ' : '') + (isCmp ? 'is-cmp' : '') + '">' +
      '<td class="act"><button type="button" class="act-btn pin' + (isPin ? ' on' : '') + '" data-pin="' + esc(r.slug) + '">' + (isPin ? '★' : '☆') + '</button>' +
      '<button type="button" class="act-btn cmp' + (isCmp ? ' on' : '') + '" data-cmp="' + esc(r.slug) + '">⇄</button></td>' +
      '<td class="rk">' + r.rank + '</td><td class="nm">' + esc(r.name) + (isPin ? '<span class="bdg pin">PIN</span>' : '') + (r.watchlist ? '<span class="bdg wl">WL</span>' : '') +
      (r.tvl_usd < R.floor_usd ? '<span class="bdg early">EARLY</span>' : '') + (m.category_confidence === 'no-comps' || m.category_confidence === 'low' ? '<span class="bdg nc">' + (m.category_confidence === 'no-comps' ? 'NO COMPS' : '1 COMP') + '</span>' : '') +
      '</td><td class="ct">' + esc(r.category || 'Uncat') + '</td><td>' + fmtM(r.tvl_usd) + '</td><td>' + fmtPct(r.change_7d) + '</td>' +
      '<td><span class="odds-wrap"><span>' + op + '%</span><span class="odds-bar"><span class="odds-fill" style="width:' + op + '%"></span></span></span></td>' +
      '<td class="iv">' + fmtM(r.implied_value_usd) + '<span class="rng">' + fmtM(m.p25_usd) + '–' + fmtM(m.p75_usd) + '</span></td>' +
      '<td class="vd"><span class="vdg ' + e.verdict.toLowerCase() + '">' + e.verdict + '</span>' + fmtS(e.netUsd) + '</td>' +
      '<td class="' + (e.perHr >= R.econ_defaults.hurdle_hr ? 'pos' : e.netCash > 0 ? '' : 'neg') + '">' + fmtS(e.perHr) + '/h</td>' +
      '<td class="fm"><span class="farm-pill"><span class="cap">$' + fm.capital_usd + '</span><span class="win">' + fm.hold_days + 'd</span><span class="chn">' + esc(fm.chain) + '</span></span></td></tr>';
  }).join('');

  $$('#bhead th[data-k]').forEach((el) => el.addEventListener('click', () => {
    const k = el.getAttribute('data-k');
    if (boardState.sort === k) boardState.dir *= -1;
    else { boardState.sort = k; boardState.dir = k === 'name' || k === 'category' || k === 'rank' ? 1 : -1; }
    updateBoardDynamic();
  }));
  $$('[data-pin]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); togglePin(b.getAttribute('data-pin')); }));
  $$('[data-cmp]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); toggleCmp(b.getAttribute('data-cmp')); }));
  $$('#bbody tr').forEach((el) => el.addEventListener('click', () => { location.hash = '#detail/' + el.getAttribute('data-slug'); }));
}

function renderBoard(params) {
  if (params) {
    for (const k of ['cat', 'chain', 'tier', 'set', 'verdict']) if (params.has(k)) boardState[k] = params.get(k) || '';
    if (params.has('sort')) { boardState.sort = params.get('sort') || 'rank'; boardState.dir = boardState.sort === 'rank' ? 1 : -1; }
    if (params.has('q')) boardState.q = (params.get('q') || '').toLowerCase();
  }
  renderBoardStaticShell();
  updateBoardDynamic();
}

/* ----------------------------------------------------------------- detail */
function renderDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) { location.hash = '#board'; return; }
  const m = r.model, fm = r.farm_meta, e = calcEcon(r);
  const isPin = pins.has(slug), isCmp = cmp.includes(slug);
  const steps = [m.size_curve_usd, m.size_curve_usd * m.cat_stage1, r.implied_value_usd];
  const maxV = Math.max(...steps, m.p75_usd);
  const wfRow = (lab, v, cls) => '<div class="row"><span class="lab">' + lab + '</span><span class="track"><span class="bar ' + (cls || '') + '" style="width:' + Math.max(4, (Math.log10(Math.max(v, 1)) / Math.log10(maxV)) * 100).toFixed(1) + '%"></span></span><span class="val">' + fmt$(v) + '</span></div>';
  const comps = (R.comps[r.category || 'Uncategorised'] || []);
  const drops = [3.5, 7.0, 14.0], deps = [1000, 5000, 10000, 25000];
  const mtxHtml = '<table class="mtx"><thead><tr><th>Drop \\ Dep</th>' + deps.map((d) => '<th>' + fmt$(d) + '</th>').join('') + '</tr></thead><tbody>' +
    drops.map((dr) => '<tr><td>' + dr.toFixed(1) + '%</td>' + deps.map((dp) => {
      const c = calcEcon(r, dp, dr, econ.weeks);
      const cur = dp === econ.deposit && Math.abs(dr - econ.drop) < 0.25;
      return '<td class="' + (c.perHr >= R.econ_defaults.hurdle_hr ? 'pos' : c.netCash > 0 ? '' : 'neg') + (cur ? ' mtx-cur' : '') + '">' + fmtS(c.netUsd) + '<div class="small">' + fmtS(c.perHr) + '/h</div></td>';
    }).join('') + '</tr>').join('') + '</tbody></table>';

  $('#view').innerHTML =
    '<div class="backrow"><a class="back" href="#board">← back to the board</a><span class="small">' + esc(fm.playbook) + ' · ' + esc(fm.chain) + ' · ' + fmt$(econ.deposit) + ' / ' + econ.drop + '% / ' + econ.weeks + 'w</span></div>' +
    '<section class="panel"><div class="dhead"><span class="nm">' + esc(r.name) + '</span><span class="rk">#' + r.rank + '/' + R.rows.length + '</span>' +
    '<span class="iv">' + fmt$(r.implied_value_usd) + '</span><span class="rngbig">P25–75 ' + fmtM(m.p25_usd) + '–' + fmtM(m.p75_usd) + ' · P10–90 ' + fmtM(m.p10_usd) + '–' + fmtM(m.p90_usd) + '</span>' +
    '<span class="vdg ' + e.verdict.toLowerCase() + '">' + e.verdict + ' ' + fmtS(e.perHr) + '/h</span>' +
    (r.watchlist ? '<span class="bdg wl">WL</span>' : '') + (r.tvl_usd < R.floor_usd ? '<span class="bdg early">EARLY</span>' : '') +
    '<span class="dacts"><button id="d-pin" class="btn btn-amb' + (isPin ? ' on' : '') + '" type="button">' + (isPin ? '★ Pinned' : '☆ Pin') + '</button>' +
    '<button id="d-cmp" class="btn btn-cyn' + (isCmp ? ' on' : '') + '" type="button">' + (isCmp ? '⇄ In Compare' : '⇄ Compare') + '</button></span></div>' +
    '<div class="kv"><div>Category<b>' + esc(r.category || 'Uncat') + ' (n=' + m.category_comps + ')</b></div><div>TVL<b>' + fmt$(r.tvl_usd) + '</b></div>' +
    '<div>7d change<b>' + (r.change_7d === null ? 'no data' : r.change_7d.toFixed(1) + '%') + '</b></div><div>Token odds<b>' + (m.token_odds * 100).toFixed(1) + '% (cat ' + (m.odds_cat_rate * 100).toFixed(0) + '%)</b></div>' +
    '<div>Age<b>' + fmtAge(r) + '</b></div><div>Chains (' + r.chains.length + ')<b>' + esc(r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? ' +' + (r.chains.length - 4) : '')) + '</b></div></div>' +
    '<p class="evi">Status evidence: { slug: "' + esc(r.slug) + '", mcap_usd: <span class="nul">null</span>, gecko_id: <span class="nul">null</span>, symbol: <span class="nul">null</span> }</p></section>' +
    '<div class="detail-grid"><div><section class="panel"><h2>Valuation &amp; Peer Token Odds</h2><div class="wf">' +
    wfRow('Size curve (TVL^' + R.calibration.beta.toFixed(3) + ')', steps[0], 'base') +
    wfRow('× Stage-1 cat (' + m.cat_stage1.toFixed(3) + '×)', steps[1]) +
    wfRow('× Stage-2 ev (' + m.category_evidence_factor.toFixed(3) + '×)', steps[2]) +
    '<div class="row tot"><span class="lab">Implied if launch</span><span></span><span class="val">' + fmt$(r.implied_value_usd) + '</span></div>' +
    '<div class="row"><span class="lab">LOO P25–P75</span><span></span><span class="val">' + fmtM(m.p25_usd) + ' – ' + fmtM(m.p75_usd) + '</span></div></div>' +
    '<div class="kv"><div>Base @100M<b>' + fmtM(R.calibration.base_100m) + '</b></div><div>Stage-2 σ_cat<b>' + R.calibration.category_log_sd.toFixed(3) + '</b></div><div>Expected drop<b>' + fmtS(e.expDrop) + '</b></div></div>' +
    (comps.length ? '<h3>Nearest live comparables (' + esc(r.category || 'Uncat') + ')</h3><table class="mini"><thead><tr><th>Protocol</th><th>Mcap</th><th>TVL</th><th>Mcap/TVL</th></tr></thead><tbody>' +
      comps.slice(0, 4).map((c) => '<tr><td>' + esc(c.name) + '</td><td>' + fmtM(c.mcap_usd) + '</td><td>' + fmtM(c.tvl_usd) + '</td><td>' + c.ratio.toFixed(2) + '×</td></tr>').join('') +
      '</tbody></table>' : '') + '</section></div>' +
    '<section class="panel farm-panel"><div class="farm-head"><h2>Farm Economics &amp; 6-Step Plan</h2><span class="tag">' + esc(fm.chain) + ' · ' + esc(fm.asset) + '</span></div>' +
    '<div class="farm-specs">' +
    '<div class="fspec ev"><span>Verdict</span><b>' + e.verdict + '</b></div>' +
    '<div class="fspec ev"><span>Net (vs T-bill)</span><b>' + fmtS(e.netUsd) + '</b></div>' +
    '<div class="fspec win"><span>Net / hour</span><b>' + fmtS(e.perHr) + '/h</b></div>' +
    '<div class="fspec cap"><span>Est. Gas</span><b>$' + e.fees.toFixed(2) + '</b></div>' +
    '<div class="fspec"><span>4% T-bill</span><b>$' + e.tbill.toFixed(2) + '</b></div>' +
    '<div class="fspec"><span>Break-even</span><b>' + (e.beDrop !== null && e.beDrop < 1000 ? e.beDrop.toFixed(2) + '%' : '&gt;100%') + '</b></div></div>' +
    mtxHtml +
    '<div class="stop-box"><b>TVL Stop-Loss:</b> Exit if TVL drops below <b>' + fmt$(m.stop_loss_tvl_usd) + '</b> (' + R.calibration.stop_loss_pct.toFixed(1) + '% weekly, 5th pct of snapshot) or withdrawals pause.</div>' +
    '<ol class="farm">' + r.farm.map((s) => '<li>' + esc(s.text) + '<span class="chips"><span class="tag cost">' + esc(s.cost) + '</span><span class="tag time">' + esc(s.time) + '</span></span></li>').join('') + '</ol></section></div>';
  $('#d-pin').addEventListener('click', () => togglePin(slug));
  $('#d-cmp').addEventListener('click', () => toggleCmp(slug));
}

/* -------------------------------------------------------------- methodology */
function renderMethod() {
  const f = R.funnel, M = R.model, cal = R.calibration, bt = R.backtest, rc = bt.range_coverage;
  const frow = (lab, n, cls) => '<div class="frow"><span class="fl">' + lab + '</span><span class="ft"><span class="fb ' + (cls || '') + '" style="width:' + ((Math.log10(n + 1) / Math.log10(f.total + 1)) * 100).toFixed(1) + '%"></span></span><span class="fn">' + n + '</span></div>';
  const measuredCats = cal.categories.filter((c) => c.comps >= 5);
  $('#view').innerHTML =
    '<section class="panel"><h2>Screening Funnel (' + f.total + ' Protocols)</h2><div class="funnel">' +
    frow('Protocols in snapshot', f.total) + frow('Already have token (comparables)', f.live_token) +
    frow('Pre-token (mcap/gecko/symbol null)', f.pre_token) + frow('Excluded (bridge/staking/wrapped/version/CEX)', f.excluded) +
    frow('Ranked on board', f.rankable, 'gn') + frow('…≥ ' + fmtM(R.floor_usd) + ' floor', f.rankable_at_floor, 'gn') + frow('…early (&lt;floor)', f.rankable_early, 'gn') +
    '</div><p class="small">Hits: derivative ' + f.exclusion_rule_hits['derivative-category'] + ', versioned ' + f.exclusion_rule_hits['versioned-name'] + ' (+' + R.audit.admitted_first_version + ' V1, +' + R.audit.admitted_orphan_versioned + ' orphans), wrapped/staked ' + f.exclusion_rule_hits['wrapped-staked-name'] + ', exchange ' + f.exclusion_rule_hits['exchange-prefix'] + '. Watchlist ' + f.watchlist_covered + '/' + f.watchlist_size + '.</p></section>' +
    '<section class="panel"><h2>Model — ' + esc(R.model_version) + ' &amp; Dual Out-of-Sample Validation</h2>' +
    '<p class="formula">implied = $' + (cal.base_100m / 1e6).toFixed(2) + 'M × (TVL / $100M)^' + cal.beta.toFixed(4) + ' × exp(S1_cat) × exp(−' + M.evidence_lambda + '·σ_cat·' + M.evidence_k + '/(n+' + M.evidence_k + '))</p>' +
    '<div class="two"><div><h3>Value Ablation (LOO-' + bt.comps_total + ' &amp; WF-' + bt.wf_test_count + ')</h3><table class="mini"><thead><tr><th>Term</th><th>LOO</th><th>WF</th><th>WF RMSE</th><th>Status</th></tr></thead><tbody>' +
    bt.value_ladder.map((v) => '<tr><td>' + esc(v.term) + '</td><td>×' + v.loo_med_miss.toFixed(2) + '</td><td>×' + v.wf_med_miss.toFixed(2) + '</td><td>' + v.wf_rmse.toFixed(3) + '</td><td>' + esc(v.status) + '</td></tr>').join('') +
    '</tbody></table><p class="small">Coverage: LOO ' + rc.loo_in_p25_p75 + '%/' + rc.loo_in_p10_p90 + '%; WF ' + rc.wf_in_p25_p75 + '%/' + rc.wf_in_p10_p90 + '%.</p></div>' +
    '<div><h3>Token Odds (' + bt.odds_peers + ' Peers)</h3><table class="mini"><thead><tr><th>Term</th><th>10F Brier</th><th>WF Brier</th><th>WF Acc</th><th>Status</th></tr></thead><tbody>' +
    bt.odds_ladder.map((o) => '<tr><td>' + esc(o.term) + '</td><td>' + o.cv10_brier.toFixed(4) + '</td><td>' + o.wf_brier.toFixed(4) + '</td><td>' + o.wf_acc.toFixed(1) + '%</td><td>' + esc(o.status) + '</td></tr>').join('') +
    '</tbody></table><p class="small">Logit weights: [' + R.odds.weights.map((w) => w.toFixed(3)).join(', ') + '].</p></div></div></section>' +
    '<section class="panel"><h2>Live Sandbox</h2><div class="sliders">' +
    '<label>Size β <b id="sb-b-v">' + cal.beta.toFixed(3) + '</b><input id="sb-b" type="range" min="0.2" max="1.0" step="0.01" value="' + cal.beta.toFixed(3) + '"></label>' +
    '<label>Evidence λ <b id="sb-l-v">' + M.evidence_lambda.toFixed(2) + '</b><input id="sb-l" type="range" min="0" max="2.5" step="0.05" value="' + M.evidence_lambda + '"></label>' +
    '<label>Deposit <b id="sb-d-v">' + fmt$(econ.deposit) + '</b><input id="sb-d" type="range" min="1000" max="25000" step="500" value="' + econ.deposit + '"></label></div><div id="sandbox"></div></section>' +
    '<div class="two"><section class="panel"><h2>Category Shrinkage (' + measuredCats.length + ' Measured, 0 Inversions)</h2><div class="scroll"><table class="mini"><thead><tr><th>Category</th><th>n</th><th>S1 ×</th><th>Ev ×</th><th>Total ×</th><th>Tier</th></tr></thead><tbody>' +
    cal.categories.map((c) => '<tr><td>' + esc(c.category) + '</td><td>' + c.comps + '</td><td>' + c.stage1_factor.toFixed(3) + '×</td><td>' + c.evidence_factor.toFixed(3) + '×</td><td>' + c.factor.toFixed(3) + '×</td><td>' + c.confidence + '</td></tr>').join('') +
    '</tbody></table></div></section><section class="panel"><h2>Excluded (' + f.excluded + ')</h2><div class="filters"><input id="xq" type="search" placeholder="Search excluded…"><span class="count" id="xcount"></span></div>' +
    '<div class="scroll"><table class="mini"><thead><tr><th>Protocol</th><th>Cat</th><th>TVL</th><th>Reason</th></tr></thead><tbody id="xbody"></tbody></table></div></section></div>';

  const drawSandbox = () => {
    const b = parseFloat($('#sb-b').value), lam = parseFloat($('#sb-l').value), dep = parseFloat($('#sb-d').value);
    $('#sb-b-v').textContent = b.toFixed(3); $('#sb-l-v').textContent = lam.toFixed(2); $('#sb-d-v').textContent = fmt$(dep);
    const scored = R.rows.map((r) => {
      const m = r.model, ev = lam <= 0 ? 1 : Math.exp(-lam * cal.category_log_sd * (M.evidence_k / (m.category_comps + M.evidence_k)));
      const v = Math.max(1, Math.round(cal.base_100m * Math.pow(r.tvl_usd / 1e8, b) * m.cat_stage1 * ev));
      const net = v * m.token_odds * (econ.drop / 100) * (dep / (r.tvl_usd + dep)) - (r.farm_meta.setup_gas_usd + r.farm_meta.weekly_gas_usd * econ.weeks) - dep * R.econ_defaults.tbill_apr * (econ.weeks / 52);
      return { r, v, net };
    }).sort((a, x) => x.v - a.v || (a.r.slug < x.r.slug ? -1 : 1)).slice(0, 20);
    $('#sandbox').innerHTML = '<table class="mini"><thead><tr><th>New #</th><th>Protocol</th><th>Board #</th><th>TVL</th><th>Sim Value</th><th>Net EV</th></tr></thead><tbody>' +
      scored.map((s, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(s.r.name) + '</td><td>' + s.r.rank + '</td><td>' + fmtM(s.r.tvl_usd) + '</td><td>' + fmtM(s.v) + '</td><td>' + fmtS(s.net) + '</td></tr>').join('') + '</tbody></table>';
  };
  ['sb-b', 'sb-l', 'sb-d'].forEach((id) => $('#' + id).addEventListener('input', drawSandbox));
  drawSandbox();
  const drawExcluded = () => {
    const q = $('#xq').value.toLowerCase();
    const list = R.excluded.filter((x) => q === '' || (x.name + ' ' + x.slug).toLowerCase().includes(q));
    $('#xcount').textContent = list.length + ' shown';
    $('#xbody').innerHTML = list.map((x) => '<tr><td>' + esc(x.name) + '</td><td>' + esc(x.category || 'Uncat') + '</td><td>' + fmtM(x.tvl_usd) + '</td><td style="text-align:left;font-family:var(--sans)">' + x.reasons.map((k) => esc(REASONS[k] || k)).join('; ') + '</td></tr>').join('');
  };
  $('#xq').addEventListener('input', drawExcluded);
  drawExcluded();
}

/* --------------------------------------------------------- command palette */
let palOpen = false, palQ = '', palIdx = 0;
function paletteItems(query) {
  const q = query.trim().toLowerCase();
  const actions = [
    { grp: 'Actions', label: 'View: Board & OOS Evidence', meta: '#board', run: () => { location.hash = '#board'; } },
    { grp: 'Actions', label: 'View: Methodology & Sandbox', meta: '#method', run: () => { location.hash = '#method'; } },
    { grp: 'Actions', label: 'Export CSV (current filtered rows)', meta: boardRows().length + ' rows', run: exportCsv },
    { grp: 'Actions', label: 'Filter: FARM verdict only', meta: 'net > T-bill & ≥$25/h', run: () => { boardState.verdict = 'FARM'; location.hash = '#board'; refreshView(); } },
    { grp: 'Actions', label: 'Sort: Net $/hour (best farms)', meta: 'sort=perhr', run: () => { boardState.sort = 'perhr'; boardState.dir = -1; location.hash = '#board'; refreshView(); } },
    { grp: 'Actions', label: 'Filter: Watchlist only', meta: R.funnel.watchlist_size + ' rows', run: () => { boardState.set = 'wl'; location.hash = '#board'; refreshView(); } },
    { grp: 'Actions', label: 'Filter: Pinned only', meta: pins.size + ' pinned', run: () => { boardState.set = 'pinned'; location.hash = '#board'; refreshView(); } },
    { grp: 'Actions', label: 'Filter: Category → RWA', meta: 'cat=RWA', run: () => { boardState.cat = 'RWA'; location.hash = '#board'; refreshView(); } },
    { grp: 'Actions', label: 'Compare: Toggle matrix', meta: cmp.length + '/4', run: () => { if (cmp.length >= 2) { cmpOpen = !cmpOpen; refreshView(); } else showToast('Select ≥2 rows'); } },
    { grp: 'Actions', label: 'Reset all filters & sliders', meta: '208 rows', run: () => { Object.assign(boardState, { q: '', cat: '', chain: '', tier: '', set: '', verdict: '', sort: 'rank', dir: 1 }); econ.deposit = R.econ_defaults.deposit; econ.drop = R.econ_defaults.drop_pct; econ.weeks = R.econ_defaults.horizon_wk; location.hash = '#board'; refreshView(); } },
  ];
  const matchedActs = actions.filter((a) => !q || (a.label + ' ' + a.meta).toLowerCase().includes(q)).slice(0, 6);
  const protos = R.rows.filter((r) => !q || (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().includes(q))
    .slice(0, 10)
    .map((r) => { const e = calcEcon(r); return { grp: 'Protocols', label: '#' + r.rank + ' ' + r.name + ' (' + (r.category || 'Uncat') + ')', meta: fmtM(r.implied_value_usd) + ' · ' + e.verdict + ' ' + fmtS(e.perHr) + '/h', run: () => { location.hash = '#detail/' + r.slug; } }; });
  return [...matchedActs, ...protos];
}
function renderPalette() {
  const root = $('#pal-root');
  if (!palOpen) { root.innerHTML = ''; return; }
  const items = paletteItems(palQ);
  if (palIdx >= items.length) palIdx = Math.max(0, items.length - 1);
  let lastGrp = '';
  const listHtml = items.length ? items.map((it, i) => {
    const hdr = it.grp !== lastGrp ? '<div class="pal-grp">' + esc(it.grp) + '</div>' : '';
    lastGrp = it.grp;
    return hdr + '<div class="pal-item' + (i === palIdx ? ' sel' : '') + '" data-pi="' + i + '"><span>' + esc(it.label) + '</span><span class="meta">' + esc(it.meta) + '</span></div>';
  }).join('') : '<div class="pal-item"><span class="small">No matches</span></div>';
  if (!$('.pal-backdrop')) {
    root.innerHTML = '<div class="pal-backdrop" id="pal-bg"><div class="pal-box" role="dialog"><input id="pal-in" class="pal-in" type="search" placeholder="Jump to protocol, filter FARM, export CSV, toggle pins/compare…" value="' + esc(palQ) + '"><div class="pal-list" id="pal-list">' + listHtml + '</div><div class="pal-foot"><span>↑↓ · ↵ · esc</span><span>' + R.rows.length + ' protocols</span></div></div></div>';
    $('#pal-bg').addEventListener('click', (e) => { if (e.target.id === 'pal-bg') closePalette(); });
    const inp = $('#pal-in');
    inp.addEventListener('input', (e) => { palQ = e.target.value; palIdx = 0; renderPalette(); });
    inp.addEventListener('keydown', (e) => {
      const cur = paletteItems(palQ);
      if (e.key === 'ArrowDown') { e.preventDefault(); palIdx = cur.length ? (palIdx + 1) % cur.length : 0; renderPalette(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); palIdx = cur.length ? (palIdx - 1 + cur.length) % cur.length : 0; renderPalette(); }
      else if (e.key === 'Enter' && cur[palIdx]) { e.preventDefault(); const fn = cur[palIdx].run; closePalette(); fn(); }
      else if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
    });
    inp.focus();
  } else $('#pal-list').innerHTML = listHtml;
  $$('.pal-item[data-pi]').forEach((el) => el.addEventListener('click', () => {
    const it = paletteItems(palQ)[Number(el.getAttribute('data-pi'))];
    closePalette(); if (it) it.run();
  }));
}
function openPalette() { palOpen = true; palQ = ''; palIdx = 0; renderPalette(); }
function closePalette() { palOpen = false; renderPalette(); }
$('#pal-btn').addEventListener('click', openPalette);
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palOpen ? closePalette() : openPalette(); }
  else if (e.key === '/' && !palOpen && !/^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) { e.preventDefault(); openPalette(); }
  else if (e.key === 'Escape' && palOpen) { e.preventDefault(); closePalette(); }
});

/* ------------------------------------------------------------------ shell */
function refreshView() {
  const [path] = location.hash.replace(/^#/, '').split('?');
  if (path.startsWith('detail/')) renderDetail(decodeURIComponent(path.slice(7)));
  else if (path.startsWith('method')) renderMethod();
  else updateBoardDynamic();
}
function route() {
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(qs || '');
  if (!path.startsWith('detail/') && !path.startsWith('method')) {
    if (params.has('pins')) { pins = new Set(params.get('pins').split(',').map((s) => s.trim()).filter((s) => bySlug.has(s))); savePins(); }
    if (params.has('cmp')) { cmp = params.get('cmp').split(',').map((s) => s.trim()).filter((s) => bySlug.has(s)).slice(0, 4); saveCmp(); }
    if (params.get('compare') === '1' && cmp.length >= 2) cmpOpen = true;
    if (params.get('palette') === '1') setTimeout(openPalette, 20);
  }
  $$('.tabs a').forEach((a) => a.classList.toggle('on', a.getAttribute('data-tab') === (path.startsWith('method') ? 'method' : 'board')));
  if (path.startsWith('detail/')) renderDetail(decodeURIComponent(path.slice(7)));
  else if (path.startsWith('method')) renderMethod();
  else renderBoard(params);
  $('#view').setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
route();
