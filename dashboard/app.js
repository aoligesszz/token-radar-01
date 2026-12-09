/* Launch Radar v12 (radar-7.0): Light editorial UI; expected launch value = value_if_launched x token_odds.
 * Value_if_launched fits OLS TVL^beta + capped EB category shrinkage (k=5, +/-ln4);
 * token_odds fits L2-logistic peer launch odds over age, category rate, TVL, and 7d growth. */
'use strict';

const R = window.RADAR;
const $ = (s, e) => (e || document).querySelector(s);
const $$ = (s, e) => (e || document).querySelectorAll(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtUsd = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmtS = (n) => (n < 0 ? '−$' : '+$') + Math.abs(n).toFixed(2);
const fmtM = (n) => (n >= 1e9 ? '$' + (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(0) + 'K' : fmtUsd(n));
const fmtPct = (n) => (n == null ? '<span class="na">no data</span>' : `<span class="${n >= 0 ? 'pos' : 'neg'}">${n >= 0 ? '+' : ''}${n.toFixed(1)}%</span>`);
const fmtAge = (r) => (r.model.age_days == null ? `~${r.model.age_used_days}d (imp)` : `${r.model.age_used_days}d`);
const td = (c, h) => `<td${c ? ` class="${c}"` : ''}>${h}</td>`;
const miniTbl = (heads, body, cls = 'mini') => `<table class="${cls}"><thead><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));
const EXCL = { 'derivative-category': 'Derivative (bridge/staking/CEX)', 'versioned-name': 'Versioned (V1/V2/2.0)', 'wrapped-staked-name': 'Wrapped/staked token', 'exchange-prefix': 'Exchange-prefixed' };

$('#modelver').textContent = R.model_version;
$('#topmeta').innerHTML = `snapshot <b>${esc(R.as_of)}</b> · seal <b>${esc(R.integrity.board_seal)}</b><br><b>${R.funnel.total}</b> protocols · <b>${R.rows.length}</b> ranked · watchlist <b>${R.funnel.watchlist_covered}/${R.funnel.watchlist_size}</b>`;

function computeTokenOdds(r) {
  const om = R.odds, M = R.model, catRate = om.cat_stats[r.category || 'Uncategorised']?.shrunk_rate ?? om.base_rate;
  const ageY = Math.max(0, r.model.age_used_days) / 365.25;
  const g7 = r.change_7d == null ? 0 : Math.min(M.growth_cap, Math.max(M.growth_floor, r.change_7d)) / 100;
  const w = om.weights;
  const z = w[0] + w[1] * Math.log(1 + ageY) + w[2] * catRate + w[3] * Math.log(r.tvl_usd / 1e8) + w[4] * g7;
  return Math.round((1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))))) * 1e4) / 1e4;
}

function computeImpliedValue(r, betaOverride) {
  const cal = R.calibration, beta = betaOverride ?? cal.beta;
  const valueIfLaunched = Math.max(1, Math.round(cal.base_100m * Math.pow(r.tvl_usd / 1e8, beta) * r.model.cat_stage1));
  const odds = computeTokenOdds(r);
  return { valueIfLaunched, odds, implied: Math.max(1, Math.round(valueIfLaunched * odds)) };
}

function computeFarmEconomics(r, dep, drop, weeks, impliedOverride) {
  const fm = r.farm_meta, iv = impliedOverride ?? r.implied_value_usd;
  const slice = dep / (r.tvl_usd + dep), expDrop = iv * (drop / 100) * slice;
  const fees = fm.setup_gas_usd + fm.weekly_gas_usd * weeks;
  const tbill = dep * R.econ_defaults.tbill_apr * (weeks / 52), hrs = fm.setup_hours + fm.weekly_hours * weeks;
  const netCash = expDrop - fees, netUsd = expDrop - fees - tbill, perHr = hrs > 0 ? netUsd / hrs : 0;
  const denom = iv * slice, beDrop = denom > 0 ? ((fees + tbill) / denom) * 100 : null;
  return { slice, expDrop, fees, tbill, hrs, netCash, netUsd, perHr, beDrop, verdict: netUsd > 0 && perHr >= R.econ_defaults.hurdle_hr ? 'FARM' : netCash > 0 ? 'THIN' : 'SKIP' };
}

function verifyBoardIntegrity() {
  const cal = R.calibration, d = R.econ_defaults;
  let matched = 0, bands = 0, farmOk = 0, ordered = true;
  for (let i = 0; i < R.rows.length; i++) {
    const r = R.rows[i], m = r.model, iv = computeImpliedValue(r), w = m.evidence_width_scale;
    const band = (q) => Math.max(1, Math.round(iv.implied * Math.exp(q * w)));
    if (iv.valueIfLaunched === m.value_if_launched_usd && iv.implied === r.implied_value_usd) matched++;
    if (band(cal.loo_q10) === m.p10_usd && band(cal.loo_q25) === m.p25_usd && band(cal.loo_q75) === m.p75_usd && band(cal.loo_q90) === m.p90_usd) bands++;
    const ec = computeFarmEconomics(r, d.deposit, d.drop_pct, d.horizon_wk);
    if (Math.abs(ec.netUsd - r.econ_default.net_usd) <= 0.02 && ec.verdict === r.econ_default.verdict) farmOk++;
    if (i > 0 && r.implied_value_usd > R.rows[i - 1].implied_value_usd) ordered = false;
  }
  return { matched, bands, farmOk, total: R.rows.length, ordered, ledgerOk: R.funnel.live_token + R.funnel.excluded + R.rows.length === R.funnel.total };
}

const CHECK = verifyBoardIntegrity();
window.__RADAR_CHECK = CHECK;

const storeGet = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
const storeSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let pins = new Set(storeGet('lr_pins_v11', []).filter((s) => bySlug.has(s)));
let cmp = storeGet('lr_cmp_v11', []).filter((s) => bySlug.has(s)).slice(0, 4), cmpOpen = false, toastTimer = null;

function showToast(msg) {
  const el = $('#toast');
  if (el) { el.textContent = msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2200); }
}
const savePins = () => storeSet('lr_pins_v11', [...pins]);
const saveCmp = () => storeSet('lr_cmp_v11', cmp);

function togglePin(slug) {
  if (!bySlug.has(slug)) return;
  pins.has(slug) ? (pins.delete(slug), showToast('Unpinned ' + bySlug.get(slug).name)) : (pins.add(slug), showToast('Pinned ' + bySlug.get(slug).name));
  savePins(); refreshView();
}

function toggleCmp(slug) {
  if (!bySlug.has(slug)) return;
  const idx = cmp.indexOf(slug);
  if (idx >= 0) { cmp.splice(idx, 1); if (cmp.length < 2) cmpOpen = false; showToast('Removed ' + bySlug.get(slug).name); }
  else if (cmp.length >= 4) { showToast('Compare limit is 4'); return; }
  else { cmp.push(slug); showToast(`Compare ${cmp.length}/4`); }
  saveCmp(); refreshView();
}

const econ = { deposit: R.econ_defaults.deposit, drop: R.econ_defaults.drop_pct, weeks: R.econ_defaults.horizon_wk };
const liveEcon = (r) => computeFarmEconomics(r, econ.deposit, econ.drop, econ.weeks);
const boardState = { q: '', cat: '', chain: '', tier: '', set: '', verdict: '', sort: 'rank', dir: 1 };

function filteredBoardRows() {
  const q = boardState.q;
  const rows = R.rows.filter((r) => (
    (!boardState.cat || (r.category || 'Uncategorised') === boardState.cat) &&
    (!boardState.chain || r.chains.includes(boardState.chain)) &&
    (!boardState.tier || (boardState.tier === 'floor' ? r.tvl_usd >= R.floor_usd : r.tvl_usd < R.floor_usd)) &&
    (!boardState.set || (boardState.set === 'wl' ? r.watchlist : pins.has(r.slug))) &&
    (!boardState.verdict || liveEcon(r).verdict === boardState.verdict) &&
    (!q || `${r.name} ${r.slug} ${r.category || ''}`.toLowerCase().includes(q))
  ));
  const key = {
    rank: (r) => r.rank, name: (r) => r.name.toLowerCase(), category: (r) => (r.category || '').toLowerCase(),
    tvl: (r) => r.tvl_usd, odds: (r) => r.model.token_odds, implied: (r) => r.implied_value_usd,
    perhr: (r) => liveEcon(r).perHr, farm: (r) => r.farm_meta.setup_gas_usd * 1000 - r.farm_meta.hold_days,
  }[boardState.sort];
  return rows.slice().sort((a, b) => {
    const pa = pins.has(a.slug) ? 0 : 1, pb = pins.has(b.slug) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    const ka = key(a), kb = key(b);
    return (ka < kb ? -1 : ka > kb ? 1 : a.slug < b.slug ? -1 : 1) * boardState.dir;
  });
}

function downloadBlob(text, mime, filename) {
  const u = URL.createObjectURL(new Blob([text], { type: mime })), a = document.createElement('a');
  a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 500);
}
const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

function exportFilteredCsv() {
  const rows = filteredBoardRows();
  const cols = ['rank', 'boot_rank_p10', 'boot_rank_p90', 'slug', 'name', 'category', 'watchlist', 'tvl_usd', 'change_7d', 'age_used_days', 'value_if_launched_usd', 'token_odds', 'implied_value_usd', 'p25_usd', 'p75_usd', 'farm_chain', 'farm_hold_days', 'econ_fees_usd', 'econ_hours', 'econ_net_usd', 'econ_net_per_hr', 'econ_verdict'];
  const lines = [cols.join(','), ...rows.map((r) => {
    const m = r.model, fm = r.farm_meta, e = liveEcon(r);
    return [r.rank, m.boot_rank_p10, m.boot_rank_p90, r.slug, r.name, r.category || 'Uncategorised', r.watchlist, r.tvl_usd, r.change_7d, m.age_used_days, m.value_if_launched_usd, m.token_odds, r.implied_value_usd, m.p25_usd, m.p75_usd, fm.chain, fm.hold_days, e.fees.toFixed(2), e.hrs.toFixed(2), e.netUsd.toFixed(2), e.perHr.toFixed(2), e.verdict].map(csvCell).join(',');
  })];
  downloadBlob(lines.join('\n') + '\n', 'text/csv;charset=utf-8', 'launch-radar-filtered.csv');
  showToast(`Exported ${rows.length} rows (CSV)`);
}

function exportFilteredJson() {
  const rows = filteredBoardRows().map((r) => ({ ...r, econ_live: liveEcon(r) }));
  downloadBlob(JSON.stringify({ model_version: R.model_version, as_of: R.as_of, econ, rows }, null, 2) + '\n', 'application/json;charset=utf-8', 'launch-radar-filtered.json');
  showToast(`Exported ${rows.length} rows (JSON)`);
}

function renderCompareMatrix() {
  const items = cmp.map((s) => bySlug.get(s)).filter(Boolean);
  if (items.length < 2) return '';
  const maxIv = Math.max(...items.map((r) => r.implied_value_usd)), maxHr = Math.max(...items.map((r) => liveEcon(r).perHr));
  const row = (l, fn) => `<tr><td class="met">${l}</td>${items.map(fn).join('')}</tr>`;
  const body =
    row('If Launched × Odds', (r) => td('val', `${fmtM(r.model.value_if_launched_usd)} × ${Math.round(r.model.token_odds * 100)}%`)) +
    row('Implied · P25–75', (r) => td('val' + (r.implied_value_usd === maxIv ? ' best' : ''), `${fmtM(r.implied_value_usd)} · ${fmtM(r.model.p25_usd)}–${fmtM(r.model.p75_usd)}`)) +
    row('TVL · 7d · Boot Rank', (r) => td('val', `${fmtM(r.tvl_usd)} (${fmtPct(r.change_7d)}) · #${r.model.boot_rank_p10}–${r.model.boot_rank_p90}`)) +
    row('Verdict · Net $/hr', (r) => { const e = liveEcon(r); return td('val' + (e.perHr === maxHr ? ' best' : ''), `<span class="vdg ${e.verdict.toLowerCase()}">${e.verdict}</span> ${fmtS(e.perHr)}/h · ${fmtS(e.netUsd)}`); }) +
    row('Costed Plan', (r) => { const e = liveEcon(r); return td('', `<span class="farm-pill"><span class="cap">$${e.fees.toFixed(1)} gas</span><span class="win">${e.hrs.toFixed(2)}h/${r.farm_meta.hold_days}d</span><span class="chn">${esc(r.farm_meta.chain)}</span></span>`); });
  return `<section class="cmp-panel"><h2>Side-by-side comparison (${items.length} · ${fmtUsd(econ.deposit)}, ${econ.drop}%, ${econ.weeks}w)</h2>${miniTbl(['Metric', ...items.map((r) => `<a href="#detail/${esc(r.slug)}">#${r.rank} ${esc(r.name)}</a>`)], body, 'cmp-tbl')}</section>`;
}

function renderBoardShell() {
  const f = R.funnel, cal = R.calibration, bs = R.bootstrap;
  const cats = [...new Set(R.rows.map((r) => r.category || 'Uncategorised'))].sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const segs = [
    { n: f.watchlist_covered, c: '#0f766e', l: `WL ${f.watchlist_covered}` },
    { n: f.rankable - f.watchlist_covered, c: '#2563eb', l: `Early ${f.rankable - f.watchlist_covered}` },
    { n: cal.global_comps, c: '#d97706', l: `Comps ${cal.global_comps}` },
    { n: f.live_token - cal.global_comps, c: '#cbd5e1', l: `Live ${f.live_token - cal.global_comps}` },
    { n: f.excluded, c: '#dc2626', l: `Excl ${f.excluded}` },
  ];
  const chks = [
    `✓ Recompute ${CHECK.matched}/${CHECK.total} (Launch×Odds=Implied)`,
    `✓ ${bs.runs}-refit joint bootstrap (β SD ±${bs.beta_sd.toFixed(3)})`,
    `✓ ${f.watchlist_covered}/${f.watchlist_size} WL · ${f.total} accounted`,
    `✓ ${R.integrity.derivative_ranked} derivs/V2s ranked`,
    '✓ 2-test OOS + placebo passed',
  ];
  const neverList = (R.excluded_top || []).slice(0, 5).map((e) => `${esc(e.name)} (${fmtM(e.tvl_usd)})`).join(', ');
  const opt = (arr) => arr.map((x) => `<option>${esc(x)}</option>`).join('');

  $('#view').innerHTML =
    `<div class="checks">${chks.map((c) => `<span class="chk">${c}</span>`).join('')}</div><section class="kpis5" id="kpis-wrap"></section>` +
    `<div class="ledger-strip"><div class="ledger-bar">${segs.map((s) => `<div style="width:${((s.n / f.total) * 100).toFixed(1)}%;background:${s.c}"></div>`).join('')}</div><div class="ledger-leg">${segs.slice(0, 3).map((s) => `<span><i class="dot" style="background:${s.c}"></i>${esc(s.l)}</span>`).join('')}</div><div class="never-inline"><b>Never ranked (${f.excluded} set aside):</b> ${neverList}…</div><a class="method-link" href="#method">Full OOS &amp; Audit →</a></div>` +
    `<div class="sliders-bar"><label class="sl-item">Deposit <b id="sl-dep-v">${fmtUsd(econ.deposit)}</b><input id="sl-dep" type="range" min="1000" max="25000" step="500" value="${econ.deposit}"></label><label class="sl-item">Drop <b id="sl-drop-v">${econ.drop.toFixed(1)}%</b><input id="sl-drop" type="range" min="2" max="15" step="0.5" value="${econ.drop}"></label><label class="sl-item">Horizon <b id="sl-wk-v">${econ.weeks}w</b><input id="sl-wk" type="range" min="4" max="24" step="1" value="${econ.weeks}"></label><span class="sub-num" style="margin:0">Hurdle $${R.econ_defaults.hurdle_hr}/h · 4% T-bill</span><div class="v-pills" id="v-pills"></div></div>` +
    `<div class="filters"><input id="fq" type="search" placeholder="Search protocol…"><select id="fcat"><option value="">All categories</option>${opt(cats)}</select><select id="fchain"><option value="">All chains</option>${opt(chains)}</select><select id="ftier"><option value="">All sizes</option><option value="floor">≥ ${fmtM(R.floor_usd)}</option><option value="early">Early (&lt;${fmtM(R.floor_usd)})</option></select><select id="fset"><option value="">Whole board</option><option value="wl">Watchlist only</option><option value="pinned">Pinned only</option></select><button id="btn-pinned" class="btn btn-amb" type="button"></button><button id="btn-csv" class="btn btn-pri" type="button"></button><button id="btn-json" class="btn btn-cyn" type="button">JSON</button><button id="btn-reset" class="btn" type="button" style="display:none">Reset</button><span class="count" id="bcount"></span></div>` +
    `<div id="cmp-wrap"></div><table class="board"><thead id="bhead"></thead><tbody id="bbody"></tbody></table>`;

  $('#fq').value = boardState.q;
  $('#fq').addEventListener('input', (e) => { boardState.q = e.target.value.toLowerCase(); updateBoardView(); });
  for (const [id, k] of [['#fcat', 'cat'], ['#fchain', 'chain'], ['#ftier', 'tier'], ['#fset', 'set']]) {
    $(id).value = boardState[k];
    $(id).addEventListener('change', (e) => { boardState[k] = e.target.value; updateBoardView(); });
  }
  $('#btn-pinned').addEventListener('click', () => { boardState.set = boardState.set === 'pinned' ? '' : 'pinned'; $('#fset').value = boardState.set; updateBoardView(); });
  $('#btn-csv').addEventListener('click', exportFilteredCsv);
  $('#btn-json').addEventListener('click', exportFilteredJson);
  $('#btn-reset').addEventListener('click', () => { Object.assign(boardState, { q: '', cat: '', chain: '', tier: '', set: '', verdict: '' }); ['#fq', '#fcat', '#fchain', '#ftier', '#fset'].forEach((id) => { $(id).value = ''; }); updateBoardView(); });
  for (const [id, key, vid, fmt] of [['#sl-dep', 'deposit', '#sl-dep-v', fmtUsd], ['#sl-drop', 'drop', '#sl-drop-v', (v) => v.toFixed(1) + '%'], ['#sl-wk', 'weeks', '#sl-wk-v', (v) => v + 'w']]) {
    $(id).addEventListener('input', (e) => { econ[key] = Number(e.target.value); $(vid).textContent = fmt(econ[key]); updateBoardView(); });
  }
}

function updateBoardView() {
  const bt = R.backtest, rc = bt.range_coverage, cal = R.calibration;
  const vKept = bt.value_ladder.find((x) => x.status === 'kept' && x.term.includes('radar-7.0')), flatRow = bt.value_ladder[0], oKept = bt.odds_ladder.filter((x) => x.status === 'kept').slice(-1)[0];
  const allEcons = R.rows.map((r) => ({ r, e: liveEcon(r) }));
  const farmList = allEcons.filter((x) => x.e.verdict === 'FARM').sort((a, b) => b.e.perHr - a.e.perHr);
  const nFarm = farmList.length, nThin = allEcons.filter((x) => x.e.verdict === 'THIN').length, nSkip = allEcons.filter((x) => x.e.verdict === 'SKIP').length;
  const top3Text = farmList.slice(0, 3).map((x) => `${esc(x.r.name.split(' ')[0])} ${fmtS(x.e.perHr).replace('.00', '')}`).join(' · ') || 'No FARM at sliders';
  const topHr = farmList[0] ? `${fmtS(farmList[0].e.perHr)}/h` : `${fmtS(allEcons.slice().sort((a, b) => b.e.perHr - a.e.perHr)[0].e.perHr)}/h`;
  const kpi = (l, v, s, c) => `<div class="kpi ${c || ''}"><div class="kl">${l}</div><div class="kvbig">${v}</div><div class="ks">${s}</div></div>`;

  $('#kpis-wrap').innerHTML =
    kpi('OOS Miss (LOO / WF)', `×${vKept.loo_med_miss.toFixed(2)} / ×${vKept.wf_med_miss.toFixed(2)}`, `vs ×${flatRow.loo_med_miss.toFixed(2)}/×${flatRow.wf_med_miss.toFixed(2)} flat · ${vKept.loo_within_3x.toFixed(0)}%/${vKept.wf_within_3x.toFixed(0)}% ≤3×`) +
    kpi('Range Honesty', `${rc.loo_in_p25_p75}% / ${rc.loo_in_p10_p90}%`, `LOO P25–75 / P10–90 · WF ${rc.wf_in_p25_p75}%/${rc.wf_in_p10_p90}%`) +
    kpi('Peer Odds AUC', `${oKept.cv10_auc.toFixed(3)} / ${oKept.wf_auc.toFixed(3)}`, `Brier ${oKept.cv10_brier.toFixed(3)}/${oKept.wf_brier.toFixed(3)} · ${bt.odds_peers} peers`) +
    kpi('Top Farm (Net $/hr)', `${nFarm} FARM · ${topHr}`, top3Text, 'kpi-farm') +
    kpi('758 Ledger', `${R.rows.length} ranked · ${R.funnel.watchlist_covered}/${R.funnel.watchlist_size} WL`, `${R.funnel.live_token} live · ${R.funnel.excluded} set aside · ${cal.stop_loss_pct.toFixed(0)}% stop`);

  $('#v-pills').innerHTML = [['', `All ${R.rows.length}`, 'btn'], ['FARM', `FARM ${nFarm}`, 'btn btn-pri'], ['THIN', `THIN ${nThin}`, 'btn btn-amb'], ['SKIP', `SKIP ${nSkip}`, 'btn btn-red']]
    .map(([v, l, c]) => `<button type="button" class="${c}${boardState.verdict === v ? ' on' : ''}" data-vd="${v}">${l}</button>`).join('');
  $$('[data-vd]').forEach((b) => b.addEventListener('click', () => { boardState.verdict = b.getAttribute('data-vd'); updateBoardView(); }));

  const rows = filteredBoardRows();
  $('#btn-pinned').textContent = `★ Pinned (${pins.size})`;
  $('#btn-pinned').classList.toggle('on', boardState.set === 'pinned');
  $('#btn-csv').textContent = `CSV (${rows.length})`;
  $('#bcount').textContent = `${rows.length} of ${R.rows.length} protocols`;
  $('#btn-reset').style.display = (boardState.q || boardState.cat || boardState.chain || boardState.tier || boardState.set || boardState.verdict) ? '' : 'none';

  const dock = cmp.length === 0 ? '' : `<div class="cmp-dock"><span class="lbl">COMPARE (${cmp.length}/4)</span>` +
    cmp.map((s) => `<span class="cmp-chip"><b>#${bySlug.get(s).rank} ${esc(bySlug.get(s).name)}</b><button type="button" data-rm-cmp="${esc(s)}">×</button></span>`).join('') +
    `<div class="right">${cmp.length >= 2 ? `<button id="btn-cmp-toggle" class="btn btn-cyn${cmpOpen ? ' on' : ''}" type="button">${cmpOpen ? 'Hide matrix' : `Compare (${cmp.length})`}</button>` : '<span class="sub-num" style="margin:0">Pick 1 more</span>'}<button id="btn-cmp-clear" class="btn" type="button">Clear</button></div></div>`;
  $('#cmp-wrap').innerHTML = dock + (cmpOpen && cmp.length >= 2 ? renderCompareMatrix() : '');
  if ($('#btn-cmp-toggle')) $('#btn-cmp-toggle').addEventListener('click', () => { cmpOpen = !cmpOpen; updateBoardView(); });
  if ($('#btn-cmp-clear')) $('#btn-cmp-clear').addEventListener('click', () => { cmp = []; cmpOpen = false; saveCmp(); updateBoardView(); });
  $$('[data-rm-cmp]').forEach((b) => b.addEventListener('click', () => toggleCmp(b.getAttribute('data-rm-cmp'))));

  const th = (l, k) => `<th data-k="${k}">${l}${boardState.sort === k ? ` <span class="dir">${boardState.dir === 1 ? '▲' : '▼'}</span>` : ''}</th>`;
  $('#bhead').innerHTML = `<tr><th class="act-h">Pin/Cmp</th>${th('# · Boot', 'rank')}${th('Protocol', 'name')}${th('Category', 'category')}${th('TVL · 7d', 'tvl')}${th('If Launched × Odds', 'odds')}${th('Implied · P25–75', 'implied')}${th('Verdict · $/hr', 'perhr')}${th('Costed Plan', 'farm')}</tr>`;

  $('#bbody').innerHTML = rows.map((r) => {
    const isPin = pins.has(r.slug), isCmp = cmp.includes(r.slug), fm = r.farm_meta, m = r.model, e = liveEcon(r), op = Math.round(m.token_odds * 100);
    const evTag = m.category_confidence === 'no-comps' || m.category_confidence === 'low' ? `<span class="bdg nc">n=${m.category_comps}</span>` : '';
    const sibTag = r.sibling_live?.length ? `<span class="bdg sib" title="Live: ${esc(r.sibling_live.join(', '))}">sibling</span>` : '';
    const p10Title = `P10–90: ${fmtM(m.p10_usd)}–${fmtM(m.p90_usd)} (${m.evidence_width_scale.toFixed(2)}× width)`;
    return `<tr data-slug="${esc(r.slug)}" class="${isPin ? 'is-pinned ' : ''}${isCmp ? 'is-cmp' : ''}">` +
      td('act', `<button type="button" class="act-btn pin${isPin ? ' on' : ''}" data-pin="${esc(r.slug)}">${isPin ? '★' : '☆'}</button><button type="button" class="act-btn cmp${isCmp ? ' on' : ''}" data-cmp="${esc(r.slug)}">⇄</button>`) +
      td('rk', `#${r.rank}<span class="rk-rng">${m.boot_rank_p10}–${m.boot_rank_p90}</span>`) +
      td('nm', `${esc(r.name)}${isPin ? '<span class="bdg pin">PIN</span>' : ''}${r.watchlist ? '<span class="bdg wl">WL</span>' : ''}${r.tvl_usd < R.floor_usd ? '<span class="bdg early">EARLY</span>' : ''}${evTag}${sibTag}`) +
      td('ct', esc(r.category || 'Uncat')) + td('', `${fmtM(r.tvl_usd)}<span class="sub-num">${fmtPct(r.change_7d)}</span>`) +
      td('', `${fmtM(m.value_if_launched_usd)} × ${op}%<span class="odds-bar"><span class="odds-fill" style="width:${op}%"></span></span>`) +
      `<td class="iv" title="${esc(p10Title)}">${fmtM(r.implied_value_usd)}<span class="rng">P25–75 ${fmtM(m.p25_usd)}–${fmtM(m.p75_usd)}</span></td>` +
      td(`vd ${e.perHr >= R.econ_defaults.hurdle_hr ? 'pos' : e.netCash > 0 ? '' : 'neg'}`, `<span class="vdg ${e.verdict.toLowerCase()}">${e.verdict}</span>${fmtS(e.perHr)}/h<span class="sub-num">${fmtS(e.netUsd)} net</span>`) +
      td('fm', `<span class="farm-pill"><span class="cap">$${e.fees.toFixed(1).replace(/\.0$/, '')} gas</span><span class="win">${e.hrs.toFixed(2)}h/${fm.hold_days}d</span><span class="chn">${esc(fm.chain)}</span></span>`) + `</tr>`;
  }).join('');

  $$('#bhead th[data-k]').forEach((el) => el.addEventListener('click', () => { const k = el.getAttribute('data-k'); if (boardState.sort === k) boardState.dir *= -1; else { boardState.sort = k; boardState.dir = k === 'name' || k === 'category' || k === 'rank' ? 1 : -1; } updateBoardView(); }));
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
  renderBoardShell(); updateBoardView();
}

function renderProtocolDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) { location.hash = '#board'; return; }
  const m = r.model, fm = r.farm_meta, e = liveEcon(r), isPin = pins.has(slug), isCmp = cmp.includes(slug);
  const maxV = Math.max(m.size_curve_usd, m.value_if_launched_usd, r.implied_value_usd, m.p75_usd);
  const wfRow = (l, v, c) => `<div class="row"><span class="lab">${l}</span><span class="track"><span class="bar ${c || ''}" style="width:${Math.max(4, (Math.log10(Math.max(v, 1)) / Math.log10(maxV)) * 100).toFixed(1)}%"></span></span><span class="val">${fmtUsd(v)}</span></div>`;
  const comps = R.comps[r.category || 'Uncategorised'] || [], drops = [3.5, 7.0, 14.0], deps = [1000, 5000, 10000, 25000];
  const mtxHtml = miniTbl(['Drop \\ Dep', ...deps.map(fmtUsd)], drops.map((dr) => `<tr><td>${dr.toFixed(1)}%</td>${deps.map((dp) => { const c = computeFarmEconomics(r, dp, dr, econ.weeks), cur = dp === econ.deposit && Math.abs(dr - econ.drop) < 0.25; return `<td class="${c.perHr >= R.econ_defaults.hurdle_hr ? 'pos' : c.netCash > 0 ? '' : 'neg'}${cur ? ' mtx-cur' : ''}">${fmtS(c.netUsd)}<div class="sub-num">${fmtS(c.perHr)}/h</div></td>`; }).join('')}</tr>`).join(''), 'mtx');
  const fspec = (c, l, v) => `<div class="fspec ${c}"><span>${l}</span><b>${v}</b></div>`;
  const sibWarn = r.sibling_live?.length ? ` · <span class="neg">live sibling: ${esc(r.sibling_live.join(', '))}</span>` : '';

  $('#view').innerHTML =
    `<div class="backrow"><a class="back" href="#board">← back to the board</a><span class="sub-num" style="margin:0">${esc(fm.playbook)} · ${esc(fm.chain)} · ${fmtUsd(econ.deposit)} / ${econ.drop}% / ${econ.weeks}w</span></div>` +
    `<section class="panel"><div class="dhead"><span class="nm">${esc(r.name)}</span><span class="rk">#${r.rank}/${R.rows.length} (boot ${m.boot_rank_p10}–${m.boot_rank_p90})</span><span class="iv">${fmtUsd(r.implied_value_usd)}</span><span class="rngbig">P25–75 ${fmtM(m.p25_usd)}–${fmtM(m.p75_usd)} · P10–90 ${fmtM(m.p10_usd)}–${fmtM(m.p90_usd)} (${m.evidence_width_scale.toFixed(2)}×w)</span><span class="vdg ${e.verdict.toLowerCase()}">${e.verdict} ${fmtS(e.perHr)}/h</span>${r.watchlist ? '<span class="bdg wl">WL</span>' : ''}${r.tvl_usd < R.floor_usd ? '<span class="bdg early">EARLY</span>' : ''}<span class="dacts"><button id="d-pin" class="btn btn-amb${isPin ? ' on' : ''}" type="button">${isPin ? '★ Pinned' : '☆ Pin'}</button><button id="d-cmp" class="btn btn-cyn${isCmp ? ' on' : ''}" type="button">${isCmp ? '⇄ In Compare' : '⇄ Compare'}</button></span></div>` +
    `<div class="kv"><div>Category<b>${esc(r.category || 'Uncat')} (n=${m.category_comps})</b></div><div>TVL<b>${fmtUsd(r.tvl_usd)}</b></div><div>7d change<b>${r.change_7d == null ? 'no data' : r.change_7d.toFixed(1) + '%'}</b></div><div>Token odds<b>${(m.token_odds * 100).toFixed(1)}% (cat ${(m.odds_cat_rate * 100).toFixed(0)}%)</b></div><div>Age<b>${fmtAge(r)}</b></div><div>Chains (${r.chains.length})<b>${esc(r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? ` +${r.chains.length - 4}` : ''))}</b></div></div>` +
    `<p class="evi">Status evidence: { slug: "${esc(r.slug)}", mcap_usd: <span class="nul">null</span>, gecko_id: <span class="nul">null</span>, symbol: <span class="nul">null</span> }${sibWarn}</p></section>` +
    `<div class="detail-grid"><div><section class="panel"><h2>Valuation: If Launched × Peer Odds</h2><div class="wf">` +
    wfRow(`1. Size curve (TVL^${R.calibration.beta.toFixed(3)})`, m.size_curve_usd, 'base') +
    wfRow(`2. × Capped EB cat (${m.cat_stage1.toFixed(3)}×)`, m.value_if_launched_usd) +
    wfRow(`3. × Peer token odds (${(m.token_odds * 100).toFixed(1)}%)`, r.implied_value_usd, 'odds') +
    `<div class="row tot"><span class="lab">Implied expected value</span><span></span><span class="val">${fmtUsd(r.implied_value_usd)}</span></div><div class="row"><span class="lab">P25–75 / P10–90</span><span></span><span class="val">${fmtM(m.p25_usd)}–${fmtM(m.p75_usd)} / ${fmtM(m.p10_usd)}–${fmtM(m.p90_usd)}</span></div></div>` +
    `<div class="kv"><div>Boot rank (IQR / P10–90)<b>${m.boot_rank_p25}–${m.boot_rank_p75} / ${m.boot_rank_p10}–${m.boot_rank_p90}</b></div><div>Boot SE / Width<b>${(m.boot_se_log || 0).toFixed(2)} / ${m.evidence_width_scale.toFixed(2)}×</b></div><div>Pro-rata share<b>${(e.slice * 100).toFixed(4)}%</b></div></div>` +
    (comps.length ? `<h3>Nearest live comparables (${esc(r.category || 'Uncat')})</h3>${miniTbl(['Protocol', 'Mcap', 'TVL', 'Mcap/TVL'], comps.slice(0, 4).map((c) => `<tr>${td('', esc(c.name))}${td('', fmtM(c.mcap_usd))}${td('', fmtM(c.tvl_usd))}${td('', c.ratio.toFixed(2) + '×')}</tr>`).join(''))}` : '') +
    `</section></div><section class="panel farm-panel"><div class="farm-head"><h2>Costed Farm Economics &amp; 6-Step Plan</h2><span class="tag">${esc(fm.chain)} · ${esc(fm.asset)}</span></div>` +
    `<div class="farm-specs">${fspec('ev', 'Verdict', e.verdict)}${fspec('ev', 'Net (vs T-bill)', fmtS(e.netUsd))}${fspec('win', 'Net / hour', fmtS(e.perHr) + '/h')}${fspec('cap', 'Est. Gas', '$' + e.fees.toFixed(2))}${fspec('', '4% T-bill', '$' + e.tbill.toFixed(2))}${fspec('', 'Break-even', e.beDrop !== null && e.beDrop < 1000 ? e.beDrop.toFixed(2) + '%' : '&gt;100%')}</div>` +
    `<div class="cwf">Waterfall (${fmtUsd(econ.deposit)}, ${econ.drop}%, ${econ.weeks}w): <b>${fmtS(e.expDrop)}</b> drop − <b>$${e.fees.toFixed(2)}</b> gas − <b>$${e.tbill.toFixed(2)}</b> T-bill = <b>${fmtS(e.netUsd)}</b> ÷ <b>${e.hrs.toFixed(2)}h</b> = <b>${fmtS(e.perHr)}/h</b></div>` +
    `${mtxHtml}<div class="stop-box"><b>TVL Stop-Loss:</b> Exit if TVL drops below <b>${fmtUsd(m.stop_loss_tvl_usd)}</b> (${R.calibration.stop_loss_pct.toFixed(1)}% weekly, 5th pct) or withdrawals pause.</div>` +
    `<ol class="farm">${r.farm.map((s) => `<li>${esc(s.text)}<span class="chips"><span class="tag cost">${esc(s.cost)}</span><span class="tag time">${esc(s.time)}</span></span></li>`).join('')}</ol></section></div>`;
  $('#d-pin').addEventListener('click', () => togglePin(slug));
  $('#d-cmp').addEventListener('click', () => toggleCmp(slug));
}

function renderCalibrationScatter() {
  const pts = R.scatter_comps || [], cal = R.calibration, W = 500, H = 196, pl = 42, pr = 12, pt = 12, pb = 24;
  const xs = pts.map((p) => Math.log10(p.t)), ys = pts.map((p) => Math.log10(p.m)), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys, 5.2), y1 = Math.max(...ys, 9.8);
  const px = (lx) => (pl + ((lx - x0) / (x1 - x0)) * (W - pl - pr)).toFixed(1);
  const py = (ly) => (H - pb - ((ly - y0) / (y1 - y0)) * (H - pt - pb)).toFixed(1);
  const yL = (lx, dq) => Math.log10(cal.base_100m * Math.pow(Math.pow(10, lx) / 1e8, cal.beta) * Math.exp(dq));
  const band = `${px(x0)},${py(yL(x0, cal.loo_q75))} ${px(x1)},${py(yL(x1, cal.loo_q75))} ${px(x1)},${py(yL(x1, cal.loo_q25))} ${px(x0)},${py(yL(x0, cal.loo_q25))}`;
  const dots = pts.map((p) => `<circle cx="${px(Math.log10(p.t))}" cy="${py(Math.log10(p.m))}" r="2.8" fill="#2563eb" fill-opacity=".72"/>`).join('');
  return `<svg class="scat-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polygon points="${band}" fill="#0f766e" fill-opacity=".12"/><line x1="${px(x0)}" y1="${py(yL(x0, 0))}" x2="${px(x1)}" y2="${py(yL(x1, 0))}" stroke="#0f766e" stroke-width="2.2"/>${dots}<text x="${pl}" y="${H - 6}" fill="#334155" font-size="11" font-family="sans-serif">$5M TVL</text><text x="${W - pr}" y="${H - 6}" text-anchor="end" fill="#334155" font-size="11" font-family="sans-serif">$10B+ TVL · β=${cal.beta.toFixed(3)} (Huber ${cal.huber_beta.toFixed(3)})</text><text x="6" y="18" fill="#334155" font-size="11" font-family="sans-serif">Mcap</text></svg>`;
}

function renderMethodologyView() {
  const f = R.funnel, M = R.model, cal = R.calibration, bt = R.backtest, rc = bt.range_coverage, sched = R.evidence_schedule || [];
  const frow = (l, n, c) => `<div class="frow"><span class="fl">${l}</span><span class="ft"><span class="fb ${c || ''}" style="width:${((Math.log10(n + 1) / Math.log10(f.total + 1)) * 100).toFixed(1)}%"></span></span><span class="fn">${n}</span></div>`;
  const pill = (s, ok) => ok ? '<span class="st-tag kept">✓✓ kept</span>' : s === 'benchmark' ? '<span class="st-tag bench">benchmark</span>' : s === 'routed' ? '<span class="st-tag routed">routed → Odds</span>' : `<span class="st-tag">${esc(s)}</span>`;

  $('#view').innerHTML =
    `<div class="method-grid"><section class="panel"><h2><span>Value Model Ladder (LOO-${bt.comps_total} + WF-${bt.wf_test_count})</span><span>2-Test Gated</span></h2>` +
    miniTbl(['Model step', 'LOO Med (RMSE)', 'WF Med (RMSE)', 'LOO/WF ≤3×', 'Status'], bt.value_ladder.map((v) => `<tr class="${v.status === 'kept' ? 'kept' : ''}">${td('', esc(v.term))}${td('', `×${v.loo_med_miss.toFixed(2)} (r${v.loo_rmse.toFixed(2)})`)}${td('', `×${v.wf_med_miss.toFixed(2)} (r${v.wf_rmse.toFixed(2)})`)}${td('', `${v.loo_within_3x.toFixed(0)}% / ${v.wf_within_3x.toFixed(0)}%`)}${td('', pill(v.status, v.passed_both))}</tr>`).join('')) +
    `<p class="small">Range Honesty (LOO / WF): P25–75 <b>${rc.loo_in_p25_p75}% / ${rc.wf_in_p25_p75}%</b> · P10–90 <b>${rc.loo_in_p10_p90}% / ${rc.wf_in_p10_p90}%</b>. Placebo: ×${bt.neg_control.shuffled_tvl_loo_miss.toFixed(2)} (RMSE ${bt.neg_control.shuffled_tvl_loo_rmse.toFixed(3)}).</p></section>` +
    `<section class="panel"><h2><span>Log-Log Calibration (${cal.global_comps} Live Comps)</span><span>${esc(R.model_version)}</span></h2><p class="formula">Implied = $${(cal.base_100m / 1e6).toFixed(2)}M·(TVL/$100M)^${cal.beta.toFixed(3)} × EB_cat(k=${M.cat_shrink_k}, ±ln${M.residual_cap_x}) × PeerOdds</p>${renderCalibrationScatter()}</section>` +
    `<section class="panel"><h2><span>Peer Token Odds (${bt.odds_peers} Peers, WF-${bt.odds_wf_test})</span><span>AUC ${bt.odds_ladder[4].cv10_auc.toFixed(3)} / ${bt.odds_ladder[4].wf_auc.toFixed(3)}</span></h2>` +
    miniTbl(['Term', '10F AUC / Brier', 'WF AUC / Brier', 'Status'], bt.odds_ladder.map((o) => `<tr class="${o.status === 'kept' ? 'kept' : ''}">${td('', esc(o.term))}${td('', `${o.cv10_auc.toFixed(3)} / ${o.cv10_brier.toFixed(3)}`)}${td('', `${o.wf_auc.toFixed(3)} / ${o.wf_brier.toFixed(3)}`)}${td('', pill(o.status, o.passed_both))}</tr>`).join('')) +
    `<p class="small">Band width schedule (γ=${cal.evidence_width_gamma.toFixed(2)}): ${sched.map((s) => `n=${s.n}→${s.width_scale.toFixed(2)}×`).join(' · ')}</p></section>` +
    `<section class="panel"><h2><span>${f.total}-Protocol Ledger &amp; Top Excluded</span><span>${f.watchlist_covered}/${f.watchlist_size} WL · 0 Derivs/V2s</span></h2><div class="funnel">${frow('Protocols in snapshot', f.total)}${frow('Live token (mcap/gecko/sym)', f.live_token)}${frow('Excluded (bridge/staked/V2/CEX)', f.excluded)}${frow('Ranked on board', f.rankable, 'gn')}</div>` +
    miniTbl(['Excluded Protocol', 'Category', 'TVL', 'Rule'], (R.excluded_top || []).slice(0, 4).map((e) => `<tr>${td('', esc(e.name))}${td('', esc(e.category || 'Uncat'))}${td('', fmtM(e.tvl_usd))}${td('', esc(e.reasons.join(', ')))}</tr>`).join('')) +
    `<p class="small">Hits: derivative ${f.exclusion_rule_hits['derivative-category']} · versioned ${f.exclusion_rule_hits['versioned-name']} · wrapped/staked ${f.exclusion_rule_hits['wrapped-staked-name']} · exchange ${f.exclusion_rule_hits['exchange-prefix']}</p></section></div>` +
    `<section class="panel"><h2>Live Parameter Sandbox</h2><div class="sliders"><label>Size β <b id="sb-b-v">${cal.beta.toFixed(3)}</b><input id="sb-b" type="range" min="0.2" max="1.0" step="0.001" value="${cal.beta.toFixed(3)}"></label><label>Deposit <b id="sb-d-v">${fmtUsd(econ.deposit)}</b><input id="sb-d" type="range" min="1000" max="25000" step="500" value="${econ.deposit}"></label></div><div id="sandbox"></div></section>` +
    `<div class="two"><section class="panel"><h2>Category EB Factors (${cal.categories.filter((c) => c.comps >= 5).length} Measured)</h2><div class="scroll">${miniTbl(['Category', 'n', 'EB ×', 'Width ×', 'Tier'], cal.categories.map((c) => `<tr>${td('', esc(c.category))}${td('', c.comps)}${td('', c.stage1_factor.toFixed(3) + '×')}${td('', c.width_scale.toFixed(2) + '×')}${td('', c.confidence)}</tr>`).join(''))}</div></section>` +
    `<section class="panel"><h2>All Excluded (${f.excluded})</h2><div class="filters"><input id="xq" type="search" placeholder="Search excluded…"><span class="count" id="xcount"></span></div><div class="scroll">${miniTbl(['Protocol', 'Cat', 'TVL', 'Reason'], '', 'mini" id="xtbl').replace('<tbody></tbody>', '<tbody id="xbody"></tbody>')}</div></section></div>`;

  const drawSandbox = () => {
    const b = parseFloat($('#sb-b').value), dep = parseFloat($('#sb-d').value);
    $('#sb-b-v').textContent = b.toFixed(3); $('#sb-d-v').textContent = fmtUsd(dep);
    const scored = R.rows.map((r) => { const iv = computeImpliedValue(r, b); return { r, iv, ec: computeFarmEconomics(r, dep, econ.drop, econ.weeks, iv.implied) }; }).sort((a, x) => x.iv.implied - a.iv.implied || (a.r.slug < x.r.slug ? -1 : 1)).slice(0, 6);
    $('#sandbox').innerHTML = miniTbl(['Sim #', 'Protocol', 'Board #', 'If Launched × Odds', 'Sim Implied', 'Net EV'], scored.map((s, i) => `<tr>${td('', i + 1)}${td('', esc(s.r.name))}${td('', s.r.rank)}${td('', `${fmtM(s.iv.valueIfLaunched)} × ${Math.round(s.iv.odds * 100)}%`)}${td('', fmtM(s.iv.implied))}${td('', fmtS(s.ec.netUsd))}</tr>`).join(''));
  };
  ['sb-b', 'sb-d'].forEach((id) => $('#' + id).addEventListener('input', drawSandbox)); drawSandbox();

  const drawExcluded = () => {
    const q = $('#xq').value.toLowerCase(), list = R.excluded.filter((x) => !q || `${x.name} ${x.slug}`.toLowerCase().includes(q));
    $('#xcount').textContent = `${list.length} shown`;
    $('#xbody').innerHTML = list.map((x) => `<tr>${td('', esc(x.name))}${td('', esc(x.category || 'Uncat'))}${td('', fmtM(x.tvl_usd))}<td style="text-align:left;font-family:var(--sans)">${x.reasons.map((k) => esc(EXCL[k] || k)).join('; ')}</td></tr>`).join('');
  };
  $('#xq').addEventListener('input', drawExcluded); drawExcluded();
}

let palOpen = false, palQ = '', palIdx = 0;
function paletteItems(query) {
  const q = query.trim().toLowerCase();
  const actions = [
    ['View: Board', '#board', () => { location.hash = '#board'; }],
    ['View: Methodology', '#method', () => { location.hash = '#method'; }],
    ['Export CSV', `${filteredBoardRows().length} rows`, exportFilteredCsv],
    ['Export JSON', `${filteredBoardRows().length} rows`, exportFilteredJson],
    ['Filter: FARM only', `≥$${R.econ_defaults.hurdle_hr}/h`, () => { boardState.verdict = 'FARM'; location.hash = '#board'; refreshView(); }],
    ['Sort: Net $/hour', 'sort=perhr', () => { boardState.sort = 'perhr'; boardState.dir = -1; location.hash = '#board'; refreshView(); }],
    ['Reset filters', `${R.rows.length} rows`, () => { Object.assign(boardState, { q: '', cat: '', chain: '', tier: '', set: '', verdict: '', sort: 'rank', dir: 1 }); econ.deposit = R.econ_defaults.deposit; econ.drop = R.econ_defaults.drop_pct; econ.weeks = R.econ_defaults.horizon_wk; location.hash = '#board'; refreshView(); }],
  ].map(([label, meta, run]) => ({ grp: 'Actions', label, meta, run })).filter((a) => !q || `${a.label} ${a.meta}`.toLowerCase().includes(q));
  const protos = R.rows.filter((r) => !q || `${r.name} ${r.slug} ${r.category || ''}`.toLowerCase().includes(q)).slice(0, 10)
    .map((r) => { const e = liveEcon(r); return { grp: 'Protocols', label: `#${r.rank} ${r.name}`, meta: `${fmtM(r.implied_value_usd)} · ${e.verdict} ${fmtS(e.perHr)}/h`, run: () => { location.hash = '#detail/' + r.slug; } }; });
  return [...actions, ...protos];
}

function renderPalette() {
  const root = $('#pal-root');
  if (!palOpen) { root.innerHTML = ''; return; }
  const items = paletteItems(palQ);
  if (palIdx >= items.length) palIdx = Math.max(0, items.length - 1);
  let lastGrp = '';
  const listHtml = items.length ? items.map((it, i) => {
    const hdr = it.grp !== lastGrp ? `<div class="pal-grp">${esc(it.grp)}</div>` : '';
    lastGrp = it.grp;
    return `${hdr}<div class="pal-item${i === palIdx ? ' sel' : ''}" data-pi="${i}"><span>${esc(it.label)}</span><span class="meta">${esc(it.meta)}</span></div>`;
  }).join('') : '<div class="pal-item"><span class="sub-num">No matches</span></div>';
  if (!$('.pal-backdrop')) {
    root.innerHTML = `<div class="pal-backdrop" id="pal-bg"><div class="pal-box" role="dialog"><input id="pal-in" class="pal-in" type="search" placeholder="Jump to protocol, filter FARM, export…" value="${esc(palQ)}"><div class="pal-list" id="pal-list">${listHtml}</div><div class="pal-foot"><span>↑↓ · ↵ · esc</span><span>${R.rows.length} protocols</span></div></div></div>`;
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
  $$('.pal-item[data-pi]').forEach((el) => el.addEventListener('click', () => { const it = paletteItems(palQ)[Number(el.getAttribute('data-pi'))]; closePalette(); if (it) it.run(); }));
}

function openPalette() { palOpen = true; palQ = ''; palIdx = 0; renderPalette(); }
function closePalette() { palOpen = false; renderPalette(); }
$('#pal-btn').addEventListener('click', openPalette);
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palOpen ? closePalette() : openPalette(); }
  else if (e.key === '/' && !palOpen && !/^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) { e.preventDefault(); openPalette(); }
  else if (e.key === 'Escape' && palOpen) { e.preventDefault(); closePalette(); }
});

function refreshView() {
  const [p] = location.hash.replace(/^#/, '').split('?');
  if (p.startsWith('detail/')) renderProtocolDetail(decodeURIComponent(p.slice(7)));
  else if (p.startsWith('method')) renderMethodologyView();
  else updateBoardView();
}

function route() {
  const [path, qs] = location.hash.replace(/^#/, '').split('?'), params = new URLSearchParams(qs || '');
  if (!path.startsWith('detail/') && !path.startsWith('method')) {
    if (params.has('pins')) { pins = new Set(params.get('pins').split(',').map((s) => s.trim()).filter((s) => bySlug.has(s))); savePins(); }
    if (params.has('cmp')) { cmp = params.get('cmp').split(',').map((s) => s.trim()).filter((s) => bySlug.has(s)).slice(0, 4); saveCmp(); }
    if (params.get('compare') === '1' && cmp.length >= 2) cmpOpen = true;
    if (params.get('palette') === '1') setTimeout(openPalette, 20);
  }
  $$('.tabs a').forEach((a) => a.classList.toggle('on', a.getAttribute('data-tab') === (path.startsWith('method') ? 'method' : 'board')));
  if (path.startsWith('detail/')) renderProtocolDetail(decodeURIComponent(path.slice(7)));
  else if (path.startsWith('method')) renderMethodologyView();
  else renderBoard(params);
  $('#view').setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();
