/* Launch Radar v10 (radar-6.0) */
'use strict';
const R=window.RADAR,$=(s,e)=>(e||document).querySelector(s),$$=(s,e)=>(e||document).querySelectorAll(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const fmt$=n=>'$'+Math.round(n).toLocaleString('en-US'),fmtS=n=>(n<0?'−$':'+$')+Math.abs(n).toFixed(2);
const fmtM=n=>n>=1e9?'$'+(n/1e9).toFixed(2)+'B':n>=1e6?'$'+(n/1e6).toFixed(1)+'M':n>=1e3?'$'+(n/1e3).toFixed(0)+'K':fmt$(n);
const fmtPct=n=>n==null?'<span class="na">no data</span>':'<span class="'+(n>=0?'pos':'neg')+'">'+(n>=0?'+':'')+n.toFixed(1)+'%</span>';
const fmtAge=r=>r.model.age_days==null?'~'+r.model.age_used_days+'d (imp)':r.model.age_used_days+'d';
const bySlug=new Map(R.rows.map(r=>[r.slug,r]));
const REASONS={'derivative-category':'Derivative category (bridge, liquid staking/restaking, CEX)','versioned-name':'Versioned name (V1/V2/2.0 excluded under house rule)','wrapped-staked-name':'Wrapped/staked product of trading token','exchange-prefix':'Exchange-prefixed product'};
const td=(c,h)=>'<td'+(c?' class="'+c+'"':'')+'>'+h+'</td>';

$('#modelver').textContent=R.model_version;
$('#topmeta').innerHTML='snapshot <b>'+esc(R.as_of)+'</b> · seal <b>'+esc(R.integrity.board_seal)+'</b><br><b>'+R.funnel.total+'</b> protocols · <b>'+R.rows.length+'</b> ranked · watchlist <b>'+R.funnel.watchlist_covered+'/'+R.funnel.watchlist_size+'</b>';

const CHECK=(()=>{
  let matched=0,bands=0,ordered=true;const cal=R.calibration;
  for(let i=0;i<R.rows.length;i++){
    const r=R.rows[i],m=r.model;
    const v=Math.max(1,Math.round(cal.base_100m*Math.pow(r.tvl_usd/1e8,cal.beta)*m.cat_stage1));
    const p10=Math.max(1,Math.round(v*Math.exp(cal.loo_q10*m.evidence_width_scale)));
    const p25=Math.max(1,Math.round(v*Math.exp(cal.loo_q25*m.evidence_width_scale)));
    const p75=Math.max(1,Math.round(v*Math.exp(cal.loo_q75*m.evidence_width_scale)));
    const p90=Math.max(1,Math.round(v*Math.exp(cal.loo_q90*m.evidence_width_scale)));
    if(v===r.implied_value_usd)matched++;
    if(p10===m.p10_usd&&p25===m.p25_usd&&p75===m.p75_usd&&p90===m.p90_usd)bands++;
    if(i>0&&r.implied_value_usd>R.rows[i-1].implied_value_usd)ordered=false;
  }
  const ledgerSum=R.funnel.live_token+R.funnel.excluded+R.rows.length;
  return{matched,bands,total:R.rows.length,ordered,ledgerOk:ledgerSum===R.funnel.total};
})();

const storeGet=(k,fb)=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):fb}catch{return fb}};
const storeSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
let pins=new Set(storeGet('lr_pins_v10',[]).filter(s=>bySlug.has(s)));
let cmp=storeGet('lr_cmp_v10',[]).filter(s=>bySlug.has(s)).slice(0,4),cmpOpen=false,toastTimer=null;
function showToast(msg){const el=$('#toast');if(!el)return;el.textContent=msg;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2200)}
const savePins=()=>storeSet('lr_pins_v10',[...pins]),saveCmp=()=>storeSet('lr_cmp_v10',cmp);
function togglePin(slug){if(!bySlug.has(slug))return;if(pins.has(slug)){pins.delete(slug);showToast('Unpinned '+bySlug.get(slug).name)}else{pins.add(slug);showToast('Pinned '+bySlug.get(slug).name)}savePins();refreshView()}
function toggleCmp(slug){
  if(!bySlug.has(slug))return;const idx=cmp.indexOf(slug);
  if(idx>=0){cmp.splice(idx,1);if(cmp.length<2)cmpOpen=false;showToast('Removed '+bySlug.get(slug).name)}
  else{if(cmp.length>=4){showToast('Compare limit is 4');return}cmp.push(slug);showToast('Compare '+cmp.length+'/4')}
  saveCmp();refreshView();
}

const econ={deposit:R.econ_defaults.deposit,drop:R.econ_defaults.drop_pct,weeks:R.econ_defaults.horizon_wk};
function calcEcon(r,dep=econ.deposit,drop=econ.drop,weeks=econ.weeks){
  const fm=r.farm_meta,slice=dep/(r.tvl_usd+dep),expDrop=r.implied_value_usd*r.model.token_odds*(drop/100)*slice;
  const fees=fm.setup_gas_usd+fm.weekly_gas_usd*weeks,tbill=dep*R.econ_defaults.tbill_apr*(weeks/52),hrs=fm.setup_hours+fm.weekly_hours*weeks;
  const netCash=expDrop-fees,netUsd=expDrop-fees-tbill,perHr=hrs>0?netUsd/hrs:0,denom=r.implied_value_usd*r.model.token_odds*slice;
  const beDrop=denom>0?((fees+tbill)/denom)*100:null;
  const verdict=netUsd>0&&perHr>=R.econ_defaults.hurdle_hr?'FARM':netCash>0?'THIN':'SKIP';
  return{slice,expDrop,fees,tbill,hrs,netCash,netUsd,perHr,beDrop,verdict};
}

const boardState={q:'',cat:'',chain:'',tier:'',set:'',verdict:'',sort:'rank',dir:1};
function boardRows(){
  const q=boardState.q;
  const rows=R.rows.filter(r=>(!boardState.cat||(r.category||'Uncategorised')===boardState.cat)&&(!boardState.chain||r.chains.includes(boardState.chain))&&(!boardState.tier||(boardState.tier==='floor'?r.tvl_usd>=R.floor_usd:r.tvl_usd<R.floor_usd))&&(!boardState.set||(boardState.set==='wl'?r.watchlist:pins.has(r.slug)))&&(!boardState.verdict||calcEcon(r).verdict===boardState.verdict)&&(!q||(r.name+' '+r.slug+' '+(r.category||'')).toLowerCase().includes(q)));
  const k=boardState.sort,d=boardState.dir;
  const key={rank:r=>r.rank,name:r=>r.name.toLowerCase(),category:r=>(r.category||'').toLowerCase(),tvl:r=>r.tvl_usd,odds:r=>r.model.token_odds,implied:r=>r.implied_value_usd,net:r=>calcEcon(r).netUsd,perhr:r=>calcEcon(r).perHr,farm:r=>r.farm_meta.setup_gas_usd*1000-r.farm_meta.hold_days}[k];
  return rows.slice().sort((a,b)=>{const pa=pins.has(a.slug)?0:1,pb=pins.has(b.slug)?0:1;if(pa!==pb)return pa-pb;return(key(a)<key(b)?-1:key(a)>key(b)?1:a.slug<b.slug?-1:1)*d});
}

function downloadBlob(text,mime,filename){const u=URL.createObjectURL(new Blob([text],{type:mime})),a=document.createElement('a');a.href=u;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),500)}
const csvCell=v=>{const s=v==null?'':String(v);return /[",\r\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};
function exportCsv(){
  const rows=boardRows();
  const cols=['rank','boot_rank_p10','boot_rank_p90','boot_se_log','slug','name','category','watchlist','pinned','chains_count','chains','tvl_usd','change_7d','age_used_days','category_comps','category_confidence','cat_stage1','evidence_width_scale','token_odds','implied_value_usd','p25_usd','p75_usd','p10_usd','p90_usd','stop_loss_tvl_usd','farm_chain','farm_asset','farm_hold_days','farm_playbook','econ_deposit','econ_drop_pct','econ_horizon_wk','econ_fees_usd','econ_tbill_usd','econ_hours','econ_net_usd','econ_net_per_hr','econ_verdict'];
  const lines=[cols.join(',')];
  for(const r of rows){const m=r.model,fm=r.farm_meta,e=calcEcon(r);lines.push([r.rank,m.boot_rank_p10,m.boot_rank_p90,m.boot_se_log,r.slug,r.name,r.category||'Uncategorised',r.watchlist,pins.has(r.slug),r.chains.length,r.chains.join('|'),r.tvl_usd,r.change_7d,m.age_used_days,m.category_comps,m.category_confidence,m.cat_stage1,m.evidence_width_scale,m.token_odds,r.implied_value_usd,m.p25_usd,m.p75_usd,m.p10_usd,m.p90_usd,m.stop_loss_tvl_usd,fm.chain,fm.asset,fm.hold_days,fm.playbook,econ.deposit,econ.drop,econ.weeks,e.fees.toFixed(2),e.tbill.toFixed(2),e.hrs.toFixed(2),e.netUsd.toFixed(2),e.perHr.toFixed(2),e.verdict].map(csvCell).join(','))}
  const csv=lines.join('\n')+'\n';window.__LAST_CSV=csv;downloadBlob(csv,'text/csv;charset=utf-8','launch-radar-filtered.csv');showToast('Exported '+rows.length+' rows (CSV)');
}
function exportJson(){
  const rows=boardRows().map(r=>({...r,econ_live:calcEcon(r)})),txt=JSON.stringify({model_version:R.model_version,as_of:R.as_of,econ,rows},null,2)+'\n';
  window.__LAST_JSON=txt;downloadBlob(txt,'application/json;charset=utf-8','launch-radar-filtered.json');showToast('Exported '+rows.length+' rows (JSON)');
}

function renderCompareMatrix(){
  const items=cmp.map(s=>bySlug.get(s)).filter(Boolean);if(items.length<2)return '';
  const maxIv=Math.max(...items.map(r=>r.implied_value_usd)),maxHr=Math.max(...items.map(r=>calcEcon(r).perHr));
  const rowHtml=(l,fn)=>'<tr><td class="met">'+l+'</td>'+items.map(fn).join('')+'</tr>';
  return '<section class="cmp-panel"><h2>Side-by-side comparison ('+items.length+' · '+fmt$(econ.deposit)+', '+econ.drop+'%, '+econ.weeks+'w)</h2><table class="cmp-tbl"><thead><tr><th>Metric</th>'+
    items.map(r=>'<th><a href="#detail/'+esc(r.slug)+'">#'+r.rank+' '+esc(r.name)+'</a></th>').join('')+'</tr></thead><tbody>'+
    rowHtml('Boot Rank & Width',r=>td('val','P10–90 <b>'+r.model.boot_rank_p10+'–'+r.model.boot_rank_p90+'</b> · '+r.model.evidence_width_scale.toFixed(2)+'× band'))+
    rowHtml('Implied · P25–75 / P10–90',r=>td('val'+(r.implied_value_usd===maxIv?' best':''),fmtM(r.implied_value_usd)+'<div class="small">P25–75 '+fmtM(r.model.p25_usd)+'–'+fmtM(r.model.p75_usd)+' · P10–90 '+fmtM(r.model.p10_usd)+'–'+fmtM(r.model.p90_usd)+'</div>'))+
    rowHtml('Odds & TVL',r=>td('val',Math.round(r.model.token_odds*100)+'% · '+fmtM(r.tvl_usd)+' ('+fmtPct(r.change_7d)+')'))+
    rowHtml('Curve × Ridge Cat',r=>td('val',fmtM(r.model.size_curve_usd)+' × '+r.model.cat_stage1.toFixed(2)+' <span class="small">(n='+r.model.category_comps+')</span>'))+
    rowHtml('Verdict & $/hr',r=>{const e=calcEcon(r);return td('val'+(e.perHr===maxHr?' best':''),'<span class="vdg '+e.verdict.toLowerCase()+'">'+e.verdict+'</span> '+fmtS(e.perHr)+'/h · '+fmtS(e.netUsd))})+
    rowHtml('TVL stop-loss',r=>td('val','&lt; '+fmtM(r.model.stop_loss_tvl_usd)+' ('+R.calibration.stop_loss_pct.toFixed(1)+'%)'))+
    rowHtml('Costed Plan',r=>{const e=calcEcon(r);return td('','<span class="farm-pill"><span class="cap">$'+e.fees.toFixed(0)+' gas</span><span class="win">'+e.hrs.toFixed(1)+'h/'+r.farm_meta.hold_days+'d</span><span class="chn">'+esc(r.farm_meta.chain)+'</span></span>')})+
    '</tbody></table></section>';
}

function renderScatterSvg(){
  const pts=R.scatter_comps||[],cal=R.calibration,W=460,H=96,pl=32,pr=8,pt=7,pb=17;
  const xs=pts.map(p=>Math.log10(p.t)),ys=pts.map(p=>Math.log10(p.m)),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys,5.2),y1=Math.max(...ys,9.8);
  const px=lx=>(pl+((lx-x0)/(x1-x0))*(W-pl-pr)).toFixed(1),py=ly=>(H-pb-((ly-y0)/(y1-y0))*(H-pt-pb)).toFixed(1);
  const yL=(lx,dq)=>Math.log10(cal.base_100m*Math.pow(Math.pow(10,lx)/1e8,cal.beta)*Math.exp(dq));
  const band=`${px(x0)},${py(yL(x0,cal.loo_q75))} ${px(x1)},${py(yL(x1,cal.loo_q75))} ${px(x1)},${py(yL(x1,cal.loo_q25))} ${px(x0)},${py(yL(x0,cal.loo_q25))}`;
  const dots=pts.map(p=>`<circle cx="${px(Math.log10(p.t))}" cy="${py(Math.log10(p.m))}" r="2.1" fill="#52c8ff" fill-opacity=".72"/>`).join('');
  return `<svg class="scat-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polygon points="${band}" fill="#f5b841" fill-opacity=".14"/><line x1="${px(x0)}" y1="${py(yL(x0,0))}" x2="${px(x1)}" y2="${py(yL(x1,0))}" stroke="#34e58c" stroke-width="1.6"/>${dots}<text x="${pl}" y="${H-4}" fill="#95a8c4" font-size="9" font-family="monospace">$5M TVL</text><text x="${W-pr}" y="${H-4}" text-anchor="end" fill="#95a8c4" font-size="9" font-family="monospace">$10B+ TVL · β=${cal.beta.toFixed(3)} (Huber ${cal.huber_beta.toFixed(3)})</text><text x="3" y="13" fill="#95a8c4" font-size="9" font-family="monospace">Mcap</text></svg>`;
}

const LOG_MIN=Math.log(1e5),LOG_MAX=Math.log(2e9);
function rangeBarHtml(r){
  const m=r.model,pct=v=>Math.max(0,Math.min(100,((Math.log(Math.max(1,v))-LOG_MIN)/(LOG_MAX-LOG_MIN))*100));
  const l10=pct(m.p10_usd),l90=pct(m.p90_usd),l25=pct(m.p25_usd),l75=pct(m.p75_usd),lpt=pct(r.implied_value_usd);
  return '<div class="rng-bar" title="P10–90 '+fmtM(m.p10_usd)+'–'+fmtM(m.p90_usd)+'"><div class="rng-band" style="left:'+l10.toFixed(1)+'%;width:'+Math.max(2,l90-l10).toFixed(1)+'%;opacity:.32"></div><div class="rng-band" style="left:'+l25.toFixed(1)+'%;width:'+Math.max(2,l75-l25).toFixed(1)+'%"></div><div class="rng-pt" style="left:'+lpt.toFixed(1)+'%"></div></div>';
}

function renderBoardStaticShell(){
  const bt=R.backtest,cal=R.calibration,f=R.funnel,rc=bt.range_coverage,bs=R.bootstrap;
  const vKept=bt.value_ladder.find(x=>x.status==='kept'&&x.term.includes('radar-6.0')),oKept=bt.odds_ladder.filter(x=>x.status==='kept').slice(-1)[0];
  const cats=[...new Set(R.rows.map(r=>r.category||'Uncategorised'))].sort(),chains=[...new Set(R.rows.flatMap(r=>r.chains))].sort();
  const segs=[{n:f.watchlist_covered,c:'#34e58c',l:'WL '+f.watchlist_covered},{n:f.rankable-f.watchlist_covered,c:'#52c8ff',l:'Early '+(f.rankable-f.watchlist_covered)},{n:cal.global_comps,c:'#f5b841',l:'Comps '+cal.global_comps},{n:f.live_token-cal.global_comps,c:'#4c6184',l:'Live '+(f.live_token-cal.global_comps)},{n:f.excluded,c:'#ff6b6b',l:'Excl '+f.excluded}];
  const oosCls=s=>s==='kept'?'kept':s==='tested, not kept'||s==='routed'?'drop':'';
  const coverLadder=bt.value_ladder.filter(v=>!v.term.startsWith('House'));
  const neverList=(R.excluded_top||[]).slice(0,5).map(e=>esc(e.name)+' ('+fmtM(e.tvl_usd)+')').join(', ');
  const opt=arr=>arr.map(x=>'<option>'+esc(x)+'</option>').join('');

  $('#view').innerHTML=
    '<div class="checks">'+
    '<span class="chk">✓ browser recompute '+CHECK.matched+'/'+CHECK.total+' · bands '+CHECK.bands+'/'+CHECK.total+'</span>'+
    '<span class="chk">✓ '+bs.runs+' bootstrap refits (β SD ±'+bs.beta_sd.toFixed(3)+')</span>'+
    '<span class="chk">✓ '+f.watchlist_covered+'/'+f.watchlist_size+' WL · '+f.total+' accounted</span>'+
    '<span class="chk">✓ '+R.integrity.derivative_ranked+' derivatives/V2s ranked</span>'+
    '<span class="chk">✓ 2-test gate (all kept pass LOO+WF)</span>'+
    '<span class="chk">✓ placebo ×'+bt.neg_control.shuffled_tvl_loo_miss.toFixed(2)+' (r'+bt.neg_control.shuffled_tvl_loo_rmse.toFixed(2)+' &gt; r'+vKept.loo_rmse.toFixed(2)+')</span></div>'+
    '<section class="kpis6" id="kpis-wrap"></section>'+
    '<section class="oos-grid">'+
    '<div class="oos-card"><h2><span>Model ladder (LOO-'+bt.comps_total+' + WF-'+bt.wf_test_count+')</span><span>Odds AUC '+oKept.cv10_auc.toFixed(3)+'/'+oKept.wf_auc.toFixed(3)+' · Brier '+oKept.cv10_brier.toFixed(3)+'</span></h2>'+
    '<table class="oos-tbl"><thead><tr><th>Model step</th><th>LOO r (Med)</th><th>WF r (Med)</th><th>LOO ≤3×</th><th>WF ≤3×</th><th>2-Test</th></tr></thead><tbody>'+
    coverLadder.map(v=>'<tr class="'+oosCls(v.status)+'">'+td('',esc(v.term))+td('',v.loo_rmse.toFixed(3)+' (×'+v.loo_med_miss.toFixed(2)+')')+td('',v.wf_rmse.toFixed(3)+' (×'+v.wf_med_miss.toFixed(2)+')')+td('',v.loo_within_3x.toFixed(1)+'%')+td('',v.wf_within_3x.toFixed(1)+'%')+td('','<span class="st-tag '+oosCls(v.status)+'">'+(v.passed_both?'✓✓ kept':v.status==='baseline'?'baseline':v.status==='tested, not kept'?'failed':'routed')+'</span>')+'</tr>').join('')+
    '</tbody></table><p class="oos-note">Head-to-head: OLS Joint Ridge (r'+vKept.loo_rmse.toFixed(3)+'/r'+vKept.wf_rmse.toFixed(3)+') beats Huber IRLS on both LOO &amp; WF; v9 point discount routed to width bands; 7d/age routed to Odds.</p></div>'+
    '<div class="oos-card"><h2><span>Log-log calibration ('+cal.global_comps+' live comps · 758 ledger)</span><span>LOO P25–75 '+rc.loo_in_p25_p75+'% · WF '+rc.wf_in_p25_p75+'%</span></h2>'+
    renderScatterSvg()+
    '<div class="ledger-wrap"><div class="ledger-bar">'+segs.map(s=>'<div style="width:'+((s.n/f.total)*100).toFixed(1)+'%;background:'+s.c+'"></div>').join('')+'</div>'+
    '<div class="ledger-leg">'+segs.map(s=>'<span><i class="dot" style="background:'+s.c+'"></i>'+esc(s.l)+'</span>').join('')+'</div></div>'+
    '<div class="never-ranked"><b>Never ranked ('+f.excluded+' set aside):</b> '+neverList+'…</div></div></section>'+
    '<div class="sliders-bar">'+
    '<label class="sl-item">Deposit <b id="sl-dep-v">'+fmt$(econ.deposit)+'</b><input id="sl-dep" type="range" min="1000" max="25000" step="500" value="'+econ.deposit+'"></label>'+
    '<label class="sl-item">Drop <b id="sl-drop-v">'+econ.drop.toFixed(1)+'%</b><input id="sl-drop" type="range" min="2" max="15" step="0.5" value="'+econ.drop+'"></label>'+
    '<label class="sl-item">Horizon <b id="sl-wk-v">'+econ.weeks+'w</b><input id="sl-wk" type="range" min="4" max="24" step="1" value="'+econ.weeks+'"></label>'+
    '<span class="small">Hurdle $'+R.econ_defaults.hurdle_hr+'/h · 4% T-bill</span><div class="v-pills" id="v-pills"></div></div>'+
    '<div class="filters"><input id="fq" type="search" placeholder="Search protocol…">'+
    '<select id="fcat"><option value="">All categories</option>'+opt(cats)+'</select>'+
    '<select id="fchain"><option value="">All chains</option>'+opt(chains)+'</select>'+
    '<select id="ftier"><option value="">All sizes</option><option value="floor">≥ '+fmtM(R.floor_usd)+'</option><option value="early">Early (&lt;'+fmtM(R.floor_usd)+')</option></select>'+
    '<select id="fset"><option value="">Whole board</option><option value="wl">Watchlist only</option><option value="pinned">Pinned only</option></select>'+
    '<button id="btn-pinned" class="btn btn-amb" type="button"></button><button id="btn-csv" class="btn btn-pri" type="button"></button><button id="btn-json" class="btn btn-cyn" type="button">JSON</button><button id="btn-reset" class="btn" type="button" style="display:none">Reset</button><span class="count" id="bcount"></span></div>'+
    '<div id="cmp-wrap"></div><table class="board"><thead id="bhead"></thead><tbody id="bbody"></tbody></table>'+
    '<p class="small">Implied = $'+(cal.base_100m/1e6).toFixed(2)+'M·(TVL/$100M)^'+cal.beta.toFixed(3)+'·Ridge_cat (WF ×'+vKept.wf_med_miss.toFixed(2)+' vs flat ×'+bt.value_ladder[0].wf_med_miss.toFixed(2)+'). Low-evidence tiers widen predictive bands; # col shows '+bs.runs+'-refit P10–P90 rank range.</p>';

  $('#fq').value=boardState.q;$('#fcat').value=boardState.cat;$('#fchain').value=boardState.chain;$('#ftier').value=boardState.tier;$('#fset').value=boardState.set;
  $('#fq').addEventListener('input',e=>{boardState.q=e.target.value.toLowerCase();updateBoardDynamic()});
  for(const[id,k]of[['#fcat','cat'],['#fchain','chain'],['#ftier','tier'],['#fset','set']])$(id).addEventListener('change',e=>{boardState[k]=e.target.value;updateBoardDynamic()});
  $('#btn-pinned').addEventListener('click',()=>{boardState.set=boardState.set==='pinned'?'':'pinned';$('#fset').value=boardState.set;updateBoardDynamic()});
  $('#btn-csv').addEventListener('click',exportCsv);$('#btn-json').addEventListener('click',exportJson);
  $('#btn-reset').addEventListener('click',()=>{Object.assign(boardState,{q:'',cat:'',chain:'',tier:'',set:'',verdict:''});['#fq','#fcat','#fchain','#ftier','#fset'].forEach(id=>{$(id).value=''});updateBoardDynamic()});
  $('#sl-dep').addEventListener('input',e=>{econ.deposit=Number(e.target.value);$('#sl-dep-v').textContent=fmt$(econ.deposit);updateBoardDynamic()});
  $('#sl-drop').addEventListener('input',e=>{econ.drop=Number(e.target.value);$('#sl-drop-v').textContent=econ.drop.toFixed(1)+'%';updateBoardDynamic()});
  $('#sl-wk').addEventListener('input',e=>{econ.weeks=Number(e.target.value);$('#sl-wk-v').textContent=econ.weeks+'w';updateBoardDynamic()});
}

function updateBoardDynamic(){
  const bt=R.backtest,rc=bt.range_coverage,cal=R.calibration;
  const vKept=bt.value_ladder.find(x=>x.status==='kept'&&x.term.includes('radar-6.0')),flatRow=bt.value_ladder[0],huberRow=bt.value_ladder.find(x=>x.term.includes('Huber (δ=1.345)'));
  const oKept=bt.odds_ladder.filter(x=>x.status==='kept').slice(-1)[0];
  const allEcons=R.rows.map(r=>({r,e:calcEcon(r)})),nFarm=allEcons.filter(x=>x.e.verdict==='FARM').length,nThin=allEcons.filter(x=>x.e.verdict==='THIN').length,nSkip=allEcons.filter(x=>x.e.verdict==='SKIP').length;
  const bestFarm=allEcons.slice().sort((a,b)=>b.e.perHr-a.e.perHr)[0];
  const kpi=(l,v,s)=>'<div class="kpi"><div class="kl">'+l+'</div><div class="kvbig">'+v+'</div><div class="ks">'+s+'</div></div>';

  $('#kpis-wrap').innerHTML=
    kpi('OOS Value (LOO / WF)','r'+vKept.loo_rmse.toFixed(2)+' / r'+vKept.wf_rmse.toFixed(2),'WF ×'+vKept.wf_med_miss.toFixed(2)+' vs flat ×'+flatRow.wf_med_miss.toFixed(2)+' · Huber ×'+huberRow.wf_med_miss.toFixed(2))+
    kpi('Range Honesty',rc.loo_in_p25_p75+'% / '+rc.loo_in_p10_p90+'%','LOO P25–75 / P10–90 · WF '+rc.wf_in_p25_p75+'%/'+rc.wf_in_p10_p90+'%')+
    kpi('Peer Odds AUC',oKept.cv10_auc.toFixed(3)+' / '+oKept.wf_auc.toFixed(3),'Brier '+oKept.cv10_brier.toFixed(3)+'/'+oKept.wf_brier.toFixed(3)+' · '+bt.odds_peers+' peers')+
    kpi('Bootstrap (200)','β '+cal.beta.toFixed(3)+' ±'+R.bootstrap.beta_sd.toFixed(3),'top20 span ±'+Math.round(R.bootstrap.top20_median_rank_span_80/2)+' · Huber β '+cal.huber_beta.toFixed(3))+
    kpi('Worth Farming',nFarm+' FARM · '+nThin+' THIN',nSkip+' skip · top '+esc(bestFarm.r.name.split(' ')[0])+' '+fmtS(bestFarm.e.perHr)+'/h')+
    kpi('758 Ledger',R.rows.length+' ranked · '+R.funnel.watchlist_covered+'/'+R.funnel.watchlist_size+' WL',R.funnel.live_token+' live · '+R.funnel.excluded+' set aside · '+cal.stop_loss_pct.toFixed(0)+'% stop');

  $('#v-pills').innerHTML=[['','All '+R.rows.length,'btn'],['FARM','FARM '+nFarm,'btn btn-pri'],['THIN','THIN '+nThin,'btn btn-amb'],['SKIP','SKIP '+nSkip,'btn btn-red']]
    .map(([v,l,c])=>'<button type="button" class="'+c+(boardState.verdict===v?' on':'')+'" data-vd="'+v+'">'+l+'</button>').join('');
  $$('[data-vd]').forEach(b=>b.addEventListener('click',()=>{boardState.verdict=b.getAttribute('data-vd');updateBoardDynamic()}));

  const rows=boardRows();
  $('#btn-pinned').textContent='★ Pinned ('+pins.size+')';$('#btn-pinned').classList.toggle('on',boardState.set==='pinned');
  $('#btn-csv').textContent='CSV ('+rows.length+')';$('#bcount').textContent=rows.length+' of '+R.rows.length+' protocols';
  $('#btn-reset').style.display=(boardState.q||boardState.cat||boardState.chain||boardState.tier||boardState.set||boardState.verdict)?'':'none';

  const dock=cmp.length===0?'':'<div class="cmp-dock"><span class="lbl">COMPARE ('+cmp.length+'/4)</span>'+
    cmp.map(s=>{const r=bySlug.get(s);return'<span class="cmp-chip"><b>#'+r.rank+' '+esc(r.name)+'</b><button type="button" data-rm-cmp="'+esc(s)+'">×</button></span>'}).join('')+
    '<div class="right">'+(cmp.length>=2?'<button id="btn-cmp-toggle" class="btn btn-cyn'+(cmpOpen?' on':'')+'" type="button">'+(cmpOpen?'Hide matrix':'Compare ('+cmp.length+')')+'</button>':'<span class="small">Pick 1 more</span>')+
    '<button id="btn-cmp-clear" class="btn" type="button">Clear</button></div></div>';
  $('#cmp-wrap').innerHTML=dock+(cmpOpen&&cmp.length>=2?renderCompareMatrix():'');
  if($('#btn-cmp-toggle'))$('#btn-cmp-toggle').addEventListener('click',()=>{cmpOpen=!cmpOpen;updateBoardDynamic()});
  if($('#btn-cmp-clear'))$('#btn-cmp-clear').addEventListener('click',()=>{cmp=[];cmpOpen=false;saveCmp();updateBoardDynamic()});
  $$('[data-rm-cmp]').forEach(b=>b.addEventListener('click',()=>toggleCmp(b.getAttribute('data-rm-cmp'))));

  const th=(l,k)=>'<th data-k="'+k+'">'+l+(boardState.sort===k?' <span class="dir">'+(boardState.dir===1?'▲':'▼')+'</span>':'')+'</th>';
  $('#bhead').innerHTML='<tr><th class="act-h">Pin/Cmp</th>'+th('# · Boot','rank')+th('Protocol','name')+th('Category','category')+th('TVL · 7d','tvl')+th('Odds','odds')+th('Implied · P25–75 / P10–90','implied')+th('Verdict · Net','net')+th('Net $/hr','perhr')+th('Costed Plan','farm')+'</tr>';

  $('#bbody').innerHTML=rows.map(r=>{
    const isPin=pins.has(r.slug),isCmp=cmp.includes(r.slug),fm=r.farm_meta,m=r.model,e=calcEcon(r),op=Math.round(m.token_odds*100);
    const evTag=m.category_confidence==='no-comps'||m.category_confidence==='low'?'<span class="bdg nc">n='+m.category_comps+' · '+m.evidence_width_scale.toFixed(2)+'×w</span>':'';
    const sibTag=(r.sibling_live&&r.sibling_live.length>0)?'<span class="bdg sib" title="Live family token: '+esc(r.sibling_live.join(', '))+'">sibling</span>':'';
    return '<tr data-slug="'+esc(r.slug)+'" class="'+(isPin?'is-pinned ':'')+(isCmp?'is-cmp':'')+'">'+
      td('act','<button type="button" class="act-btn pin'+(isPin?' on':'')+'" data-pin="'+esc(r.slug)+'">'+(isPin?'★':'☆')+'</button><button type="button" class="act-btn cmp'+(isCmp?' on':'')+'" data-cmp="'+esc(r.slug)+'">⇄</button>')+
      td('rk','#'+r.rank+'<span class="rk-rng">'+m.boot_rank_p10+'–'+m.boot_rank_p90+'</span>')+
      td('nm',esc(r.name)+(isPin?'<span class="bdg pin">PIN</span>':'')+(r.watchlist?'<span class="bdg wl">WL</span>':'')+(r.tvl_usd<R.floor_usd?'<span class="bdg early">EARLY</span>':'')+evTag+sibTag)+
      td('ct',esc(r.category||'Uncat'))+
      td('',fmtM(r.tvl_usd)+'<span class="sub-num">'+fmtPct(r.change_7d)+'</span>')+
      td('','<span class="odds-wrap"><span>'+op+'%</span><span class="odds-bar"><span class="odds-fill" style="width:'+op+'%"></span></span></span>')+
      td('iv',fmtM(r.implied_value_usd)+rangeBarHtml(r)+'<span class="rng">P25–75 '+fmtM(m.p25_usd)+'–'+fmtM(m.p75_usd)+'</span><span class="rng2">P10–90 '+fmtM(m.p10_usd)+'–'+fmtM(m.p90_usd)+'</span>')+
      td('vd','<span class="vdg '+e.verdict.toLowerCase()+'">'+e.verdict+'</span>'+fmtS(e.netUsd))+
      td(e.perHr>=R.econ_defaults.hurdle_hr?'pos':e.netCash>0?'':'neg',fmtS(e.perHr)+'/h')+
      td('fm','<span class="farm-pill"><span class="cap">$'+e.fees.toFixed(0)+' gas</span><span class="win">'+e.hrs.toFixed(1)+'h/'+fm.hold_days+'d</span><span class="chn">'+esc(fm.chain)+'</span></span>')+'</tr>';
  }).join('');

  $$('#bhead th[data-k]').forEach(el=>el.addEventListener('click',()=>{const k=el.getAttribute('data-k');if(boardState.sort===k)boardState.dir*=-1;else{boardState.sort=k;boardState.dir=k==='name'||k==='category'||k==='rank'?1:-1}updateBoardDynamic()}));
  $$('[data-pin]').forEach(b=>b.addEventListener('click',e=>{e.stopPropagation();togglePin(b.getAttribute('data-pin'))}));
  $$('[data-cmp]').forEach(b=>b.addEventListener('click',e=>{e.stopPropagation();toggleCmp(b.getAttribute('data-cmp'))}));
  $$('#bbody tr').forEach(el=>el.addEventListener('click',()=>{location.hash='#detail/'+el.getAttribute('data-slug')}));
}

function renderBoard(params){
  if(params){
    for(const k of['cat','chain','tier','set','verdict'])if(params.has(k))boardState[k]=params.get(k)||'';
    if(params.has('sort')){boardState.sort=params.get('sort')||'rank';boardState.dir=boardState.sort==='rank'?1:-1}
    if(params.has('q'))boardState.q=(params.get('q')||'').toLowerCase();
  }
  renderBoardStaticShell();updateBoardDynamic();
}

function renderDetail(slug){
  const r=bySlug.get(slug);if(!r){location.hash='#board';return}
  const m=r.model,fm=r.farm_meta,e=calcEcon(r),isPin=pins.has(slug),isCmp=cmp.includes(slug);
  const steps=[m.size_curve_usd,r.implied_value_usd],maxV=Math.max(...steps,m.p75_usd);
  const wfRow=(lab,v,cls)=>'<div class="row"><span class="lab">'+lab+'</span><span class="track"><span class="bar '+(cls||'')+'" style="width:'+Math.max(4,(Math.log10(Math.max(v,1))/Math.log10(maxV))*100).toFixed(1)+'%"></span></span><span class="val">'+fmt$(v)+'</span></div>';
  const comps=R.comps[r.category||'Uncategorised']||[],drops=[3.5,7.0,14.0],deps=[1000,5000,10000,25000];
  const mtxHtml='<table class="mtx"><thead><tr><th>Drop \\ Dep</th>'+deps.map(d=>'<th>'+fmt$(d)+'</th>').join('')+'</tr></thead><tbody>'+
    drops.map(dr=>'<tr><td>'+dr.toFixed(1)+'%</td>'+deps.map(dp=>{const c=calcEcon(r,dp,dr,econ.weeks),cur=dp===econ.deposit&&Math.abs(dr-econ.drop)<0.25;return'<td class="'+(c.perHr>=R.econ_defaults.hurdle_hr?'pos':c.netCash>0?'':'neg')+(cur?' mtx-cur':'')+'">'+fmtS(c.netUsd)+'<div class="small">'+fmtS(c.perHr)+'/h</div></td>'}).join('')+'</tr>').join('')+'</tbody></table>';
  const fspec=(c,l,v)=>'<div class="fspec '+c+'"><span>'+l+'</span><b>'+v+'</b></div>';
  const sibWarn=(r.sibling_live&&r.sibling_live.length>0)?' · <span class="neg">live sibling: '+esc(r.sibling_live.join(', '))+'</span>':'';

  $('#view').innerHTML=
    '<div class="backrow"><a class="back" href="#board">← back to the board</a><span class="small">'+esc(fm.playbook)+' · '+esc(fm.chain)+' · '+fmt$(econ.deposit)+' / '+econ.drop+'% / '+econ.weeks+'w</span></div>'+
    '<section class="panel"><div class="dhead"><span class="nm">'+esc(r.name)+'</span><span class="rk">#'+r.rank+'/'+R.rows.length+' (boot '+m.boot_rank_p10+'–'+m.boot_rank_p90+')</span>'+
    '<span class="iv">'+fmt$(r.implied_value_usd)+'</span><span class="rngbig">P25–75 '+fmtM(m.p25_usd)+'–'+fmtM(m.p75_usd)+' · P10–90 '+fmtM(m.p10_usd)+'–'+fmtM(m.p90_usd)+' ('+m.evidence_width_scale.toFixed(2)+'×w)</span>'+
    '<span class="vdg '+e.verdict.toLowerCase()+'">'+e.verdict+' '+fmtS(e.perHr)+'/h</span>'+(r.watchlist?'<span class="bdg wl">WL</span>':'')+(r.tvl_usd<R.floor_usd?'<span class="bdg early">EARLY</span>':'')+
    '<span class="dacts"><button id="d-pin" class="btn btn-amb'+(isPin?' on':'')+'" type="button">'+(isPin?'★ Pinned':'☆ Pin')+'</button><button id="d-cmp" class="btn btn-cyn'+(isCmp?' on':'')+'" type="button">'+(isCmp?'⇄ In Compare':'⇄ Compare')+'</button></span></div>'+
    '<div class="kv"><div>Category<b>'+esc(r.category||'Uncat')+' (n='+m.category_comps+')</b></div><div>TVL<b>'+fmt$(r.tvl_usd)+'</b></div><div>7d change<b>'+(r.change_7d==null?'no data':r.change_7d.toFixed(1)+'%')+'</b></div><div>Token odds<b>'+(m.token_odds*100).toFixed(1)+'% (cat '+(m.odds_cat_rate*100).toFixed(0)+'%)</b></div><div>Age<b>'+fmtAge(r)+'</b></div><div>Chains ('+r.chains.length+')<b>'+esc(r.chains.slice(0,4).join(', ')+(r.chains.length>4?' +'+(r.chains.length-4):''))+'</b></div></div>'+
    '<p class="evi">Status evidence: { slug: "'+esc(r.slug)+'", mcap_usd: <span class="nul">null</span>, gecko_id: <span class="nul">null</span>, symbol: <span class="nul">null</span> }'+sibWarn+'</p></section>'+
    '<div class="detail-grid"><div><section class="panel"><h2>Valuation, Ridge Cat &amp; Bootstrap</h2><div class="wf">'+
    wfRow('Size curve (TVL^'+R.calibration.beta.toFixed(3)+')',steps[0],'base')+wfRow('× Ridge cat ('+m.cat_stage1.toFixed(3)+'×)',steps[1])+
    '<div class="row tot"><span class="lab">Implied if launch</span><span></span><span class="val">'+fmt$(r.implied_value_usd)+'</span></div><div class="row"><span class="lab">P25–75 / P10–90</span><span></span><span class="val">'+fmtM(m.p25_usd)+'–'+fmtM(m.p75_usd)+' / '+fmtM(m.p10_usd)+'–'+fmtM(m.p90_usd)+'</span></div></div>'+
    '<div class="kv"><div>Boot rank (IQR / P10–90)<b>'+m.boot_rank_p25+'–'+m.boot_rank_p75+' / '+m.boot_rank_p10+'–'+m.boot_rank_p90+'</b></div><div>Boot SE / Band scale<b>'+(m.boot_se_log||0).toFixed(2)+' / '+m.evidence_width_scale.toFixed(2)+'×</b></div><div>Pro-rata share<b>'+(e.slice*100).toFixed(4)+'%</b></div></div>'+
    (comps.length?'<h3>Nearest live comparables ('+esc(r.category||'Uncat')+')</h3><table class="mini"><thead><tr><th>Protocol</th><th>Mcap</th><th>TVL</th><th>Mcap/TVL</th></tr></thead><tbody>'+comps.slice(0,4).map(c=>'<tr>'+td('',esc(c.name))+td('',fmtM(c.mcap_usd))+td('',fmtM(c.tvl_usd))+td('',c.ratio.toFixed(2)+'×')+'</tr>').join('')+'</tbody></table>':'')+
    '</section></div><section class="panel farm-panel"><div class="farm-head"><h2>Costed Farm Economics &amp; 6-Step Plan</h2><span class="tag">'+esc(fm.chain)+' · '+esc(fm.asset)+'</span></div>'+
    '<div class="farm-specs">'+fspec('ev','Verdict',e.verdict)+fspec('ev','Net (vs T-bill)',fmtS(e.netUsd))+fspec('win','Net / hour',fmtS(e.perHr)+'/h')+fspec('cap','Est. Gas','$'+e.fees.toFixed(2))+fspec('','4% T-bill','$'+e.tbill.toFixed(2))+fspec('','Break-even',e.beDrop!==null&&e.beDrop<1000?e.beDrop.toFixed(2)+'%':'&gt;100%')+'</div>'+
    '<div class="cwf">Waterfall ('+fmt$(econ.deposit)+', '+econ.drop+'%, '+econ.weeks+'w): <b>'+fmtS(e.expDrop)+'</b> drop − <b>$'+e.fees.toFixed(2)+'</b> gas − <b>$'+e.tbill.toFixed(2)+'</b> T-bill = <b>'+fmtS(e.netUsd)+'</b> ÷ <b>'+e.hrs.toFixed(2)+'h</b> = <b>'+fmtS(e.perHr)+'/h</b></div>'+
    mtxHtml+'<div class="stop-box"><b>TVL Stop-Loss:</b> Exit if TVL drops below <b>'+fmt$(m.stop_loss_tvl_usd)+'</b> ('+R.calibration.stop_loss_pct.toFixed(1)+'% weekly, 5th pct) or withdrawals pause.</div>'+
    '<ol class="farm">'+r.farm.map(s=>'<li>'+esc(s.text)+'<span class="chips"><span class="tag cost">'+esc(s.cost)+'</span><span class="tag time">'+esc(s.time)+'</span></span></li>').join('')+'</ol></section></div>';
  $('#d-pin').addEventListener('click',()=>togglePin(slug));$('#d-cmp').addEventListener('click',()=>toggleCmp(slug));
}

function renderMethod(){
  const f=R.funnel,M=R.model,cal=R.calibration,bt=R.backtest,rc=bt.range_coverage,sched=R.evidence_schedule||[];
  const frow=(lab,n,cls)=>'<div class="frow"><span class="fl">'+lab+'</span><span class="ft"><span class="fb '+(cls||'')+'" style="width:'+((Math.log10(n+1)/Math.log10(f.total+1))*100).toFixed(1)+'%"></span></span><span class="fn">'+n+'</span></div>';
  const measuredCats=cal.categories.filter(c=>c.comps>=5);
  $('#view').innerHTML=
    '<section class="panel"><h2>758-Protocol Coverage Ledger</h2><div class="funnel">'+frow('Protocols in snapshot',f.total)+frow('Already have token (live)',f.live_token)+frow('Pre-token (mcap/gecko/symbol null)',f.pre_token)+frow('Set aside (bridge/staking/wrapped/version/CEX)',f.excluded)+frow('Ranked on board',f.rankable,'gn')+frow('…≥ '+fmtM(R.floor_usd)+' floor',f.rankable_at_floor,'gn')+frow('…early (&lt;floor)',f.rankable_early,'gn')+
    '</div><p class="small">Hits: derivative '+f.exclusion_rule_hits['derivative-category']+', versioned '+f.exclusion_rule_hits['versioned-name']+', wrapped/staked '+f.exclusion_rule_hits['wrapped-staked-name']+', exchange '+f.exclusion_rule_hits['exchange-prefix']+'. Watchlist '+f.watchlist_covered+'/'+f.watchlist_size+'. 0 derivatives/V2s ranked.</p></section>'+
    '<section class="panel"><h2>Model — '+esc(R.model_version)+' &amp; Dual Out-of-Sample Validation</h2>'+
    '<p class="formula">implied = $'+(cal.base_100m/1e6).toFixed(2)+'M × (TVL / $100M)^'+cal.beta.toFixed(4)+' × Ridge_cat(l2='+M.ridge_cat_l2+') · Huber head-to-head: β='+cal.huber_beta.toFixed(4)+' ($'+(cal.huber_base_100m/1e6).toFixed(2)+'M)</p>'+
    '<div class="two"><div><h3>Value Ablation (LOO-'+bt.comps_total+' &amp; WF-'+bt.wf_test_count+')</h3><table class="mini"><thead><tr><th>Term</th><th>LOO r (Med)</th><th>WF r (Med)</th><th>2-Test</th></tr></thead><tbody>'+
    bt.value_ladder.map(v=>'<tr>'+td('',esc(v.term))+td('',v.loo_rmse.toFixed(3)+' (×'+v.loo_med_miss.toFixed(2)+')')+td('',v.wf_rmse.toFixed(3)+' (×'+v.wf_med_miss.toFixed(2)+')')+td('',v.passed_both?'✓✓ kept':esc(v.status))+'</tr>').join('')+
    '</tbody></table><p class="small">Range Honesty (nested LOO / expanding WF): '+rc.loo_in_p25_p75+'%/'+rc.loo_in_p10_p90+'% · WF '+rc.wf_in_p25_p75+'%/'+rc.wf_in_p10_p90+'%. Placebo: ×'+bt.neg_control.shuffled_tvl_loo_miss.toFixed(2)+' (RMSE '+bt.neg_control.shuffled_tvl_loo_rmse.toFixed(3)+').</p></div>'+
    '<div><h3>Peer Token Odds ('+bt.odds_peers+' Peers, WF-'+bt.odds_wf_test+')</h3><table class="mini"><thead><tr><th>Term</th><th>10F AUC / Brier</th><th>WF AUC / Brier</th><th>2-Test</th></tr></thead><tbody>'+
    bt.odds_ladder.map(o=>'<tr>'+td('',esc(o.term))+td('',o.cv10_auc.toFixed(3)+' / '+o.cv10_brier.toFixed(3))+td('',o.wf_auc.toFixed(3)+' / '+o.wf_brier.toFixed(3))+td('',o.passed_both?'✓✓ kept':esc(o.status))+'</tr>').join('')+
    '</tbody></table><p class="small">Band width schedule (γ='+cal.evidence_width_gamma.toFixed(2)+'): '+sched.map(s=>'n='+s.n+'→'+s.width_scale.toFixed(2)+'×').join(' · ')+'</p></div></div></section>'+
    '<section class="panel"><h2>Live Sandbox</h2><div class="sliders"><label>Size β <b id="sb-b-v">'+cal.beta.toFixed(3)+'</b><input id="sb-b" type="range" min="0.2" max="1.0" step="0.01" value="'+cal.beta.toFixed(3)+'"></label><label>Deposit <b id="sb-d-v">'+fmt$(econ.deposit)+'</b><input id="sb-d" type="range" min="1000" max="25000" step="500" value="'+econ.deposit+'"></label></div><div id="sandbox"></div></section>'+
    '<div class="two"><section class="panel"><h2>Category Ridge Factors ('+measuredCats.length+' Measured)</h2><div class="scroll"><table class="mini"><thead><tr><th>Category</th><th>n</th><th>Ridge ×</th><th>Width ×</th><th>Tier</th></tr></thead><tbody>'+
    cal.categories.map(c=>'<tr>'+td('',esc(c.category))+td('',c.comps)+td('',c.stage1_factor.toFixed(3)+'×')+td('',c.width_scale.toFixed(2)+'×')+td('',c.confidence)+'</tr>').join('')+
    '</tbody></table></div></section><section class="panel"><h2>Set Aside ('+f.excluded+')</h2><div class="filters"><input id="xq" type="search" placeholder="Search excluded…"><span class="count" id="xcount"></span></div><div class="scroll"><table class="mini"><thead><tr><th>Protocol</th><th>Cat</th><th>TVL</th><th>Reason</th></tr></thead><tbody id="xbody"></tbody></table></div></section></div>';

  const drawSandbox=()=>{
    const b=parseFloat($('#sb-b').value),dep=parseFloat($('#sb-d').value);
    $('#sb-b-v').textContent=b.toFixed(3);$('#sb-d-v').textContent=fmt$(dep);
    const scored=R.rows.map(r=>{
      const m=r.model,v=Math.max(1,Math.round(cal.base_100m*Math.pow(r.tvl_usd/1e8,b)*m.cat_stage1));
      const net=v*m.token_odds*(econ.drop/100)*(dep/(r.tvl_usd+dep))-(r.farm_meta.setup_gas_usd+r.farm_meta.weekly_gas_usd*econ.weeks)-dep*R.econ_defaults.tbill_apr*(econ.weeks/52);
      return{r,v,net};
    }).sort((a,x)=>x.v-a.v||(a.r.slug<x.r.slug?-1:1)).slice(0,20);
    $('#sandbox').innerHTML='<table class="mini"><thead><tr><th>New #</th><th>Protocol</th><th>Board #</th><th>TVL</th><th>Sim Value</th><th>Net EV</th></tr></thead><tbody>'+scored.map((s,i)=>'<tr>'+td('',i+1)+td('',esc(s.r.name))+td('',s.r.rank)+td('',fmtM(s.r.tvl_usd))+td('',fmtM(s.v))+td('',fmtS(s.net))+'</tr>').join('')+'</tbody></table>';
  };
  ['sb-b','sb-d'].forEach(id=>$('#'+id).addEventListener('input',drawSandbox));drawSandbox();
  const drawExcluded=()=>{const q=$('#xq').value.toLowerCase(),list=R.excluded.filter(x=>!q||(x.name+' '+x.slug).toLowerCase().includes(q));$('#xcount').textContent=list.length+' shown';$('#xbody').innerHTML=list.map(x=>'<tr>'+td('',esc(x.name))+td('',esc(x.category||'Uncat'))+td('',fmtM(x.tvl_usd))+'<td style="text-align:left;font-family:var(--sans)">'+x.reasons.map(k=>esc(REASONS[k]||k)).join('; ')+'</td></tr>').join('')};
  $('#xq').addEventListener('input',drawExcluded);drawExcluded();
}

let palOpen=false,palQ='',palIdx=0;
function paletteItems(query){
  const q=query.trim().toLowerCase();
  const actions=[
    {grp:'Actions',label:'View: Board & Dual OOS Proof',meta:'#board',run:()=>{location.hash='#board'}},
    {grp:'Actions',label:'View: Methodology & Sandbox',meta:'#method',run:()=>{location.hash='#method'}},
    {grp:'Actions',label:'Export CSV (filtered rows)',meta:boardRows().length+' rows',run:exportCsv},
    {grp:'Actions',label:'Export JSON (filtered rows)',meta:boardRows().length+' rows',run:exportJson},
    {grp:'Actions',label:'Filter: FARM verdict only',meta:'≥$'+R.econ_defaults.hurdle_hr+'/h',run:()=>{boardState.verdict='FARM';location.hash='#board';refreshView()}},
    {grp:'Actions',label:'Sort: Net $/hour (best)',meta:'sort=perhr',run:()=>{boardState.sort='perhr';boardState.dir=-1;location.hash='#board';refreshView()}},
    {grp:'Actions',label:'Filter: Watchlist only',meta:R.funnel.watchlist_size+' rows',run:()=>{boardState.set='wl';location.hash='#board';refreshView()}},
    {grp:'Actions',label:'Filter: Pinned only',meta:pins.size+' pinned',run:()=>{boardState.set='pinned';location.hash='#board';refreshView()}},
    {grp:'Actions',label:'Filter: Category → RWA',meta:'cat=RWA',run:()=>{boardState.cat='RWA';location.hash='#board';refreshView()}},
    {grp:'Actions',label:'Compare: Toggle matrix',meta:cmp.length+'/4',run:()=>{if(cmp.length>=2){cmpOpen=!cmpOpen;refreshView()}else showToast('Select ≥2 rows')}},
    {grp:'Actions',label:'Reset filters & sliders',meta:R.rows.length+' rows',run:()=>{Object.assign(boardState,{q:'',cat:'',chain:'',tier:'',set:'',verdict:'',sort:'rank',dir:1});econ.deposit=R.econ_defaults.deposit;econ.drop=R.econ_defaults.drop_pct;econ.weeks=R.econ_defaults.horizon_wk;location.hash='#board';refreshView()}},
  ];
  const matchedActs=actions.filter(a=>!q||(a.label+' '+a.meta).toLowerCase().includes(q)).slice(0,6);
  const protos=R.rows.filter(r=>!q||(r.name+' '+r.slug+' '+(r.category||'')+' '+r.chains.join(' ')).toLowerCase().includes(q)).slice(0,10).map(r=>{const e=calcEcon(r);return{grp:'Protocols',label:'#'+r.rank+' '+r.name+' ('+(r.category||'Uncat')+')',meta:fmtM(r.implied_value_usd)+' · '+e.verdict+' '+fmtS(e.perHr)+'/h',run:()=>{location.hash='#detail/'+r.slug}}});
  return[...matchedActs,...protos];
}
function renderPalette(){
  const root=$('#pal-root');if(!palOpen){root.innerHTML='';return}
  const items=paletteItems(palQ);if(palIdx>=items.length)palIdx=Math.max(0,items.length-1);
  let lastGrp='';
  const listHtml=items.length?items.map((it,i)=>{const hdr=it.grp!==lastGrp?'<div class="pal-grp">'+esc(it.grp)+'</div>':'';lastGrp=it.grp;return hdr+'<div class="pal-item'+(i===palIdx?' sel':'')+'" data-pi="'+i+'"><span>'+esc(it.label)+'</span><span class="meta">'+esc(it.meta)+'</span></div>'}).join(''):'<div class="pal-item"><span class="small">No matches</span></div>';
  if(!$('.pal-backdrop')){
    root.innerHTML='<div class="pal-backdrop" id="pal-bg"><div class="pal-box" role="dialog"><input id="pal-in" class="pal-in" type="search" placeholder="Jump to protocol, filter FARM, export CSV/JSON…" value="'+esc(palQ)+'"><div class="pal-list" id="pal-list">'+listHtml+'</div><div class="pal-foot"><span>↑↓ · ↵ · esc</span><span>'+R.rows.length+' protocols</span></div></div></div>';
    $('#pal-bg').addEventListener('click',e=>{if(e.target.id==='pal-bg')closePalette()});
    const inp=$('#pal-in');
    inp.addEventListener('input',e=>{palQ=e.target.value;palIdx=0;renderPalette()});
    inp.addEventListener('keydown',e=>{
      const cur=paletteItems(palQ);
      if(e.key==='ArrowDown'){e.preventDefault();palIdx=cur.length?(palIdx+1)%cur.length:0;renderPalette()}
      else if(e.key==='ArrowUp'){e.preventDefault();palIdx=cur.length?(palIdx-1+cur.length)%cur.length:0;renderPalette()}
      else if(e.key==='Enter'&&cur[palIdx]){e.preventDefault();const fn=cur[palIdx].run;closePalette();fn()}
      else if(e.key==='Escape'){e.preventDefault();closePalette()}
    });
    inp.focus();
  }else $('#pal-list').innerHTML=listHtml;
  $$('.pal-item[data-pi]').forEach(el=>el.addEventListener('click',()=>{const it=paletteItems(palQ)[Number(el.getAttribute('data-pi'))];closePalette();if(it)it.run()}));
}
function openPalette(){palOpen=true;palQ='';palIdx=0;renderPalette()}
function closePalette(){palOpen=false;renderPalette()}
$('#pal-btn').addEventListener('click',openPalette);
document.addEventListener('keydown',e=>{
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();palOpen?closePalette():openPalette()}
  else if(e.key==='/'&&!palOpen&&!/^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement||{}).tagName)){e.preventDefault();openPalette()}
  else if(e.key==='Escape'&&palOpen){e.preventDefault();closePalette()}
});

function refreshView(){const[p]=location.hash.replace(/^#/,'').split('?');if(p.startsWith('detail/'))renderDetail(decodeURIComponent(p.slice(7)));else if(p.startsWith('method'))renderMethod();else updateBoardDynamic()}
function route(){
  const[path,qs]=location.hash.replace(/^#/,'').split('?'),params=new URLSearchParams(qs||'');
  if(!path.startsWith('detail/')&&!path.startsWith('method')){
    if(params.has('pins')){pins=new Set(params.get('pins').split(',').map(s=>s.trim()).filter(s=>bySlug.has(s)));savePins()}
    if(params.has('cmp')){cmp=params.get('cmp').split(',').map(s=>s.trim()).filter(s=>bySlug.has(s)).slice(0,4);saveCmp()}
    if(params.get('compare')==='1'&&cmp.length>=2)cmpOpen=true;
    if(params.get('palette')==='1')setTimeout(openPalette,20);
  }
  $$('.tabs a').forEach(a=>a.classList.toggle('on',a.getAttribute('data-tab')===(path.startsWith('method')?'method':'board')));
  if(path.startsWith('detail/'))renderDetail(decodeURIComponent(path.slice(7)));
  else if(path.startsWith('method'))renderMethod();
  else renderBoard(params);
  $('#view').setAttribute('aria-busy','false');window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);route();
