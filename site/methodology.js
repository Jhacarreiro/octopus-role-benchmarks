const RAW='https://raw.githubusercontent.com/Jhacarreiro/octopus-role-benchmarks/main/';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f=(n,d=2)=>Number(n).toFixed(d);
async function fetchFirst(paths){let err;for(const p of paths){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);try{const r=await fetch(p,{cache:'no-store',signal:controller.signal});if(!r.ok)throw new Error(String(r.status));return await r.json()}catch(e){err=e}finally{clearTimeout(timer)}}throw err}
function coverageByRole(d){
  const models=d.models.filter(m=>m.modelEligibility?.eligible);
  const pct=(n,total)=>total?(100*n/total).toFixed(1)+'%':'—';
  let measured=0,weight=0;
  const rows=d.roles.map(role=>{
    const {id,label,purpose}=role;
    const scores=models.map(m=>m.roleScores[id]);
    const full=scores.filter(s=>s.status==='valid').length;
    const estimated=scores.filter(s=>s.status==='estimated').length;
    const observed=scores.reduce((sum,s)=>sum+(s.inputs
      ?s.inputs.reduce((a,i)=>a+(i.status==='observed'?i.weight:0),0)
      :s.coverageWeight??0),0);
    measured+=full;
    weight+=observed;
    const identities=d.roleCoverage[id];
    const share=pct(full,models.length);
    const weights=Object.entries(role.weights??{[role.externalBenchmark]:1}).map(([key,w])=>
      `<div><dt>${esc(d.benchmarks[key].label)}</dt><dd>${Math.round(w*100)}%</dd></div>`).join('');
    return `<details class="role" data-role="${esc(id)}">
      <summary>
        <span class="name">${esc(label)}</span>
        <span class="bar" aria-hidden="true"><span style="width:${models.length?share:'0%'}"></span></span>
        <span class="percent"><span>${share}</span><span class="sr-only"> fully measured</span></span>
        <span class="counts">
          <span class="measured">${full}/${models.length}<span class="units"> measured</span></span>
          <span class="estimated">${estimated}<span class="units"> estimated</span></span>
        </span>
      </summary>
      <div class="role-info">
        <p>${esc(purpose)}</p>
        <dl aria-label="Benchmark weights">${weights}</dl>
        <p><strong>${pct(observed,models.length)}</strong> of this role’s total weight comes from measured results.</p>
        <p>Of the ${identities.total} distinct models matched to Artificial Analysis, ${identities.present} have a fully measured score for this role. Of those, ${identities.observedIntelligence} also have a measured Intelligence Index v5.</p>
        ${id==='security-reviewer'?reviewSources(models):''}
        ${id==='code-reviewer'?codeReviewSources(models):''}
      </div>
    </details>`;
  });
  const total=models.length*d.roles.length;
  return `<div class="overview">
    <h2>Coverage by role</h2>
    <dl class="stats">
      <div>
        <dt>Fully measured</dt>
        <dd><strong class="share">${pct(measured,total)}</strong>
          <span><b>${measured} of ${total}</b> scores use measured results for every input.</span></dd>
      </div>
      <div>
        <dt>Measured inputs</dt>
        <dd><strong class="observed">${pct(weight,total)}</strong>
          <span>Share of the total weight, including the measured parts of estimates.</span></dd>
      </div>
    </dl>
    <p>Each of the ${models.length} eligible offers counts once per role. Some offers share the same underlying model.</p>
  </div>
  <div class="breakdown" id="rolesMethod">
    <div class="labels" aria-hidden="true"><span>Role</span><span>Coverage</span><span>Measured</span><span>Estimated</span></div>
    ${rows.join('')}
    <p class="hint">Open a role to see its benchmarks and weights.</p>
  </div>`;
}

function codeReviewSources(models){
  const reviews=models.filter(m=>m.roleScores['code-reviewer']?.status==='valid')
    .map(m=>m.benchmarkProvenance.codeReview).filter(Boolean);
  if(!reviews.length)return '';
  const counts=new Map();
  for(const r of reviews)counts.set(r.implementation,1+(counts.get(r.implementation)??0));
  const distinct=new Set(reviews.map(r=>[r.source,r.publishedId,r.effort].join('/'))).size;
  const sources=[...counts].sort((a,b)=>b[1]-a[1]).map(([source,n])=>esc(source)+' ('+n+')').join(' · ');
  return `<p>${sources}</p><p>${reviews.length} offers share ${distinct} distinct measured configurations. <a href="#code-review-method">How the sources compare</a></p>`;
}

function reviewSources(models){
  const reviews=models.filter(m=>m.roleScores['security-reviewer']?.status==='valid')
    .map(m=>m.benchmarkProvenance.securityReview).filter(Boolean);
  if(!reviews.length)return '';
  const counts=new Map();
  for(const r of reviews)counts.set(r.implementation,1+(counts.get(r.implementation)??0));
  const distinct=new Set(reviews.map(r=>[r.source,r.publishedId,r.effort].join('/'))).size;
  const sources=[...counts].sort((a,b)=>b[1]-a[1]).map(([source,n])=>esc(source)+' ('+n+')').join(' · ');
  return `<p>${sources}</p><p>${reviews.length} offers share ${distinct} distinct measured configurations. <a href="#review-method">How the sources compare</a></p>`;
}


async function load(){
  try{
    const d=await fetchFirst(['./data/latest.json',RAW+'data/latest.json']);
    const v=d.methodologyVersion>=10?null:await fetchFirst(['./data/cai-validation.json',RAW+'data/cai-validation.json']);
    const date=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(d.date));
    document.querySelector('#methodStatus').innerHTML=`Updated <time datetime="${esc(d.date)}">${esc(date)}</time> · v${esc(d.methodologyVersion)}`;
    if(d.methodologyVersion>=10){
      document.querySelector('#coverage').innerHTML=coverageByRole(d);
      return;
    }
    document.querySelectorAll('[data-current-methodology]').forEach(el=>{el.hidden=true;});
    document.querySelectorAll('[data-legacy-methodology]').forEach(el=>{el.hidden=false;});

    document.querySelector('#coverage').innerHTML=`<h2>Coverage</h2><div class="metric-grid"><div><strong>${d.counts.scoredFamilies}</strong><span>scored model families</span></div><div><strong>${d.efficiencyCoverage.present}/${d.efficiencyCoverage.total}</strong><span>task-cost coverage</span></div><div><strong>${d.caiStarCoverage.observed}</strong><span>CAI current observed</span></div><div><strong>${d.caiStarCoverage.historicalCalibrated??0}</strong><span>CAI historical calibrated</span></div><div><strong>${d.caiStarCoverage.estimated}</strong><span>CAI estimated</span></div><div><strong>${d.caiStarCoverage.present}/${d.caiStarCoverage.total}</strong><span>final CAI* coverage</span></div></div>`;
    document.querySelector('#caiCounts').innerHTML=`Current scored universe: <strong>${d.caiStarCoverage.observed}</strong> families use current-version observed CAI, <strong>${d.caiStarCoverage.historicalCalibrated??0}</strong> use prior-version CAI calibrated onto the current scale, and <strong>${d.caiStarCoverage.estimated}</strong> use the estimator. Together CAI* covers <strong>${d.caiStarCoverage.present}/${d.caiStarCoverage.total}</strong>.`;
    const vh=v.vendorHoldout,ens=vh.ensemble,rr=v.randomHoldout;
    const finalRows=Object.entries(v.finalRanking).map(([r,m])=>`<tr><td>${esc(r)}</td><td class="num">${f(m.spearman,3)}</td><td class="num">${f(m.pairwiseAccuracy*100,1)}%</td><td class="num">${f(m.top5Hit*100,0)}%</td><td class="num">${f(m.qualityMae,2)}</td></tr>`).join('');
    document.querySelector('#legacyValidation').innerHTML=`<h2>Reverse validation</h2><p>The hardest test removes an entire vendor/family group before predicting it. On ${vh.n} observed families across ${vh.groups} groups, the selected ensemble achieves <strong>MAE ${f(ens.mae,2)} CAI points</strong>, <strong>Spearman ${f(ens.spearman,3)}</strong> and <strong>${f(ens.pairwiseAccuracy*100,1)}% pairwise ranking accuracy</strong>.</p><p>A second test runs 500 deterministic random 30% holdouts: median MAE <strong>${f(rr.mae.median,2)}</strong>, p90 MAE <strong>${f(rr.mae.p90,2)}</strong>, median Spearman <strong>${f(rr.spearman.median,3)}</strong>.</p><h3>Effect on the final coding-role ranking</h3><div class="table-wrap"><table><thead><tr><th>Role</th><th class="num">Spearman</th><th class="num">Pairwise</th><th class="num">Top-5</th><th class="num">Quality MAE</th></tr></thead><tbody>${finalRows}</tbody></table></div><p class="sub">Validation report is regenerated by the weekly pipeline. Guardrails: estimator MAE ≤ ${v.guardrails.ensembleMaeMax}, estimator Spearman ≥ ${v.guardrails.ensembleSpearmanMin}, final-ranking Spearman ≥ ${v.guardrails.finalRankingSpearmanMin}, Top-5 recovery ≥ ${Math.round(v.guardrails.finalRankingTop5HitMin*100)}%.</p>`;
    document.querySelector('#legacyRoles').innerHTML='<h2>Universal Role Scores</h2>'+d.roles.map(r=>{const weights=(r.externalBenchmark?[[r.externalBenchmark,1]]:Object.entries(r.weights||{})).map(([k,w])=>`<span class="weight">${esc(d.benchmarks[k].label)} <strong>${Math.round(w*100)}%</strong></span>`).join('');return `<div class="role-method"><h3>${esc(r.label)}${r.codingAdjusted?' <span class="badge promo">+ ⅓ CAI*</span>':''}</h3><p>${esc(r.purpose)}</p><div class="weights">${weights}</div></div>`}).join('');
  }catch{
    document.querySelector('#coverage').innerHTML='<p class="loading"><a href="./data/latest.json">View the latest benchmark data</a></p>';
  }
}
load();
