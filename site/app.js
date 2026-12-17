const DATA_REMOTE='https://raw.githubusercontent.com/Jhacarreiro/octopus-role-benchmarks/main/data/latest.json';
const LINEUPS_REMOTE='https://raw.githubusercontent.com/Jhacarreiro/octopus-role-benchmarks/main/site/data/lineups.json';
const state={data:null,lineups:null,role:'implementer',mode:'balanced',lineupMode:'balanced',query:'',sort:'value',dir:-1};
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>n==null?'—':Number(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});

const fresh=url=>`${url}${url.includes('?')?'&':'?'}v=${Date.now()}`;
async function fetchFirst(urls){let err;for(const url of urls){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4000);try{const r=await fetch(fresh(url),{cache:'no-store',signal:controller.signal});if(!r.ok)throw new Error(`${r.status}`);return await r.json()}catch(e){err=e}finally{clearTimeout(timer)}}throw err}
async function load(){try{[state.data,state.lineups]=await Promise.all([fetchFirst(['./data/latest.json',DATA_REMOTE]),fetchFirst(['./data/lineups.json',LINEUPS_REMOTE])])}catch(e){$('#status').textContent='Unable to load current data: '+e;return}if(state.data.methodologyVersion>=10&&(state.lineups.methodologyVersion!==state.data.methodologyVersion||state.lineups.snapshotGeneratedAt!==state.data.generatedAt||state.lineups.taskUsageCapturedAt!==state.data.costBasis?.capturedAt||state.lineups.approximationPolicy?.roleRanking!==state.data.approximationPolicy?.roleRanking||JSON.stringify(state.lineups.approximationPolicy?.medianBenchmarks)!==JSON.stringify(state.data.approximationPolicy?.medianBenchmarks))){state.lineups=null;$('#lineupNote').textContent='Portfolio unavailable: snapshot and portfolio methodology versions or generation times do not match.';}renderLineup();renderRoles();render()}
const INFO_SVG='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".65" fill="currentColor" stroke="none"/></svg>';
function estimateIcon(m,role=state.role){
  const codeRev=role==='code-reviewer'&&m?.benchmarkProvenance?.codeReview;
  if(codeRev?.measurementKind==='observed'&&m.roleScores[role].status==='valid'){
    const compLines=(codeRev.components??[]).map(c=>c.implementation+' · '+c.sourceField+' '+fmt(c.rawValue)+(c.rawScale[1]===100?'/100':'/'+c.rawScale[1])+' (p'+fmt(c.percentile)+')');
    const detail=[
      codeRev.implementation+' · '+codeRev.sourceField,
      ...(compLines.length?compLines:[codeRev.publishedId+' · '+(codeRev.effort??'default')+(codeRev.harness?' · '+codeRev.harness:'')]),
      'Code review percentile '+fmt(m.benchmarks.codeReview)+' · '+codeRev.referenceReleases+' reference releases',
      ...(codeRev.identitySources??[codeRev.sourceUrl])
    ].join('\n');
    return '<button type="button" class="estimate-icon" aria-label="Measured code review evidence for '+esc(m.name)+'" data-estimate="'+esc(detail)+'" aria-describedby="estimate-tooltip">'+INFO_SVG+'</button>';
  }
  const security=role==='security-reviewer'&&m?.benchmarkProvenance?.securityReview;
  if(security?.measurementKind==='observed'&&m.roleScores[role].status==='valid'){
    const points=security.rawScale[1]===1?security.rawValue*100:security.rawValue;
    const metric=security.source==='cwe'?fmt(points)+'%':fmt(points)+'/100';
    const detail=[
      security.implementation+' · '+security.sourceField+' '+metric,
      security.publishedId+' · '+(security.effort??'fixed')+(security.harness?' · '+security.harness:''),
      'Review percentile '+fmt(m.benchmarks.securityReview)+' · '+security.referenceReleases+' reference releases',
      ...(security.effortBasis==='single-enabled-setting'?['Only one reasoning setting is available when enabled. The evaluation recorded reasoning tokens.']:[]),
      security.sourceUrl,...(security.identitySources??(m.mapping?.routeId?[m.mapping.externalSource.url]:[]))
    ].join('\n');
    return '<button type="button" class="estimate-icon" aria-label="Measured security review evidence for '+esc(m.name)+'" data-estimate="'+esc(detail)+'" aria-describedby="estimate-tooltip">'+INFO_SVG+'</button>';
  }
  const weights=state.data?.roles?.find(r=>r.id===role)?.weights??{};
  const kaggleDetail=Object.keys(weights).filter(key=>m?.benchmarkProvenance?.[key]?.implementation==='Kaggle Benchmarks').map(key=>{
    const evidence=m.benchmarkProvenance[key];
    const label=key==='lcr'?'AA-LCR v1.1':'SciCode Subproblem With Background';
    const effort=evidence.effortBasis==='assumed-route-maximum'?'Maximum effort assumed ('+evidence.effort+'). Kaggle did not publish the setting.':evidence.effortBasis==='declared'?'Published reasoning effort: '+evidence.effort+'.':'Fixed route with no selectable effort.';
    return label+' '+fmt(m.benchmarks[key])+'% · Kaggle. '+effort+(evidence.evaluatedAt?' Evaluated '+evidence.evaluatedAt.slice(0,10)+'.':'')+' '+evidence.sourceUrl;
  }).join('\n');
  const mode=m?.aaModel?.effortEvidence;
  const source=m?.mapping?.externalSource;
  const identity=m?.aaModel&&(mode||m.mapping?.routeId||m.mapping?.latestCatalogResolved) ? [
    m.aaModel.variantName+' · '+(mode?.effort??m.aaModel.effort),
    m.mapping.latestCatalogResolved?'Benchmarks use this measured release. The provider may update the same route.':m.mapping.reason,
    ...(mode?['AA lists reasoning without a level. The same model recorded '+mode.reasoningTokens.toLocaleString('en-US')+' reasoning tokens in AA-Omniscience.']:[]),
    m.benchmarkProvenance.intelligenceIndex.sourceUrl,source?.url
  ].filter(Boolean).join('\n'):'';
  const evidenceDetail=[identity,kaggleDetail].filter(Boolean).join('\n');
  if(state.data?.methodologyVersion>=10&&m?.roleScores?.[role]?.status!=='estimated'){
    return evidenceDetail?'<button type="button" class="estimate-icon" aria-label="'+(identity?'Model and reasoning evidence':'Kaggle benchmark evidence')+'" data-estimate="'+esc(evidenceDetail)+'" aria-describedby="estimate-tooltip">'+INFO_SVG+'</button>':'';
  }
  if(m?.approximation){
    const p=m.approximation,i=p.intelligence,r=m.roleScores[role],estimated=r.status==='estimated';
    const detail=[...(evidenceDetail?[evidenceDetail]:[]),`${m.name} / ${role}: ${estimated?'ESTIMATED':'OBSERVED'}`,`Ranking score: ${fmt(r.rankingQuality)}`,...(estimated?[...(r.uncertainty?[`Estimated weight: ${fmt(100*r.uncertainty.estimatedWeight)}%`,`Downside to lower bound: ${fmt(r.uncertainty.downsidePoints)} points`,`Ranking penalty applied: ${fmt(r.uncertainty.appliedPenalty)} points`]:[]),`Observed anchors: ${r.provenance.anchors.join(', ')}`,`Heuristic range ${fmt(r.scoreRange.lower)}–${fmt(r.scoreRange.upper)}. Not a calibrated confidence interval.`,...(r.inputs??[]).map(input=>(input.benchmark??input.covers.join(' + '))+' '+fmt(input.value)+' ('+(r.provenance.estimatedComponents?.[input.benchmark]?.aggregation??input.status)+', '+Math.round(input.weight*100)+'%)'),...(r.provenance.observedComponents?.length?[`Preserved measured components: ${r.provenance.observedComponents.join(', ')}`]:[]),...(role==='security-reviewer'?['Estimated review percentile. No matching published security result.']:[])]:[`Observed AA identity: ${m.aaModel?.slug}`]),Number.isFinite(m.aaModel?.intelligenceIndex)?`Observed Intelligence v5: ${fmt(m.aaModel.intelligenceIndex)}`:Number.isFinite(i.cutoffLowerBound)?`Conservative Intelligence policy value: ${fmt(i.cutoffLowerBound)} (estimated from v5 anchors)`:'General Intelligence Index unavailable',...(estimated?[`Review after ${p.reviewAfter}.`,...(r.provenance.sources??p.sources).map(x=>`Source: ${x.url}`)]:[])].join('\n');
    return `<button type="button" class="estimate-icon" aria-label="Benchmark provenance${estimated?': estimated role analogy':''} for ${esc(m.name)}" data-estimate="${esc(detail)}" aria-describedby="estimate-tooltip">${INFO_SVG}</button>`;
  }
  const intel=m?.benchmarkProvenance?.intelligenceIndex;
  if(intel?.status==='estimated'){
    const summary=`Estimated Intelligence Index for ${m.name}`;
    const details=`${summary}\nPrediction: ${fmt(intel.estimate)} points\nConservative cutoff value: ${fmt(intel.cutoffLowerBound)} points\nHeld-out MAE: ${fmt(intel.loocvMae)} points; 90th-percentile error: ${fmt(intel.loocvP90)} points\nTraining families: ${intel.trainingFamilies}\nFeatures: HLE, SciCode, AA-Omniscience\nNot an observed Artificial Analysis Intelligence Index.`;
    return `<button type="button" class="estimate-icon" aria-label="${esc(summary)}" data-estimate="${esc(details)}" aria-describedby="estimate-tooltip">${INFO_SVG}</button>`;
  }
  const p=m?.estimatedBenchmarks;if(!p)return '';
  const summary=`Estimated benchmarks for ${m.name}`;
  const details=`${summary}\nMetrics: ${p.metrics.join(', ')}\nReference: ${p.reference}\nFactor: ${p.factor}\nMethod: ${p.method}\nEvidence: ${p.evidence}\nSource: ${p.sourceUrl}\nNot directly observed.`;
  return `<button type="button" class="estimate-icon" aria-label="${esc(summary)}" data-estimate="${esc(details)}" aria-describedby="estimate-tooltip">${INFO_SVG}</button>`;
}
const estimateTooltip=typeof document.createElement==='function'?document.createElement('div'):null;
if(estimateTooltip){estimateTooltip.id='estimate-tooltip';estimateTooltip.className='estimate-tooltip';estimateTooltip.setAttribute('role','tooltip');estimateTooltip.hidden=true;document.body.append(estimateTooltip);}
function showEstimateTooltip(button){
  if(!estimateTooltip)return;
  estimateTooltip.textContent=button.dataset.estimate||'';
  estimateTooltip.hidden=false;
  const rect=button.getBoundingClientRect(), width=estimateTooltip.offsetWidth,height=estimateTooltip.offsetHeight;
  estimateTooltip.style.left=`${Math.max(8,Math.min(window.innerWidth-width-8,rect.left+rect.width/2-width/2))}px`;
  estimateTooltip.style.top=`${Math.max(8,rect.top-height-10)}px`;
  if(rect.top-height<8)estimateTooltip.style.top=`${Math.min(window.innerHeight-height-8,rect.bottom+10)}px`;
}
function hideEstimateTooltip(){if(estimateTooltip)estimateTooltip.hidden=true;}
document.addEventListener?.('pointerover',e=>{const b=e.target.closest?.('.estimate-icon');if(b)showEstimateTooltip(b)});
document.addEventListener?.('pointerout',e=>{if(e.target.closest?.('.estimate-icon'))hideEstimateTooltip()});
document.addEventListener?.('focusin',e=>{const b=e.target.closest?.('.estimate-icon');if(b)showEstimateTooltip(b)});
document.addEventListener?.('focusout',e=>{if(e.target.closest?.('.estimate-icon'))hideEstimateTooltip()});
document.addEventListener?.('click',e=>{const b=e.target.closest?.('.estimate-icon');if(b){if(estimateTooltip.hidden)showEstimateTooltip(b);else hideEstimateTooltip()}else hideEstimateTooltip()});
document.addEventListener?.('keydown',e=>{if(e.key==='Escape')hideEstimateTooltip()});
function lineupCostInfo(mode){
  const gross=mode.totalCostPerTaskUsd,adjusted=mode.totalPlanAdjustedCostPerPortfolioUsd;
  const costLabel=value=>Number.isFinite(value)?`$${fmt(value)}`:'—';
  const detail='We estimate each role using its workload token profile (Coding & Review, Research & Planning, or Synthesis) at Command Code Max 10× subscription rates. The eight-task total includes current model discounts. The plan-adjusted total converts that usage into a share of the monthly subscription price. Actual costs depend on task size and how much of the plan you use.';
  const icon=`<button type="button" class="estimate-icon" aria-label="How lineup costs are calculated" data-estimate="${esc(detail)}" aria-describedby="estimate-tooltip">${INFO_SVG}</button>`;
  return `<span class="lineup-cost"><strong>Estimated 8-task cycle:</strong> ${costLabel(gross)} ${icon}</span><span class="lineup-cost"><strong>Plan-adjusted:</strong> ${costLabel(adjusted)}</span>`;
}
function costOptimizationNote(mode){
  const p=mode.postSelectionOptimization;if(p?.status!=='applied')return '';
  const largest=Math.max(0,...p.changes.map(c=>c.pointLoss));
  return ` Saves ${fmt(p.savingPercent)}% versus the initial lineup ($${fmt(p.initialCostUsd)}); largest role-score loss ${fmt(largest)}/100.`;
}
function effortLabel(model){
  const effort=model?.targetReasoningEffort;
  if(!effort)return '';
  const label=effort==='xhigh'?'Xhigh':effort[0].toUpperCase()+effort.slice(1);
  return ' <small title="Maximum reasoning effort on this route">'+esc(label)+'</small>';
}
function renderLineup(){const mode=state.lineups?.modes?.[state.lineupMode];if(!mode)return;$('#lineupCosts').innerHTML=lineupCostInfo(mode);const counts=mode.candidatesByRole?Object.values(mode.candidatesByRole).map(list=>list.length):[];const roleCount=counts.length,minCount=roleCount?Math.min(...counts):0,maxCount=roleCount?Math.max(...counts):0;const coverageText=roleCount?(minCount===maxCount?` ${mode.candidateModels} models considered for each of the ${roleCount} roles.`:` ${minCount}–${maxCount} models considered per role across the ${roleCount} roles (${mode.candidateModels} unique).`):'';const stale=state.lineups?.snapshotDate!==state.data?.date;$('#lineupNote').textContent=mode.description+coverageText+costOptimizationNote(mode)+(stale?` · Approved lineup is from snapshot ${state.lineups.snapshotDate}; current benchmark snapshot is ${state.data.date}.`:'');$('#lineup').innerHTML=state.data.roles.map(r=>{const pick=mode.selections[r.id],badges=(pick?.badges||[]).map(b=>`<span class="lineup-badge ${b==='FREE'?'free':''}">${esc(b)}</span>`).join('');return `<div class="lineup-item"><span class="lineup-role">${esc(r.label)}</span><span class="lineup-model-label"><strong${pick?.vendor?' title="'+esc(pick.vendor)+'"':''}>${esc(pick?.model||'—')}</strong>${effortLabel(state.data.models.find(m=>m.name===pick?.model))}${estimateIcon(state.data.models.find(m=>m.name===pick?.model),r.id)}</span>${badges?`<span class="lineup-badges">${badges}</span>`:''}</div>`}).join('');document.querySelectorAll('[data-lineup-mode]').forEach(b=>b.classList.toggle('active',b.dataset.lineupMode===state.lineupMode))}
function renderRoles(){$('#roles').innerHTML=state.data.roles.map(r=>`<button data-role="${esc(r.id)}">${esc(r.label)}</button>`).join('');$('#roles').addEventListener('click',e=>{const b=e.target.closest('button[data-role]');if(!b)return;state.role=b.dataset.role;state.sort='value';state.dir=-1;render()})}
function metricValue(m){if(m.generationEligibility?.eligible===false||m.modelEligibility?.eligible===false)return null;const s=m.roleScores?.[state.role];if(state.mode==='quality')return s?.rankingQuality??null;if(state.mode==='budget')return Number.isFinite(s?.balancedQualityPercentile)&&Number.isFinite(s?.balancedAffordabilityPercentile)?0.4*s.balancedQualityPercentile+0.6*s.balancedAffordabilityPercentile:null;return s?.rankingValue??null}
function metricDisplay(m){if(state.mode==='balanced'&&m.roleScores?.[state.role]&&m.taskEfficiency?.commandCodeCostPerTaskUsd===0)return 'FREE';return fmt(metricValue(m))}
function taskCostNote(m){
  const t=m.taskEfficiency,e=t?.tokenEvidence;
  if(!e)return '';
  const estimated=e.estimatedBuckets.length>0;
  let message=(estimated?'Estimated token quantities for '+e.estimatedBuckets.join(', ')+' ('+e.basis+'). ':'Model and reasoning effort matched to Artificial Analysis. ')+(t.byProfile?'8-role average across Coding & Review, Research & Planning, and Synthesis profiles; Command Code Max 10× rates and allowances apply. ':'Command Code Max 10× rates and allowances apply. ')+Object.entries(t.costTokenProfile).map(([k,v])=>k+': '+Math.round(v).toLocaleString('en-US')).join(' · ');
  if(e.tests){
    const setting=r=>(r.effort??'unspecified')+' / '+(r.reasoning?'reasoning':'non-reasoning');
    message+=' · Target: '+(e.requestedEffort??'fixed')+' / '+(e.requestedReasoning?'reasoning':'non-reasoning')+'. '+e.exactTests+' of '+Object.keys(e.tests).length+' tests fully measured at target.';
    if(e.linked)message+=' Directory match: '+e.linked.slug+' ('+setting(e.linked)+').';
    for(const test of state.data.costBasis.suite){
      const parts=e.tests[test.key].parts.filter(p=>p.kind!=='observed');
      if(parts.length)message+=' '+test.slug+': '+parts.map(p=>p.kind+' '+p.slugs.join(', ')+(parts.length>1?' ['+p.buckets.join(', ')+']':'')).join(' / ')+'.';
    }
    if(e.references.length)message+=' Reference settings: '+e.references.map(r=>r.slug+' ('+setting(r)+')').join(', ')+'.';
  }
  return ' <button type="button" class="estimate-icon" data-estimate="'+esc(message)+'" aria-label="'+esc(message)+'">'+(estimated?'EST.':INFO_SVG)+'</button>';
}
function costDisplay(m){const c=m.taskEfficiency?.planAdjustedCostPerTaskUsd;return Number.isFinite(c)?(m.taskEfficiency?.commandCodeCostPerTaskUsd===0?'FREE':'$'+fmt(c)):'—'}
function noteHtml(m){const a=[];if(m.roleScores?.[state.role]?.status==='estimated')a.push('<span class="badge">ESTIMATED</span>'+(m.roleScores[state.role].uncertainty?' '+Math.round(100*m.roleScores[state.role].uncertainty.estimatedWeight)+'%':''));if(m.discountPercent)a.push(`<span class="badge promo">-${m.discountPercent}%</span>`);if(m.dataTraining)a.push('<span class="badge warn">DATA USED FOR TRAINING</span>');if(m.offPeakShown)a.push('<span class="badge">off-peak</span>');return a.join(' ')}
function renderModelNotices(){const el=$('#modelNotices');if(!el)return;if(state.data?.coverageScope==='all-roles'){
  const excluded=[...new Map((state.data.models||[]).filter(m=>m.generationEligibility?.eligible!==false&&m.modelEligibility?.eligible===false&&m.mapping?.identityStatus!=='external_verified_noncomparable').map(m=>[m.name,m])).values()];
  if(!excluded.length){el.hidden=true;el.innerHTML='';return;}
  const items=excluded.map(m=>{
    const slug=m.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    const q=encodeURIComponent(m.name);
    const webQ=encodeURIComponent('"'+m.name+'" benchmark OR identity');
    const routeUrl=m.routeCapabilities?.sourceUrl;
    const title=/^https:\/\//.test(routeUrl??'')?`<a href="${esc(routeUrl)}" target="_blank" rel="noopener noreferrer"><strong>${esc(m.name)}</strong></a>`:`<strong>${esc(m.name)}</strong>`;
    const tags=[m.routeCapabilities?.vendor==='Stealth'?'Stealth':null,m.free?'FREE':null].filter(Boolean).map(t=>` <span class="badge">${esc(t)}</span>`).join('');
    const links=[
      ['Stealth Models',`https://stealthmodels.com/benchmarks/models/${slug}`],
      ['Hugging Face',`https://huggingface.co/search/full-text?q=${q}`],
      ['AA','https://artificialanalysis.ai/models'],
      ['Bug Hunt','https://bughunt.productcompass.pm/'],
      ['Search',`https://www.google.com/search?q=${webQ}`]
    ].map(([label,href])=>`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`).join(' · ');
    return `<li>${title}${tags} — ${esc(m.modelEligibility?.reason||'No public benchmarks yet')}<span class="notice-links">Check: ${links}</span></li>`;
  });
  el.hidden=false;
  el.innerHTML=`<strong>Unscored active models needing benchmarks (${excluded.length})</strong><ul>${items.join('')}</ul>`;
  return;
}const models=state.data?.models||[];const byName=new Map(models.filter(m=>m.mapping?.status==='unscored').map(m=>[m.name,m]));const notices=[];const jev=byName.get('Jev 1.14.0')||byName.get('Jev');if(jev?.mapping?.identityStatus==='external_verified_noncomparable')notices.push('<strong>Jev 1.14.0</strong> / Decision model; not comparable to the AA ranking.');for(const name of ['Beam 1.0','Glyph Cluster']){const m=byName.get(name);if(m?.mapping?.identityStatus==='stealth_unverified')notices.push(`<strong>${esc(name)}</strong> / Stealth model; identity unverified. Not comparable to the AA ranking.`)}el.hidden=!notices.length;el.innerHTML=notices.length?`<strong>Unranked model notices</strong><ul>${notices.map(n=>`<li>${n}</li>`).join('')}</ul>`:'';}
function renderUnranked(){const el=$('#unranked');if(!el)return;const rows=[...new Map(state.data.models.filter(m=>m.generationEligibility?.eligible!==false&&(m.modelEligibility?.eligible===false||['unscored','source_incomplete'].includes(m.mapping?.status))).map(m=>[m.name==='Jev'?'Jev 1.14.0':m.name,m])).values()];if(!rows.length){el.innerHTML='<p class="empty">None.</p>';return}el.innerHTML=rows.map(m=>{const status=m.mapping?.status==='source_incomplete'?'AA / INCOMPLETE':m.mapping?.identityStatus==='stealth_unverified'?'STEALTH / UNVERIFIED':m.mapping?.identityStatus==='external_verified_noncomparable'?'EXTERNAL / NON-COMPARABLE':'EXTERNAL / VERIFIED';const src=m.mapping?.externalSource;const ev=m.mapping?.externalEvidence;const evInfo=ev&&typeof ev==='object'?`${ev.label||'External evidence'}\n${(ev.metrics||[]).map(x=>`${x.name}: ${x.score}`).join('\n')}\n${ev.method||''}\nSource: ${ev.url||''}`:null;const evidence=evInfo?`<div class="external-evidence">External benchmarks <button type="button" class="estimate-icon" aria-label="External benchmark evidence for ${esc(m.name)}" data-estimate="${esc(evInfo)}" aria-describedby="estimate-tooltip">${INFO_SVG}</button> <a href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">${esc(ev.label||'Source')}</a></div>`:typeof ev==='string'?`<div class="external-evidence">${esc(ev)}</div>`:'';const link=src?.url?`<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.label||'External source')}</a>`:'No external source recorded';if(m.mapping?.identityStatus==='external_verified_noncomparable')return `<article class="unranked-item"><strong>${esc(m.name)}</strong> / ${esc(m.mapping?.reason||'Decision model; not comparable to the AA ranking.')}</article>`;return `<article class="unranked-item"><div><strong>${esc(m.name)}</strong> <span class="badge">${esc(status)}</span></div><div>${esc(m.modelEligibility?.reason||m.mapping?.reason||'Not ranked.')} ${m.modelEligibility?.missingRoles?.length?'Missing roles: '+esc(m.modelEligibility.missingRoles.join(', ')):''}</div><div>${link}</div>${evidence}</article>`}).join('');}
function sortedRows(){const q=state.query.toLowerCase();return state.data.models.filter(m=>{if(q&&!m.name.toLowerCase().includes(q))return false;return metricValue(m)!=null}).sort((a,b)=>{const av=metricValue(a),bv=metricValue(b);if(state.sort==='name')return state.dir*a.name.localeCompare(b.name);return state.dir*(av-bv)})}
function render(){
  document.querySelectorAll('#roles button').forEach(b=>b.classList.toggle('active',b.dataset.role===state.role));
  document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===state.mode));
  const d=state.data;
  $('#status').textContent='Last updated: '+(d.benchmarkDate||d.date);
  renderModelNotices();
  $('#metricHeading').textContent=state.mode==='quality'?'Role Quality ↑':state.mode==='budget'?'Budget Role Score ↑':'Balanced Score ↑';
  $('#modeNote').innerHTML=state.mode==='quality'?'Quality ignores price completely and ranks only the role-quality score. Coding roles still include the validated CAI* adjustment. See <a href="./methodology.html">methodology</a>.':state.mode==='budget'?'Budget ranks each role using 40% role-quality percentile and 60% affordability percentile. The cost per task is shown separately. The recommended Budget lineup optimizes that same 40/60 score as a complete portfolio, while respecting Intelligence, cost-cutoff, diversity and coding constraints. See <a href="./methodology.html">methodology</a>.':'Balanced combines cohort-relative quality and affordability percentiles (75% / 25%). Quality ignores price entirely. See <a href="./methodology.html">methodology</a> for the exact role formula, task-cost normalization and CAI estimation validation.';
  if(d.methodologyVersion>=10){
    const coverage=d.roleCoverage?.[state.role];
    const complete=d.modelCoverage;
    const activeModels=d.models.filter(m=>m.generationEligibility?.eligible!==false&&m.mapping?.identityStatus!=='external_verified_noncomparable');
    $('#catalogueCoverage').innerHTML=`Methodology v10 · ${complete?.completeOffers??0}/${activeModels.length} active general-purpose offers evaluated for all 8 roles · ${coverage?.offers??0} observed + ${coverage?.estimatedOffers??0} estimated for ${esc(state.role)}${complete?.completeOffers?' · '+(100*coverage.offers/complete.completeOffers).toFixed(1)+'% measured':''}`;
    const modeDescription=state.mode==='quality'?'Quality ignores price.':state.mode==='budget'?'Budget uses 40% role-quality percentile and 60% affordability percentile.':'Table rankings: Balanced uses 75% role-quality percentile and 25% affordability percentile. Recommended portfolios start from pure role quality; Balanced/Budget have no relative Intelligence floor.';
    $('#modeNote').innerHTML=modeDescription+' Every eligible model is evaluated for all eight roles. Missing inputs use labeled estimates. Security Reviewer and Code Reviewer use within-source percentiles. The info button gives the original result and source for each measurement. Ranking uses the point estimate. The info button shows estimated weight and downside separately. Only the two latest catalog generations per series are active; Claude tiers are separate series. Coding scores have no CAI* overlay.';
  }
  const globalRank=new Map(state.data.models.filter(m=>metricValue(m)!=null).sort((a,b)=>metricValue(b)-metricValue(a)).map((m,i)=>[m,i+1]));
  renderUnranked();
  const rs=sortedRows();$('#empty').hidden=rs.length>0;
  $('#rows').innerHTML=rs.map(m=>`<tr><td class="num rank">${globalRank.get(m)}</td><td><span class="model">${esc(m.name)}</span>${effortLabel(m)}${estimateIcon(m)}</td><td class="num value-main">${metricDisplay(m)}</td><td class="num">${costDisplay(m)}${taskCostNote(m)}</td><td>${noteHtml(m)}</td></tr>`).join('');
}
$('#search').addEventListener('input',e=>{state.query=e.target.value;render()});
document.querySelector('.ranking-modes').addEventListener('click',e=>{const b=e.target.closest('button[data-mode]');if(!b)return;state.mode=b.dataset.mode;state.sort='value';state.dir=-1;render()});
document.querySelector('.lineup-modes').addEventListener('click',e=>{const b=e.target.closest('button[data-lineup-mode]');if(!b)return;state.lineupMode=b.dataset.lineupMode;renderLineup()});
document.querySelector('thead').addEventListener('click',e=>{const th=e.target.closest('th[data-sort]');if(!th)return;const s=th.dataset.sort;if(state.sort===s)state.dir*=-1;else{state.sort=s;state.dir=s==='name'?1:-1}render()});
load();
