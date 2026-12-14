// Explicit analogies, not AA measurements or statistically calibrated predictions.
const finite=Number.isFinite;
const clamp=n=>Math.max(0,Math.min(100,n));
const round=n=>Math.round(n*1e6)/1e6;
export function validateApproximationPolicy(policy,roles){
  if(!policy?.enabled)return;
  const pointRanking=policy.roleRanking==='point-estimate'&&policy.maxSeatsPerPortfolio===null;
  const legacyRanking=policy.roleRanking==null&&policy.maxSeatsPerPortfolio===1;
  if((!pointRanking&&!legacyRanking)||policy.method!=='anchor-envelope-v1')throw new Error('Invalid approximation policy');
  const names=new Set();
  for(const recipe of policy.recipes){
    if(names.has(recipe.model)||!recipe.sources?.length||recipe.sources.some(s=>!/^https:\/\//.test(s.url))||!recipe.anchors?.length||!recipe.roles?.length||recipe.roles.some(r=>r==='security-reviewer'||!roles.some(x=>x.id===r)))throw new Error('Invalid approximation evidence or role');
    if(recipe.anchorGenerationPolicy!=null&&(recipe.anchorGenerationPolicy!=='historical-evidence-only'||recipe.kind!=='external-launch-version'))throw new Error('Historical anchors require a reviewed launch-version comparison');
    names.add(recipe.model);
    const minimum=recipe.kind==='serving-variant'?5:recipe.kind==='related-architecture'?15:20;
    if(!finite(recipe.margin)||recipe.margin<minimum||recipe.margin>100||!/^\d{4}-\d{2}-\d{2}$/.test(recipe.reviewAfter))throw new Error('Insufficient approximation margin or review date');
    if(recipe.targetSlug&&(!recipe.requiredObserved?.length||recipe.requiredObserved.length<2))throw new Error('Partial AA analogies require observed target evidence');
  }
}
export function applyRoleApproximations(models,policy,generatedAt,roles=[],referenceModels=[]){
  if(!policy?.enabled)return models;
  const evidence=[...models,...referenceModels];
  for(const m of models){
    const recipe=policy.recipes.find(r=>r.model===m.name);
    // An AA/source extraction failure must never silently become a proxy.
    if(!recipe||m.generationEligibility?.eligible===false&&recipe.kind!=='same-release-effort')continue;
    const partial=!!recipe.targetSlug;
    if(partial){
      if(m.aaModel?.slug!==recipe.targetSlug||m.mapping?.slug!==recipe.targetSlug||recipe.requiredObserved.some(key=>!finite(m.benchmarks[key])||m.benchmarkProvenance[key]?.measurementKind!=='observed'))continue;
    }else if(m.aaModel||m.mapping?.slug)continue;
    if(generatedAt.slice(0,10)>recipe.reviewAfter){m.approximationUnavailableReason='Evidence review expired';continue;}
    const anchors=recipe.anchors.map(slug=>evidence.find(a=>a.aaModel?.slug===slug&&!a.approximation&&(a.generationEligibility?.eligible!==false||policy.roleRanking==='point-estimate'||recipe.anchorGenerationPolicy==='historical-evidence-only'||recipe.kind==='same-release-effort')));
    if(anchors.some(a=>!a)) {m.approximationUnavailableReason='An observed anchor is unavailable or historical';continue;}
    const intel=anchors.map(a=>a.aaModel.intelligenceIndex);
    const completeIntelligence=intel.every(finite);
    const lower=completeIntelligence?round(clamp(Math.min(...intel)-recipe.margin)):null;
    m.approximation={status:'estimated',method:policy.method,kind:recipe.kind,anchors:recipe.anchors,evidenceIds:[...(partial?['aa:'+m.aaModel.slug]:[]),...recipe.anchors.map(s=>'aa:'+s)],...(recipe.evidenceFamilies?{evidenceFamilies:recipe.evidenceFamilies}:{}),margin:recipe.margin,sources:recipe.sources,reviewAfter:recipe.reviewAfter,scope:recipe.roles,reason:recipe.reason,portfolioAllowed:m.generationEligibility?.eligible!==false,intelligence:{status:completeIntelligence?'estimated':'unavailable',referenceVersion:models.find(a=>a.aaModel?.intelligenceIndexVersion)?.aaModel.intelligenceIndexVersion??'5.0',estimate:completeIntelligence?round(Math.min(...intel)):null,cutoffLowerBound:lower,reason:completeIntelligence?'Minimum observed anchor Intelligence minus policy margin; heuristic, not a confidence bound':'All anchor Intelligence observations must be available; no residual estimator or cross-version substitution'}};
    for(const role of recipe.roles){
      const scores=anchors.map(a=>a.roleScores[role]);
      if(scores.some(s=>s?.completeness!=='complete'||!finite(s.rankingQuality)))continue;
      if(partial||m.roleScores[role]?.coverageWeight>0){
        if(m.roleScores[role]?.completeness==='complete')continue;
        const spec=roles.find(r=>r.id===role);if(!spec?.weights)continue;
        let central=0,low=0,high=0;const observed=[],estimated={};
        for(const [key,weight]of Object.entries(spec.weights)){
          if(finite(m.benchmarks[key])){central+=weight*m.benchmarks[key];low+=weight*m.benchmarks[key];high+=weight*m.benchmarks[key];observed.push(key);}
          else{
            const values=anchors.map(a=>a.benchmarks[key]);if(values.some(v=>!finite(v)))throw new Error('Incomplete analogue component');
            const reference=Math.min(...values),lowerValue=clamp(reference-recipe.margin),upperValue=clamp(Math.max(...values)+recipe.margin);
            central+=weight*reference;low+=weight*lowerValue;high+=weight*upperValue;
            estimated[key]={reference,lower:lowerValue,upper:upperValue,weight};
          }
        }
        if(!observed.length)continue;
        const measurement=m.roleScores[role];
        m.roleScores[role]={status:'estimated',completeness:'estimated',measurementKind:'estimated',score:round(central),rankingQuality:round(low),rankingValue:null,coverageWeight:measurement.coverageWeight,missingComponents:Object.keys(estimated),scoreRange:{lower:round(low),upper:round(high)},observedRole:structuredClone(measurement),provenance:{method:'observed-plus-anchor-envelope-v1',anchors:recipe.anchors,sources:recipe.sources,margin:recipe.margin,observedComponents:observed,estimatedComponents:estimated,interpretation:'Observed contributions are preserved exactly; only missing contributions use heuristic anchor values. No raw benchmark is imputed and the range is not a confidence interval.'}};
        continue;
      }
      const values=scores.map(s=>s.rankingQuality),central=round(Math.min(...values));
      const range={lower:round(clamp(central-recipe.margin)),upper:round(clamp(Math.max(...values)+recipe.margin))};
      m.roleScores[role]={status:'estimated',completeness:'estimated',measurementKind:'estimated',score:central,rankingQuality:range.lower,rankingValue:null,scoreRange:range,missingComponents:[],provenance:{method:policy.method,anchors:recipe.anchors,sources:recipe.sources,margin:recipe.margin,interpretation:'Heuristic role analogy. Ranking uses the lower policy value. No raw benchmark is imputed; range is not a confidence interval.'}};
    }
    if(recipe.kind==='same-release-effort'||Object.values(m.roleScores).some(s=>s.status==='estimated')){m.mapping.status=partial?'partial_approximated':'approximated';m.mapping.reason=recipe.reason;}
    else {delete m.approximation;m.approximationUnavailableReason='No complete observed anchor role';}
  }
  return models;
}
// Apply the same ranking basis after observation, analogy and diagnostic scoring.
export function applyRoleRanking(models,policy,roles,referenceModels=[],reportUncertainty=false){
  if(policy?.roleRanking!=='point-estimate')return;
  const references=new Map();
  for(const model of [...referenceModels,...models]){
    if(model.aaModel?.slug&&!references.has(model.aaModel.slug))references.set(model.aaModel.slug,model);
  }
  for(const model of models){
    for(const spec of roles){
      const role=model.roleScores[spec.id];
      if(!role||!['valid','estimated'].includes(role.status))continue;
      const weights=spec.weights??{[spec.externalBenchmark]:1};
      const missing=Object.keys(weights).filter(key=>!finite(model.benchmarks[key]));
      const inputs=Object.entries(weights).filter(([key])=>finite(model.benchmarks[key])).map(([key,weight])=>({benchmark:key,weight,value:model.benchmarks[key],status:'observed'}));
      if(missing.length){
        const provenance=role.provenance;
        const donors=(provenance?.anchors??[]).map(slug=>references.get(slug)).filter(Boolean);
        if(missing.every(k=>finite(provenance?.estimatedComponents?.[k]?.reference))){
          for(const key of missing)inputs.push({benchmark:key,weight:weights[key],value:provenance.estimatedComponents[key].reference,status:'estimated',anchors:provenance.anchors});
        }else if(provenance?.method==='anchor-envelope-v1'){
          const anchor=donors.filter(a=>Object.keys(weights).every(k=>finite(a.benchmarks[k]))).sort((a,b)=>a.roleScores[spec.id].score-b.roleScores[spec.id].score)[0];
          if(!anchor)throw Error('Missing component reference for '+model.name+'/'+spec.id);
          for(const key of missing)inputs.push({benchmark:key,weight:weights[key],value:anchor.benchmarks[key],status:'estimated',anchors:[anchor.aaModel.slug]});
        }else if(provenance?.method?.startsWith('matched-role-diagnostics')){
          // A whole-role diagnostic supplies one estimate for the uncovered weight.
          // Its tasks do not measure each of the missing benchmarks independently.
          const weight=missing.reduce((total,k)=>total+weights[k],0);
          const observed=inputs.reduce((total,input)=>total+input.weight*input.value,0);
          inputs.push({method:provenance.method,covers:missing,weight,value:(role.score-observed)/weight,status:'estimated',anchors:provenance.anchors});
        }else throw Error('Missing role evidence for '+model.name+'/'+spec.id);
      }
      const total=inputs.reduce((sum,input)=>sum+input.weight*input.value,0);
      if(!finite(total)||Math.abs(total-role.score)>0.000002)throw Error('Role inputs do not reproduce '+model.name+'/'+spec.id);
      role.inputs=inputs;
      if(role.status!=='estimated')continue;
      if(!finite(role.score)||role.score<role.scoreRange.lower-1e-6||role.score>role.scoreRange.upper+1e-6)throw Error('Invalid role estimate for '+model.name);
      role.rankingQuality=role.score;
      role.rankingBasis='point-estimate';
      if(reportUncertainty){
        role.uncertainty={
          estimatedWeight:round(missing.reduce((sum,key)=>sum+weights[key],0)),
          downsidePoints:round(Math.max(0,role.score-role.scoreRange.lower)),
          appliedPenalty:round(role.score-role.rankingQuality)
        };
      }
      if(role.provenance.method==='observed-profile-envelope-v1')role.provenance.interpretation='Observed contributions keep their measured values. Missing contributions use the documented reference values. The uncertainty range is heuristic.';
      if(role.provenance.method==='anchor-envelope-v1')role.provenance.interpretation='The measured reference supplies the estimated role score. The uncertainty range is heuristic.';
    }
  }
}
export function portfolioIntelligence(m){
  if(!m.aaModel?.estimated&&finite(m.aaModel?.intelligenceIndex))return m.aaModel.intelligenceIndex;
  if(m.approximation)return m.approximation.portfolioAllowed===true&&m.approximation.intelligence.status==='estimated'?m.approximation.intelligence.cutoffLowerBound:NaN;
  const n=m.aaModel?.estimated?m.aaModel.cutoffLowerBound:m.aaModel?.intelligenceIndex;
  return finite(n)?n:NaN;
}
export function portfolioRoleQuality(m,role){
  if(m.modelEligibility?.eligible===false)return NaN;
  const s=m.roleScores?.[role];
  if(s?.completeness==='estimated')return m.approximation?.portfolioAllowed===true&&m.approximation.scope.includes(role)&&s.measurementKind==='estimated'&&finite(s.rankingQuality)&&s.rankingQuality===(s.rankingBasis==='point-estimate'?s.score:s.scoreRange?.lower)?s.rankingQuality:NaN;
  return s?.completeness&&s.completeness!=='complete'?NaN:finite(s?.rankingQuality)?s.rankingQuality:NaN;
}
export const approximationSeats=assign=>[...assign].filter(([role,m])=>m.roleScores?.[role]?.status==='estimated'||m.approximation&&!finite(m.aaModel?.intelligenceIndex)).length;
export function independentEvidence(a,b,roleA=null,roleB=null){
  const ids=(m,role)=>role&&m.aaModel&&m.roleScores[role]?.status==='valid'?['aa:'+m.aaModel.slug]:role&&m.roleScores[role]?.provenance?.anchors?[...(m.aaModel?['aa:'+m.aaModel.slug]:[]),...m.roleScores[role].provenance.anchors.map(s=>'aa:'+s)]:m.approximation?.evidenceIds??[m.aaModel?.slug?'aa:'+m.aaModel.slug:'model:'+m.name];
  const family=m=>/^Claude\b/.test(m.name)?'Claude':/^GPT-/.test(m.name)?'GPT':/^Gemini\b/.test(m.name)?'Gemini':null;
  if(a.approximation?.evidenceFamilies?.includes(family(b))||b.approximation?.evidenceFamilies?.includes(family(a)))return false;
  if(roleA&&roleB&&a.roleScores?.[roleA]?.inputs&&b.roleScores?.[roleB]?.inputs){
    // Shared estimation references can describe two different deployed models.
    const identities=model=>new Set([model.name,model.routeCapabilities?.id,model.aaModel?.slug,model.effortReference?.slug,
      ...(model.approximation?.kind==='serving-variant'?model.approximation.anchors:[])].filter(Boolean));
    const peers=identities(b);
    return ![...identities(a)].some(id=>peers.has(id));
  }
  return !ids(a,roleA).some(id=>ids(b,roleB).includes(id));
}

export function workerComparisonQuality(model,role){
  const score=model.roleScores[role];
  return score?.status==='estimated'&&score.rankingBasis!=='point-estimate'?score.scoreRange.upper:portfolioRoleQuality(model,role);
}
export function reviewerQualityPasses(reviewer,workers,delta){
  if(!Number.isFinite(delta)||delta<=0)throw new Error('Invalid reviewer quality delta');
  const quality=portfolioRoleQuality(reviewer,'code-reviewer');
  return Number.isFinite(quality)&&workers.filter(Boolean).every(worker=>{
    const workerQuality=workerComparisonQuality(worker,'code-reviewer');
    return Number.isFinite(workerQuality)&&quality+1e-9>=workerQuality+delta;
  });
}
