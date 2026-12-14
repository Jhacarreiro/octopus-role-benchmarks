const RAW='https://raw.githubusercontent.com/Jhacarreiro/octopus-role-benchmarks/main/';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f=(n,d=2)=>Number(n).toFixed(d);
async function fetchFirst(paths){let err;for(const p of paths){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);try{const r=await fetch(p,{cache:'no-store',signal:controller.signal});if(!r.ok)throw new Error(String(r.status));return await r.json()}catch(e){err=e}finally{clearTimeout(timer)}}throw err}
function coverageByRole(d){
  const models=d.models.filter(m=>m.modelEligibility?.eligible);
  const pct=(n,total)=>total?(100*n/total).toFixed(1)+'%':'—';
  let measured=0,weight=0;
  const rows=d.roles.map(({id,label})=>{
    const scores=models.map(m=>m.roleScores[id]);
    const full=scores.filter(s=>s.status==='valid').length;
    const estimated=scores.filter(s=>s.status==='estimated').length;
    const observed=scores.reduce((sum,s)=>sum+(s.inputs
      ?s.inputs.reduce((a,i)=>a+(i.status==='observed'?i.weight:0),0)
      :s.coverageWeight??0),0);
    measured+=full;
    weight+=observed;
    const identities=d.roleCoverage[id];
    return '<tr><td>'+esc(label)+'</td><td>'+full+'/'+models.length+' ('+pct(full,models.length)+')</td><td>'+estimated+'</td><td>'+pct(observed,models.length)+'</td><td>'+identities.present+'/'+identities.total+'</td><td>'+identities.observedIntelligence+'</td></tr>';
  });
  const total=models.length*d.roles.length;
  const measuredReviews=models.filter(m=>m.roleScores['security-reviewer']?.status==='valid')
    .map(m=>m.benchmarkProvenance.securityReview).filter(Boolean);
  const counts=new Map();
  for(const r of measuredReviews)counts.set(r.implementation,1+(counts.get(r.implementation)??0));
  const distinct=new Set(measuredReviews.map(r=>[r.source,r.publishedId,r.effort].join('/'))).size;
  const reviewNote=counts.size?'<p><strong>Security Reviewer</strong> · '+[...counts].sort((a,b)=>b[1]-a[1])
    .map(([source,n])=>esc(source)+' '+n).join(' · ')+' · '+distinct+' distinct measured configurations across '+measuredReviews.length+' offers. Serving variants can share one result.</p>':'';
  return '<h2>Coverage by role</h2><p><strong>'+measured+'/'+total+' fully measured scores ('+pct(measured,total)+')</strong> · Mean observed weight <strong>'+pct(weight,total)+'</strong></p>'
    +'<p>Each eligible offer counts once per role. A fully measured score requires every input. Mean observed weight also credits the measured parts of mixed scores. The last two columns count distinct mapped Artificial Analysis identities.</p>'
    +reviewNote+'<div class="table-wrap"><table><thead><tr><th>Role</th><th>Fully measured offers</th><th>Estimated offers</th><th>Observed weight</th><th>Fully measured AA identities</th><th>Also observed Intelligence v5</th></tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
}
async function load(){
  try{
    const d=await fetchFirst(['./data/latest.json',RAW+'data/latest.json']);
    const v=d.methodologyVersion>=10?null:await fetchFirst(['./data/cai-validation.json',RAW+'data/cai-validation.json']);
    document.querySelector('#methodStatus').innerHTML=`Snapshot <strong>${esc(d.date)}</strong> · methodology v${d.methodologyVersion}`;
    if(d.methodologyVersion>=10){
      document.querySelector('#coverage').innerHTML=coverageByRole(d);
      document.querySelector('#caiCounts').textContent='CAI is not part of v10 role scores. Statistical Intelligence and CAI estimators are disabled. Documented role analogies rank by their point estimate and retain a separate heuristic range. A security estimate never counts as a published review measurement. FrontierCode 2.0 and Terminal-Bench-Science are separate diagnostic panels.';
      document.querySelector('#validation').innerHTML='<h2>Complete model profiles</h2><p>Every eligible model has all eight role scores. Existing observations and their contributions remain exact. Missing contributions use up to three nearby, fully observed eight-role profiles, matched on at least two shared measured core benchmarks. External targets must first pass a documented evidence recipe; only measured reference profiles supply matching features. The point estimate supplies the missing contribution. Policy margins of 25, 35 or 40 points describe uncertainty in the reference transfer. These are heuristic analogies, not validated cross-domain predictions or confidence intervals. Raw missing benchmark fields stay absent; no AA measurement is invented. If the profile cannot be completed, the model is excluded from all rankings and portfolios with one model-level issue. All models with a complete role profile compete for each role within the applicable price limits. Each role records its observed and estimated contributions and their weights. Only the two newest numeric generations per series are active; Claude tiers are separate series. Historical rows remain diagnostic.</p>';
      document.querySelector('#rolesMethod').innerHTML='<h2>Selective role scores</h2>'+d.roles.map(r=>`<div class="role-method"><h3>${esc(r.label)}</h3><p>${esc(r.purpose)}</p><div class="weights">${Object.entries(r.weights??{[r.externalBenchmark]:1}).map(([key,w])=>`<span class="weight">${esc(d.benchmarks[key].label)} <strong>${Math.round(w*100)}%</strong></span>`).join('')}</div></div>`).join('');
      document.querySelectorAll('[data-legacy-methodology]').forEach(el=>{el.hidden=true;});
      return;
    }
    document.querySelector('#coverage').innerHTML=`<h2>Coverage</h2><div class="metric-grid"><div><strong>${d.counts.scoredFamilies}</strong><span>scored model families</span></div><div><strong>${d.efficiencyCoverage.present}/${d.efficiencyCoverage.total}</strong><span>task-cost coverage</span></div><div><strong>${d.caiStarCoverage.observed}</strong><span>CAI current observed</span></div><div><strong>${d.caiStarCoverage.historicalCalibrated??0}</strong><span>CAI historical calibrated</span></div><div><strong>${d.caiStarCoverage.estimated}</strong><span>CAI estimated</span></div><div><strong>${d.caiStarCoverage.present}/${d.caiStarCoverage.total}</strong><span>final CAI* coverage</span></div></div>`;
    document.querySelector('#caiCounts').innerHTML=`Current scored universe: <strong>${d.caiStarCoverage.observed}</strong> families use current-version observed CAI, <strong>${d.caiStarCoverage.historicalCalibrated??0}</strong> use prior-version CAI calibrated onto the current scale, and <strong>${d.caiStarCoverage.estimated}</strong> use the estimator. Together CAI* covers <strong>${d.caiStarCoverage.present}/${d.caiStarCoverage.total}</strong>.`;
    const vh=v.vendorHoldout,ens=vh.ensemble,rr=v.randomHoldout;
    const finalRows=Object.entries(v.finalRanking).map(([r,m])=>`<tr><td>${esc(r)}</td><td class="num">${f(m.spearman,3)}</td><td class="num">${f(m.pairwiseAccuracy*100,1)}%</td><td class="num">${f(m.top5Hit*100,0)}%</td><td class="num">${f(m.qualityMae,2)}</td></tr>`).join('');
    document.querySelector('#validation').innerHTML=`<h2>Reverse validation</h2><p>The hardest test removes an entire vendor/family group before predicting it. On ${vh.n} observed families across ${vh.groups} groups, the selected ensemble achieves <strong>MAE ${f(ens.mae,2)} CAI points</strong>, <strong>Spearman ${f(ens.spearman,3)}</strong> and <strong>${f(ens.pairwiseAccuracy*100,1)}% pairwise ranking accuracy</strong>.</p><p>A second test runs 500 deterministic random 30% holdouts: median MAE <strong>${f(rr.mae.median,2)}</strong>, p90 MAE <strong>${f(rr.mae.p90,2)}</strong>, median Spearman <strong>${f(rr.spearman.median,3)}</strong>.</p><h3>Effect on the final coding-role ranking</h3><div class="table-wrap"><table><thead><tr><th>Role</th><th class="num">Spearman</th><th class="num">Pairwise</th><th class="num">Top-5</th><th class="num">Quality MAE</th></tr></thead><tbody>${finalRows}</tbody></table></div><p class="sub">Validation report is regenerated by the weekly pipeline. Guardrails: estimator MAE ≤ ${v.guardrails.ensembleMaeMax}, estimator Spearman ≥ ${v.guardrails.ensembleSpearmanMin}, final-ranking Spearman ≥ ${v.guardrails.finalRankingSpearmanMin}, Top-5 recovery ≥ ${Math.round(v.guardrails.finalRankingTop5HitMin*100)}%.</p>`;
    document.querySelector('#rolesMethod').innerHTML='<h2>Universal Role Scores</h2>'+d.roles.map(r=>{const weights=(r.externalBenchmark?[[r.externalBenchmark,1]]:Object.entries(r.weights||{})).map(([k,w])=>`<span class="weight">${esc(d.benchmarks[k].label)} <strong>${Math.round(w*100)}%</strong></span>`).join('');return `<div class="role-method"><h3>${esc(r.label)}${r.codingAdjusted?' <span class="badge promo">+ â…“ CAI*</span>':''}</h3><p>${esc(r.purpose)}</p><div class="weights">${weights}</div></div>`}).join('');
  }catch(e){document.querySelector('#methodStatus').textContent='Unable to load methodology data: '+e}
}
load();
