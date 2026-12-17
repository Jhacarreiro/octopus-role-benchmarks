import {prepareReview,reviewVersion} from './security-review.mjs';
import {prepareCodeReview,codeReviewVersion} from './code-review.mjs';
import {attachDeepsec,deepsecUrl} from '../aa-deepsecbench.mjs';
import {legacyCyberConfig} from '../aa-cyber-index.mjs';
import {applyBenchmarkTaskCosts,legacyTaskBasis,taskBasis,validateBenchmarkTaskCost} from './benchmark-task-cost.mjs';
import {applyModelTaskCosts,repriceTask,taskBuckets} from './model-task-cost.mjs';
import {selectKaggleSciCode,selectKaggleLcr} from './kaggle-scicode.mjs';
import {maximumEffort,singleSettingEvidence,selectRouteObservation} from './route-evidence.mjs';
import {effectiveRecipes} from './recipe-review.mjs';
import {compatibleIndexFamily,declaredSuite,intelligenceEvidence} from './aa-index.mjs';
import {applyBalancedScores} from './balanced-score.mjs';
import {planEconomics,planAdjustedTaskCost} from './plan-economics.mjs';
import {portfolioIntelligence,applyRoleRanking,applyRoleApproximations,validateApproximationPolicy} from './role-approximations.mjs';
import {generationWindows,generationEligibility} from './generation-window.mjs';
import {applyModelProfiles} from './model-profile.mjs';

const finite=Number.isFinite;
const round=(n,d=6)=>Math.round((n+Number.EPSILON)*10**d)/10**d;
// Account for every commercial offer, including historical/non-comparable
// entries and paid duplicates superseded by a free offer. Assessment is not
// admission to a portfolio and never manufactures a missing role measurement.
export function assessCatalogue(snapshot,offers){
  if(offers.length!==snapshot.counts.commandCodeRows)throw new Error('Catalogue offer accounting mismatch');
  const entries=offers.map((offer,index)=>{
    const m=snapshot.models.find(m=>m.name===offer.name&&!!m.free===!!offer.free);
    if(!m&&!(offer.free!==true&&snapshot.models.some(m=>m.name===offer.name&&m.free)))throw new Error(`Unaccounted catalogue offer: ${offer.name}`);
    if(!m)return {offer:index+1,name:offer.name,free:!!offer.free,routeId:offer.routeCapabilities?.id,inputPerM:offer.inputPerM,outputPerM:offer.outputPerM,status:'superseded',reason:'Free offer supersedes paid duplicate',roles:null};
    const roles=Object.fromEntries(snapshot.roles.map(r=>{const s=m.roleScores[r.id];return [r.id,{status:s?.status==='valid'?'observed':s?.status==='estimated'?'estimated':'unavailable',score:s?.score??null,...(s?.inputs?{inputs:s.inputs}:{}),missingComponents:s?.missingComponents??Object.keys(r.weights??{[r.externalBenchmark]:1})}];}));
    const statuses=Object.values(roles).map(r=>r.status),complete=statuses.every(s=>s!=='unavailable');
    const alternateMeasurements={};
    const review=m.benchmarkProvenance.securityReview;
    if(review)alternateMeasurements.securityReview=review;
    const codeRev=m.benchmarkProvenance.codeReview;
    if(codeRev)alternateMeasurements.codeReview=codeRev;
    for(const [metric,field] of [['scicode','sciCode'],['lcr','aaLcr']]){
      const proof=m.benchmarkProvenance[metric];
      if(proof?.implementation==='Kaggle Benchmarks')alternateMeasurements[field]={value:m.benchmarks[metric],source:proof.implementation,url:proof.sourceUrl,effort:proof.effort,effortBasis:proof.effortBasis};
    }
    const task=m.taskEfficiency;
    const cost=task?.tokenEvidence?{planAdjustedUsd:task.planAdjustedCostPerTaskUsd,creditBurnUsd:task.commandCodeCostPerTaskUsd,tokenBasis:task.costBasis,estimatedBuckets:task.tokenEvidence.estimatedBuckets,...(task.tokenEvidence.tests?{exactTests:task.tokenEvidence.exactTests,measuredPercent:task.tokenEvidence.observedPercent,requestedEffort:task.tokenEvidence.requestedEffort,references:task.tokenEvidence.references.map(r=>r.slug)}:{})}:null;
    const status=m.mapping.identityStatus==='external_verified_noncomparable'?'non-comparable':complete?(statuses.includes('estimated')?'complete-with-estimates':'complete-observed'):statuses.some(s=>s!=='unavailable')?'partial':'unavailable';
    return {offer:index+1,name:m.name,free:!!m.free,routeId:offer.routeCapabilities?.id,status,historical:m.generationEligibility?.eligible===false,rankingEligible:m.modelEligibility?.eligible??false,...(snapshot.routeCoverageVersion?{portfolioConsidered:!!m.modelEligibility?.eligible,portfolioIntelligence:finite(portfolioIntelligence(m))?portfolioIntelligence(m):null,portfolioIntelligenceKind:finite(m.aaModel?.intelligenceIndex)?'observed':m.approximation?.intelligence.status??'unavailable',effort:m.aaModel?.effort??null,...(m.aaModel?.effortEvidence?{effortEvidence:m.aaModel.effortEvidence}:{}),...(snapshot.routeCoverageVersion===2?{targetReasoningEffort:m.targetReasoningEffort,reference:m.effortReference??null,historicalCatalogueIntelligence:m.routeCapabilities.catalogueIntelligence??null}:{})}:{}),...alternateMeasurements,...(cost?{taskCost:cost}:{}),reason:m.modelEligibility?.reason??null,aaSlug:m.aaModel?.slug??null,intelligence:m.aaModel?.intelligenceIndex??null,intelligenceVersion:m.aaModel?.intelligenceIndexVersion??null,roles};
  });
  const counts=Object.fromEntries(['complete-observed','complete-with-estimates','partial','unavailable','non-comparable','superseded'].map(s=>[s,entries.filter(e=>e.status===s).length]));
  return {schemaVersion:1,generatedAt:snapshot.generatedAt,methodologyVersion:snapshot.methodologyVersion,rawOffers:offers.length,assessedOffers:entries.length,counts,entries};
}
export function normalizeObservation(raw,spec){
  if(raw==null)return null;
  if(!finite(raw))throw new Error(`Non-numeric ${spec.label} observation`);
  const [min,max]=spec.rawRange;
  if(raw<min||raw>max)throw new Error(`Out-of-scale ${spec.label} observation`);
  if(spec.normalization==='raw-comparator')return raw;
  if(spec.normalization==='briefcase-elo-v1.1')return round(100*Math.max(0,Math.min(1,(raw-500)/2000)));
  return round(raw*(spec.multiplier??100)+(spec.offset??0));
}
export function scoreRole(role,benchmarks){
  const weights=role.externalBenchmark?{[role.externalBenchmark]:1}:role.weights;
  let lower=0,coverage=0;const missing=[];
  for(const [key,weight]of Object.entries(weights)){
    if(!finite(benchmarks[key]))missing.push(key);
    else {lower+=weight*benchmarks[key];coverage+=weight;}
  }
  const complete=missing.length===0;
  return {status:complete?'valid':'partial',completeness:complete?'complete':coverage?'partial':'unavailable',score:complete?round(lower):null,rankingQuality:complete?round(lower):null,rankingValue:null,coverageWeight:round(coverage),missingComponents:missing,scoreRange:{lower:round(lower),upper:round(lower+100*(1-coverage))}};
}
export function validateRoleConfig(config){
  if(config.schemaVersion!==10||config.roles?.length!==8)throw new Error('Expected eight v10 roles');
  if(config.intelligenceEstimator?.enabled!==false||config.ranking?.codingAgentWeight!==0)throw new Error('v10 estimators and CAI overlay must remain disabled');
  validateApproximationPolicy(config.approximations,config.roles);
  if(config.profileCompletion?.enabled){
    const p=config.profileCompletion;
    if(p.medianBenchmarks!==undefined&&(!Array.isArray(p.medianBenchmarks)||p.maxAnchors!==3||
      p.medianBenchmarks.some(k=>!config.benchmarks[k]||config.benchmarks[k].experimental)))
      throw Error('Invalid median benchmark policy');
    if(!config.approximations?.enabled||config.coverageScope!=='all-roles'||p.method!=='observed-profile-envelope-v1'||[p.minSharedBenchmarks,p.minAnchors,p.maxAnchors,p.reviewDays].some(n=>!Number.isInteger(n)||n<1)||[p.margin,p.securityMargin,p.externalMargin].some(n=>!finite(n)||n>100)||p.minSharedBenchmarks<2||p.minAnchors<2||p.maxAnchors<p.minAnchors||p.maxAnchors>5||p.reviewDays>30||p.margin<25||p.securityMargin<35||p.externalMargin<40)throw new Error('Invalid complete-model profile policy');
  }
  if(config.benchmarks.securityReview&&(config.benchmarks.securityReview.version!==reviewVersion||
      config.roles.find(r=>r.id==='security-reviewer')?.externalBenchmark!=='securityReview'))
    throw Error('Inconsistent Security Reviewer configuration');
  if(config.benchmarks.codeReview&&(config.benchmarks.codeReview.version!==codeReviewVersion||
      config.roles.find(r=>r.id==='code-reviewer')?.externalBenchmark!=='codeReview'))
    throw Error('Inconsistent Code Reviewer configuration');
  const identityNames=new Set();
  for(const v of config.verifiedIdentities??[]){if(identityNames.has(v.model)||!v.slug||!v.id||!/^https:\/\//.test(v.sourceUrl))throw new Error('Invalid verified selective identity');identityNames.add(v.model);}
  for(const r of config.roles){
    const weights=r.externalBenchmark?{[r.externalBenchmark]:1}:r.weights;
    if(!weights||Math.abs(Object.values(weights).reduce((a,b)=>a+b,0)-1)>1e-9||Object.values(weights).some(w=>!finite(w)||w<=0))throw new Error(`Invalid weights for ${r.id}`);
    for(const key of Object.keys(weights))if(!config.benchmarks[key])throw new Error(`Unknown benchmark ${key}`);
  }
}
export function datedRelease(slug,base){
  return typeof slug==='string'&&slug.startsWith(base+'-')&&/^\d{4}$/.test(slug.slice(base.length+1));
}

function validIsoDate(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  const time=Date.parse(date);
  return finite(time)&&new Date(time).toISOString().slice(0,10)===date;
}
export function validReleaseDate(slug,date){
  return validIsoDate(date)&&slug.endsWith('-'+date.slice(5).replace('-',''));
}
export function seriesRelease(slug,base){
  return slug===base||datedRelease(slug,base);
}
export function validSeriesReleaseDate(slug,base,date){
  return datedRelease(slug,base)?validReleaseDate(slug,date):slug===base&&validIsoDate(date);
}

// The sitemap suffix is MMDD. Only the exact AA model object supplies the
// year. An undated base slug can also hold the newest release before archiving.
export function latestCatalogMapping(offer,pages,config,asOf){
  const rule=config.latestCatalogAliases?.find(r=>r.model===offer.name);
  if(!rule)return null;
  const fields=config.roles.flatMap(role=>Object.keys(role.weights??{}).map(key=>config.benchmarks[key].sourceField));
  let latest;
  for(const [slug,variants] of pages){
    if(!seriesRelease(slug,rule.baseSlug))continue;
    const row=selectRouteObservation(variants[0],variants,offer.routeCapabilities);
    if(!row?.id||row.release!==slug||!validSeriesReleaseDate(slug,rule.baseSlug,row.releaseDate)||!(Date.parse(asOf)-Date.parse(row.releaseDate)>=86400000))continue;
    if(!fields.some(field=>finite(row[field])))continue;
    if(!latest||row.releaseDate>latest.releaseDate)latest=row;
  }
  if(!latest)throw Error('No dated AA measurement at the requested effort for '+offer.name);
  return {slug:latest.release,releaseDate:latest.releaseDate,status:'exact',latestCatalogResolved:true,
    identityStatus:'latest-serving-assumption',reason:rule.reason};
}
export function selectiveMapping(offer,config){
  if(offer.routeCapabilities&&(offer.mapping?.originalSlug||offer.mapping?.incompatibleSource))return {...offer.mapping};
  const verified=config.verifiedIdentities?.find(v=>v.model===offer.name);
  if(!verified)return {...offer.mapping};
  if(offer.mapping?.slug&&offer.mapping.slug!==verified.slug)throw new Error('Conflicting selective identity');
  return {slug:verified.slug,status:'exact',identityStatus:'public_verified',verifiedModelUuid:verified.id,externalSource:{label:verified.label,url:verified.sourceUrl},reason:verified.reason};
}
// Reference observations at other settings stay outside the ranked models.
function completeProfiles(models,config,generatedAt,version,reviews,referenceRows,indexVersion){
  const recipes=effectiveRecipes(config.approximations,reviews,generatedAt);
  const byName=new Map((recipes?.recipes??[]).map(r=>[r.model,r]));
  const references=new Map();
  for(const m of models.filter(m=>m.effortReference)){
    const info=m.effortReference,row=referenceRows?.[info.slug];
    if(version!==2||!row?.id||row.id!==info.id||row.slug!==info.slug||!info.release||row.release!==info.release||row.effort!==info.effort||m.aaModel||m.targetReasoningEffort===row.effort||m.targetReasoningEffort!==maximumEffort(m.routeCapabilities))throw Error('Invalid cross-effort evidence for '+m.name);
    const benchmarks={};
    for(const [key,spec] of Object.entries(config.benchmarks)){
      if(spec.experimental||key==='securityReview'||key==='codeReview')continue;
      const value=normalizeObservation(row[spec.sourceField],spec);
      if(finite(value))benchmarks[key]=value;
    }
    const observed=intelligenceEvidence(row)&&row.intelligenceIndexVersion===indexVersion;
    const ref={aaModel:{slug:row.slug,id:row.id,intelligenceIndex:observed?row.intelligenceIndex:null,intelligenceIndexVersion:observed?indexVersion:null},benchmarks,roleScores:Object.fromEntries(config.roles.map(r=>[r.id,scoreRole(r,benchmarks)])),generationEligibility:m.generationEligibility};
    if(!references.has(row.slug)||m.generationEligibility.eligible)references.set(row.slug,ref);
    const reason=m.benchmarkProvenance.securityReview?
      'Security Reviewer has a verified measurement. Other missing roles use same-release estimates because AA omitted the effort.':
      'Same release evaluated at '+(row.effort??'unspecified effort')+'. Scores for '+m.targetReasoningEffort+' use a conservative analogy.';
    byName.set(m.name,{model:m.name,kind:'same-release-effort',anchors:[row.slug],roles:config.roles.filter(r=>!r.externalBenchmark).map(r=>r.id),margin:config.profileCompletion.margin,sources:[{url:row.sourceUrl,summary:reason,capturedAt:generatedAt.slice(0,10)}],reviewAfter:generatedAt.slice(0,10),reason});
  }
  for(const m of models){
    const recipe=byName.get(m.name),review=m.benchmarkProvenance.securityReview;
    if(recipe?.kind==='serving-variant'&&review?.source==='aa'&&review.identitySources)
      byName.set(m.name,{...recipe,reason:'The publisher identifies this serving variant as '+review.release+
        '. Security Reviewer uses the published result at '+review.effort+'. Other missing roles retain their serving-variant estimates.'});
  }
  const policy=recipes?.enabled?{...recipes,recipes:[...byName.values()]}:recipes;
  validateApproximationPolicy(policy,config.roles);
  const evidence=[...references.values()];
  applyRoleApproximations(models,policy,generatedAt,config.roles,evidence);
  applyModelProfiles(models,config,generatedAt,version,evidence);
  return evidence;
}
function snapshotApproximationPolicy(config){
  const policy=config.approximations;
  return policy?.enabled?{enabled:true,method:policy.method,...(config.profileCompletion?.medianBenchmarks?{medianBenchmarks:config.profileCompletion.medianBenchmarks}:{}),maxSeatsPerPortfolio:policy.maxSeatsPerPortfolio,...(policy.roleRanking?{roleRanking:policy.roleRanking}:{})}:{enabled:false};
}
export function buildRoleSnapshot({offers,observations,deepsecBenchAA,reviewBoards,codeReviewBoards,config,policy,generatedAt,rawOfferCount=offers.length,providerModels=null,frozenCosts=null,routeCoverageVersion=null,recipeReviews=null,kaggleSciCode=null,kaggleLcr=null,taskUsage=null}){
  validateRoleConfig(config);
  if(config.benchmarks.deepsecBenchAA)observations=attachDeepsec(observations,deepsecBenchAA);
  const securityReviewSources=config.benchmarks.securityReview
    ?{aa:deepsecBenchAA,vercel:reviewBoards?.vercel,cwe:reviewBoards?.cwe}:null;
  const review=securityReviewSources?prepareReview(securityReviewSources):null;
  const codeReviewSources=config.benchmarks.codeReview&&codeReviewBoards?{bughunt:codeReviewBoards.bughunt,codereviewbench:codeReviewBoards.codereviewbench}:null;
  const codeRev=codeReviewSources?prepareCodeReview(codeReviewSources):null;
  const sources=new Map();
  for(const row of observations){if(sources.has(row.slug))throw new Error(`Duplicate AA identity ${row.slug}`);sources.set(row.slug,row);}
  if(!observations.length||observations.every(r=>r.sourceUnavailableReason))throw new Error('Global AA extraction failure');
  const numeric=observations.filter(r=>Number.isFinite(r.intelligenceIndex)&&r.intelligenceIndexIsEstimated!==true);
  const eligible=numeric.filter(r=>intelligenceEvidence(r));
  const explicit=numeric.filter(r=>r.intelligenceIndexRevisionSource==='explicit-page-title');
  const indexVersions=[...new Set([...explicit,...eligible].map(r=>r.intelligenceIndexVersion))];
  if(indexVersions.length>1)throw new Error('Mixed Intelligence versions in source observations');
  const indexVersion=indexVersions[0]??null;
  const suites=new Set();
  for(const row of explicit.filter(r=>r.intelligenceIndexDescription!=null)){
    const suite=declaredSuite(row.intelligenceIndexDescription,indexVersion);
    if(!suite)throw new Error('Unrecognized Intelligence component declaration for v'+indexVersion+': '+row.intelligenceIndexDescription);
    suites.add(JSON.stringify(suite.map(([slug])=>slug)));
  }
  if(suites.size>1)throw new Error('Conflicting Intelligence component suites for v'+indexVersion);
  if(numeric.length&&!eligible.length)throw new Error('No verified Intelligence scores for revision '+(indexVersion??'unknown')+' across '+numeric.length+' numeric rows. Check the source revision, declared evaluations and exact-model component scores.');
  const economics=planEconomics(policy),profile=config.costBasis.normalizedTask.referenceTokenProfile;
  const freeNames=new Set(offers.filter(o=>o.free).map(o=>o.name));
  const retained=offers.filter(o=>o.free||!freeNames.has(o.name));
  const generationPolicy=config.generationPolicy;
  const windows=generationPolicy.enabled?generationWindows(retained,generationPolicy):null;
  const validationIssues=[];
  const taskRows=new Map(taskUsage?.rows?.map(r=>[r.slug,r]));
  const models=retained.map(offer=>{
    const ref=offer.effortReference;
    const candidate=ref&&sources.get(ref.slug);
    const effortEvidence=routeCoverageVersion===2&&ref&&candidate?.id&&ref.id===candidate.id&&
      ref.effort===null&&ref.release===candidate.release&&
      singleSettingEvidence(offer.routeCapabilities,providerModels?.[offer.name],candidate,taskRows.get(ref.slug));
    const mapping=effortEvidence?{
      slug:ref.slug,verifiedModelUuid:ref.id,identityStatus:'public_verified',
      reason:'AA measured the only enabled reasoning mode for this release.',
      externalSource:{label:'Publisher reasoning settings',url:effortEvidence.sourceUrl}
    }:selectiveMapping(offer,config);
    const generation=windows?generationEligibility({...offer,mapping},windows,generationPolicy):null;
    const source=mapping.slug?sources.get(mapping.slug):null;
    if(mapping.latestCatalogResolved&&mapping.releaseDate){
      const base=config.latestCatalogAliases?.find(r=>r.model===offer.name)?.baseSlug;
      if(!base||!source?.id||!seriesRelease(source.release,base)||!validSeriesReleaseDate(source.release,base,mapping.releaseDate)||
         mapping.releaseDate!==source.releaseDate||mapping.releaseDate>generatedAt.slice(0,10))
        throw Error('Inconsistent dated AA observation for '+offer.name);
    }
    const m={...offer,mapping,aaModel:source&&!source.sourceUnavailableReason?{slug:source.slug,id:source.id,variantName:source.name,release:source.release,effort:source.effort,intelligenceIndex:null,intelligenceIndexVersion:null}:null,benchmarks:{},benchmarkProvenance:{},roleScores:{},experimentalBenchmarks:{},diagnostics:{codingAgent:source?.codingAgentObserved?.status==='observed'?source.codingAgentObserved:null},taskEfficiency:null,caiStar:null,codingAgent:null};
    if(effortEvidence){
      delete m.effortReference;
      m.aaModel.effortEvidence=effortEvidence;
    }
    if(generation)m.generationEligibility=generation;
    const measuredReview=review?.select(m,providerModels?.[m.name]);
    if(measuredReview){
      m.benchmarks.securityReview=measuredReview.score;
      m.benchmarkProvenance.securityReview=measuredReview.record;
    }
    const measuredCodeReview=codeRev?.select(m);
    if(measuredCodeReview){
      m.benchmarks.codeReview=measuredCodeReview.score;
      m.benchmarkProvenance.codeReview=measuredCodeReview.record;
    }
    const secondary={scicode:[kaggleSciCode,selectKaggleSciCode],lcr:[kaggleLcr,selectKaggleLcr]};
    for(const [key,[board,select]] of Object.entries(secondary)){
      if(source?.[config.benchmarks[key].sourceField]!=null)continue;
      const observation=select(offer,board,providerModels?.[offer.name]);
      if(!observation)continue;
      m.benchmarks[key]=normalizeObservation(observation.rawValue,config.benchmarks[key]);
      m.benchmarkProvenance[key]={...observation,primaryObservation:null};
    }
    if(!source||source.sourceUnavailableReason){
      if(Object.keys(m.benchmarks).length)for(const role of config.roles)m.roleScores[role.id]=scoreRole(role,m.benchmarks);
      m.sourceUnavailableReason=source?.sourceUnavailableReason??mapping.reason??'No verified AA identity';
      m.mapping.status=mapping.status==='outdated_unscored'?'outdated_unscored':mapping.slug?'source_incomplete':'unscored';
      if(generation?.eligible!==false)validationIssues.push({targetModel:m.name,benchmark:'identity',status:'unavailable',reason:source?.sourceUnavailableReason??mapping.reason??'No verified AA identity'});return m;
    }
    if(!source.id||source.slug!==mapping.slug||mapping.verifiedModelUuid&&source.id!==mapping.verifiedModelUuid)throw new Error(`Unverified source identity for ${m.name}`);
    for(const [key,spec]of Object.entries(config.benchmarks)){
      if(key==='securityReview'||key==='codeReview')continue;
      const raw=source[spec.sourceField]??null,value=normalizeObservation(raw,spec);
      const provenance={status:value==null?'unavailable':spec.lifecycle==='legacy'?'legacy':'observed',measurementKind:value==null?'unavailable':'observed',lifecycle:spec.lifecycle,metricVersion:spec.version,implementation:spec.implementation,rawValue:raw,rawScale:spec.rawRange,normalization:spec.normalization??'linear',sourceField:spec.sourceField,sourceUrl:spec.external?spec.sourceUrl:source.sourceUrl,modelUuid:source.id,effort:source.effort,capturedAt:key==='deepsecBenchAA'?deepsecBenchAA.capturedAt:generatedAt,evaluatedAt:null};
      if(m.benchmarkProvenance[key]?.implementation==='Kaggle Benchmarks'){
        m.benchmarkProvenance[key].primaryObservation=provenance;
        continue;
      }
      if(spec.experimental){m.experimentalBenchmarks[key]={value,provenance};continue;}
      if(value!=null)m.benchmarks[key]=value;
      m.benchmarkProvenance[key]=provenance;
    }
    const evidence=intelligenceEvidence(source),validIntelligence=!!evidence;
    if(validIntelligence){if(source.intelligenceIndex<0||source.intelligenceIndex>100)throw new Error(`Invalid Intelligence scale for ${source.slug}`);m.aaModel.intelligenceIndex=source.intelligenceIndex;m.aaModel.intelligenceIndexVersion=source.intelligenceIndexVersion;}
    m.benchmarkProvenance.intelligenceIndex={status:validIntelligence?'observed':'unavailable',metricVersion:source.intelligenceIndexVersion,evidence,sourceObservation:{intelligenceIndex:source.intelligenceIndex,intelligenceIndexVersion:source.intelligenceIndexVersion,intelligenceIndexIsEstimated:source.intelligenceIndexIsEstimated??null,intelligenceIndexRevisionSource:source.intelligenceIndexRevisionSource??null,...(source.intelligenceIndexDescription==null?{}:{intelligenceIndexDescription:source.intelligenceIndexDescription}),intelligenceIndexEvaluations:source.intelligenceIndexEvaluations??[]},sourceEstimatedFlag:source.intelligenceIndexIsEstimated??null,sourceUrl:source.sourceUrl,modelUuid:source.id,reason:validIntelligence?null:'Versioned observed Intelligence evidence required; all intelligence estimators disabled'};
    if(!validIntelligence&&generation?.eligible!==false)validationIssues.push({targetSlug:source.slug,benchmark:'intelligenceIndex',status:'unavailable',reason:m.benchmarkProvenance.intelligenceIndex.reason});
    for(const role of config.roles){
      const score=scoreRole(role,m.benchmarks);m.roleScores[role.id]=score;
      if(score.status!=='valid'&&generation?.eligible!==false)validationIssues.push({targetSlug:source.slug,benchmark:role.id,status:score.completeness,missingComponents:score.missingComponents,reason:'Incomplete role; complete roles remain independently scoreable'});
    }
    m.mapping.status=Object.values(m.roleScores).every(s=>s.status==='valid')?'exact':Object.values(m.roleScores).some(s=>s.status==='valid')?'partial_scored':'source_incomplete';
    return m;
  });
  const effortReferences=Object.fromEntries(models.filter(m=>m.effortReference).map(m=>[m.effortReference.slug,sources.get(m.effortReference.slug)]));
  const referenceModels=completeProfiles(models,config,generatedAt,routeCoverageVersion,recipeReviews,effortReferences,indexVersion);
  applyRoleRanking(models,config.approximations,config.roles,referenceModels,config.profileCompletion?.reportUncertainty===true);
  for(const issue of validationIssues){
    const model=models.find(m=>issue.targetModel&&m.name===issue.targetModel||issue.targetSlug&&m.aaModel?.slug===issue.targetSlug);
    if(!model?.approximation)continue;
    const estimatedRoles=Object.entries(model.roleScores).filter(([,score])=>score.status==='estimated').map(([role])=>role);
    if(issue.benchmark==='identity')issue.reason=`Direct AA identity unavailable; documented role analogies cover: ${estimatedRoles.join(', ')}`;
    else if(model.roleScores[issue.benchmark]?.status==='estimated'){issue.status='estimated';issue.reason='Missing observed components remain absent; this role uses a documented conservative analogy';}
  }
  if(taskUsage&&(!finite(Date.parse(taskUsage.capturedAt))||![1,2].includes(taskUsage.version)||taskUsage.version===1&&!Array.isArray(taskUsage.references)))throw Error('Invalid task telemetry capture');
  let suiteEvidence;
  if(taskUsage?.version===2&&!frozenCosts)suiteEvidence=applyBenchmarkTaskCosts(models,sources,taskUsage,policy,economics);
  else if(taskUsage&&!frozenCosts)applyModelTaskCosts(models,sources,taskUsage.references,policy,economics,taskUsage.capturedAt);
  else for(const m of models.filter(m=>m.aaModel||m.approximation)){
    const burn=repriceTask(profile,m);
    m.taskEfficiency=frozenCosts?.[m.name]?structuredClone(frozenCosts[m.name]):{commandCodeCostPerTaskUsd:burn,planAdjustedCostPerTaskUsd:round(planAdjustedTaskCost(burn,m,economics)),costBasis:'normalized_reference_v1',costTokenProfile:profile,normalizedTokenProfile:profile,observedTaskTokenProfile:null};
  }
  const observationGaps=validationIssues.splice(0);
  if(config.profileCompletion?.enabled){
    const excluded=new Map();
    for(const m of models.filter(m=>m.generationEligibility?.eligible!==false&&!m.modelEligibility.eligible&&m.mapping.identityStatus!=='external_verified_noncomparable')){
      const key=m.aaModel?.slug??m.mapping.slug??m.name;
      if(!excluded.has(key))excluded.set(key,{targetModel:m.name,targetSlug:m.aaModel?.slug??m.mapping.slug,offers:[],benchmark:'complete-profile',status:'excluded',missingRoles:m.modelEligibility.missingRoles,reason:m.modelEligibility.reason});
      excluded.get(key).offers.push(m.name);
    }
    validationIssues.push(...excluded.values());
  }else validationIssues.push(...observationGaps);
  applyBalancedScores(models,config.roles.map(r=>r.id),{qualityWeight:policy.modes.balanced.percentileWeights.quality,costWeight:policy.modes.balanced.percentileWeights.affordability});
  const mapped=models.filter(m=>m.aaModel&&m.generationEligibility?.eligible!==false),unique=(rows)=>new Set(rows.map(m=>m.aaModel.slug)).size;
  const scored=mapped.filter(m=>Object.values(m.roleScores).some(s=>s.status==='valid'));
  const roleCoverage=Object.fromEntries(config.roles.map(r=>{const complete=mapped.filter(m=>m.roleScores[r.id].status==='valid');return[r.id,{total:unique(mapped),present:unique(complete),offers:models.filter(m=>m.generationEligibility?.eligible!==false&&m.roleScores[r.id]?.status==='valid').length,observedIntelligence:unique(complete.filter(m=>finite(m.aaModel.intelligenceIndex))),estimatedOffers:models.filter(m=>m.generationEligibility?.eligible!==false&&m.approximation&&m.roleScores[r.id]?.status==='estimated').length}];}));
  const coverage=Object.fromEntries(Object.keys(config.benchmarks).filter(k=>!config.benchmarks[k].experimental).map(k=>[k,{total:unique(mapped),present:unique(mapped.filter(m=>finite(m.benchmarks[k]))),missing:[...new Set(mapped.filter(m=>!finite(m.benchmarks[k])).map(m=>m.aaModel.slug))]}]));
  for(const c of Object.values(coverage))c.ratio=c.total?c.present/c.total:0;
  const modelCoverage={policy:'all-eight-roles-v1',activeOffers:models.filter(m=>m.generationEligibility?.eligible!==false).length,completeOffers:models.filter(m=>m.modelEligibility?.eligible).length,observedCompleteOffers:models.filter(m=>m.modelEligibility?.eligible&&config.roles.every(r=>m.roleScores[r.id].status==='valid')).length,excludedOffers:models.filter(m=>m.generationEligibility?.eligible!==false&&m.modelEligibility?.eligible===false).length};
  return {...(securityReviewSources?{securityReviewSources}:{}),...(codeReviewSources?{codeReviewSources}:{}),...(kaggleSciCode?{kaggleSciCode}:{}),...(kaggleLcr?{kaggleLcr}:{}),...(routeCoverageVersion?{routeCoverageVersion,recipeReviews,...(routeCoverageVersion===2?{effortReferences}:{})}:{}),schemaVersion:7,methodologyVersion:10,date:generatedAt.slice(0,10),generatedAt,benchmarkGeneratedAt:generatedAt,benchmarkDate:generatedAt.slice(0,10),lineupInputsRefreshedAt:taskUsage&&Date.parse(taskUsage.capturedAt)>Date.parse(generatedAt)?taskUsage.capturedAt:generatedAt,validationStatus:validationIssues.length?'partial':'valid',validationIssues,observationGaps,modelCoverage,coveragePolicy:1,coverageScope:config.coverageScope,intelligenceEstimator:{enabled:false},generationPolicy,approximationPolicy:snapshotApproximationPolicy(config),costBasis:{id:frozenCosts?'frozen-comparison':suiteEvidence?taskBasis:taskUsage?'per-model-aa-tokens-v1':'normalized_reference_v1',...(taskUsage&&!frozenCosts?{capturedAt:taskUsage.capturedAt,economics,...suiteEvidence}:{})},benchmarks:config.benchmarks,roles:config.roles,models,roleCoverage,coverage,
    sources:{commandCodeMax:{rows:rawOfferCount,...(providerModels?{providerModels}:{}),url:'https://commandcode.ai/docs/plans/max'},artificialAnalysis:{parserVersion:5,intelligenceIndexVersion:indexVersion,url:'https://artificialanalysis.ai/'}},
    counts:{commandCodeRows:rawOfferCount,retainedRows:models.length,activeRows:models.filter(m=>m.generationEligibility?.eligible!==false).length,historicalRows:models.filter(m=>m.generationEligibility?.eligible===false).length,approximatedRows:models.filter(m=>m.approximation).length,approximationPortfolioCandidates:models.filter(m=>m.approximation?.intelligence.status==='estimated').length,mappedRows:mapped.length,mappedFamilies:unique(mapped),observedOnlyRows:scored.filter(m=>!m.approximation).length,hybridRows:models.filter(m=>m.aaModel&&m.approximation).length,scoredRows:scored.length,scoredFamilies:unique(scored),partialScoredRows:models.filter(m=>m.generationEligibility?.eligible!==false&&m.mapping.status==='partial_scored').length,partialRows:models.filter(m=>m.generationEligibility?.eligible!==false&&m.mapping.status!=='exact').length,sourceIncompleteRows:models.filter(m=>m.generationEligibility?.eligible!==false&&m.mapping.status==='source_incomplete').length,unmatchedRows:models.filter(m=>m.generationEligibility?.eligible!==false&&!m.aaModel).length,unscoredRows:models.filter(m=>m.generationEligibility?.eligible!==false&&!m.aaModel&&!m.approximation).length,unrankedRows:models.filter(m=>m.generationEligibility?.eligible!==false&&(m.modelEligibility?.eligible===false||!Object.values(m.roleScores).some(s=>Number.isFinite(s.rankingQuality)))).length},
    efficiencyCoverage:{total:unique(mapped),present:unique(mapped.filter(m=>m.taskEfficiency)),ratio:1},caiStarCoverage:{total:unique(mapped),present:0,observed:0,estimated:0,historicalCalibrated:0,ratio:0,required:false},caiEstimator:{enabled:false},benchmarkFallbacksApplied:models.flatMap(m=>['scicode','lcr'].filter(metric=>m.benchmarkProvenance[metric]?.implementation==='Kaggle Benchmarks').map(benchmark=>({model:m.name,benchmark,source:'Kaggle Benchmarks',effortBasis:m.benchmarkProvenance[benchmark].effortBasis})))};
}
export function validateRoleSnapshot(snapshot,config,{archived=false}={}){
  const reviewMetric=snapshot.roles?.find(r=>r.id==='security-reviewer')?.externalBenchmark;
  const codeReviewRole=snapshot.roles?.find(r=>r.id==='code-reviewer');
  if(archived&&codeReviewRole&&!codeReviewRole.externalBenchmark&&config.benchmarks.codeReview){
    config=structuredClone(config);
    delete config.benchmarks.codeReview;
    const crRole=config.roles.find(r=>r.id==='code-reviewer');
    delete crRole.externalBenchmark;
    crRole.weights=structuredClone(codeReviewRole.weights);
  }
  if(archived&&reviewMetric==='deepsecBenchAA'){
    config=structuredClone(config);
    delete config.benchmarks.securityReview;
    config.roles.find(r=>r.id==='security-reviewer').externalBenchmark='deepsecBenchAA';
  }
  if(archived&&reviewMetric==='cyberIndex')
    config=legacyCyberConfig(config);
  if(archived&&snapshot.benchmarks?.hleDiamond?.experimental===true){
    config=structuredClone(config);
    config.benchmarks.hleDiamond.experimental=true;
    for(const {weights} of config.roles)if(weights?.hleDiamond){
      weights.hle=weights.hleDiamond;
      delete weights.hleDiamond;
    }
  }
  // The initial Diamond policy kept the external role on the minimum.
  if(archived&&config.benchmarks.cyberIndex&&snapshot.approximationPolicy?.medianBenchmarks&&!snapshot.approximationPolicy.medianBenchmarks.includes('cyberIndex')){
    const prior=config.profileCompletion.medianBenchmarks.filter(key=>key!=='cyberIndex');
    config={...config,profileCompletion:{...config.profileCompletion,medianBenchmarks:prior}};
  }
  if(archived&&!snapshot.approximationPolicy?.medianBenchmarks){
    config={...config,profileCompletion:{...config.profileCompletion,medianBenchmarks:undefined,reportUncertainty:false}};
  }
  if(archived&&snapshot.approximationPolicy?.enabled&&!snapshot.approximationPolicy.roleRanking){
    config={...config,approximations:{...config.approximations,roleRanking:undefined,maxSeatsPerPortfolio:1}};
  }
  validateRoleConfig(config);
  if(snapshot.methodologyVersion!==10||snapshot.intelligenceEstimator?.enabled!==false||snapshot.caiEstimator?.enabled!==false)throw new Error('Invalid v10 estimator state');
  if(snapshot.coverageScope!==config.coverageScope)throw new Error('Invalid model coverage scope');
  if(config.benchmarks.deepsecBenchAA){
    const metric=config.roles.find(r=>r.id==='security-reviewer').externalBenchmark;
    if(metric!==reviewMetric||JSON.stringify(snapshot.benchmarks[metric])!==JSON.stringify(config.benchmarks[metric])||
       JSON.stringify(snapshot.benchmarks.deepsecBenchAA)!==JSON.stringify(config.benchmarks.deepsecBenchAA))
      throw Error('Invalid Security Reviewer metric');
    if(!snapshot.models.some(m=>m.generationEligibility?.eligible!==false&&finite(m.benchmarks.deepsecBenchAA)))
      throw Error('No active DeepsecBench-AA observations');
  }
  const review=config.benchmarks.securityReview?prepareReview(snapshot.securityReviewSources):null;
  const codeRev=config.benchmarks.codeReview?prepareCodeReview(snapshot.codeReviewSources):null;
  const expectedApproximationPolicy=snapshotApproximationPolicy(config);
  if(JSON.stringify(snapshot.approximationPolicy)!==JSON.stringify(expectedApproximationPolicy))throw new Error('Inconsistent approximation policy');
  const generationPolicy=archived&&snapshot.generationPolicy?.retainLatestCommercialLine===true
    ? {...config.generationPolicy,retainLatestCommercialLine:true}
    : config.generationPolicy;
  const windows=generationPolicy.enabled?generationWindows(snapshot.models,generationPolicy):null;
  const expected=snapshot.models.map(m=>{
    const copy=structuredClone(m);delete copy.approximation;
    copy.roleScores=copy.aaModel||Object.keys(copy.benchmarks).length?Object.fromEntries(config.roles.map(r=>[r.id,scoreRole(r,copy.benchmarks)])):{};
    return copy;
  });
  const referenceModels=completeProfiles(expected,config,snapshot.generatedAt,snapshot.routeCoverageVersion,snapshot.recipeReviews,snapshot.effortReferences,snapshot.sources.artificialAnalysis.intelligenceIndexVersion);
  applyRoleRanking(expected,config.approximations,config.roles,referenceModels,config.profileCompletion?.reportUncertainty===true);
  for(const [index,m]of snapshot.models.entries()){
    const projected=expected[index];
    if(snapshot.routeCoverageVersion===2){
      const target=maximumEffort(m.routeCapabilities);
      const providerId=snapshot.sources.commandCodeMax.providerModels?.[m.name];
      if(m.mapping.routeId&&(m.mapping.routeId!==m.routeCapabilities.id||m.mapping.routeId!==providerId))
        throw Error('Verified serving route mismatch: '+m.name);
      const proof=m.aaModel?.effortEvidence;
      if(proof){
        const verified=singleSettingEvidence(m.routeCapabilities,providerId,m.aaModel,snapshot.costBasis?.measurements?.[m.aaModel.slug]);
        if(!verified||JSON.stringify(verified)!==JSON.stringify(proof))throw Error('Invalid reasoning mode evidence: '+m.name);
      }
      if(m.targetReasoningEffort!==target||target&&m.aaModel&&(m.aaModel.effort??proof?.effort)!==target)throw Error('Maximum reasoning effort mismatch: '+m.name);
    }
    const external=new Set();
    if(review){
      const selected=review.select(m,snapshot.sources.commandCodeMax.providerModels?.[m.name]);
      if(selected?.score!==m.benchmarks.securityReview||
          JSON.stringify(selected?.record)!==JSON.stringify(m.benchmarkProvenance.securityReview))
        throw Error('Invalid security review measurement for '+m.name);
      if(selected)external.add('securityReview');
      if(m.aaModel&&selected?.record.source==='aa'&&selected.record.rawValue!==m.benchmarkProvenance.deepsecBenchAA?.rawValue)
        throw Error('Inconsistent AA and review evidence for '+m.name);
    }
    if(codeRev){
      const selected=codeRev.select(m);
      if(selected?.score!==m.benchmarks.codeReview||
          JSON.stringify(selected?.record)!==JSON.stringify(m.benchmarkProvenance.codeReview))
        throw Error('Invalid code review measurement for '+m.name);
      if(selected)external.add('codeReview');
    }
    for(const [key,board,select,label] of [['scicode',snapshot.kaggleSciCode,selectKaggleSciCode,'SciCode'],['lcr',snapshot.kaggleLcr,selectKaggleLcr,'AA-LCR']]){
      const source=m.benchmarkProvenance[key];
      const candidate=select(m,board,snapshot.sources.commandCodeMax.providerModels?.[m.name]);
      if(source?.implementation==='Kaggle Benchmarks'){
        external.add(key);
        const {primaryObservation,...record}=source;
        if(!candidate||JSON.stringify(candidate)!==JSON.stringify(record)||normalizeObservation(record.rawValue,config.benchmarks[key])!==m.benchmarks[key])throw Error('Incorrect Kaggle '+label+' evidence for '+m.name);
        if(m.aaModel ? !(primaryObservation?.implementation===config.benchmarks[key].implementation&&primaryObservation.status==='unavailable'&&
            primaryObservation.rawValue===null&&primaryObservation.measurementKind==='unavailable'&&primaryObservation.modelUuid===m.aaModel.id&&
            primaryObservation.effort===m.aaModel.effort) : primaryObservation!==null)throw Error('Invalid primary '+label+' evidence for '+m.name);
      }else if(candidate&&!finite(m.benchmarks[key]))throw Error('Missing selected Kaggle '+label+' for '+m.name);
    }
    if(snapshot.routeCoverageVersion===2){
      if(m.aaModel&&Object.entries(m.benchmarkProvenance).some(([key,p])=>key!=='intelligenceIndex'&&!external.has(key)&&p.effort!==m.aaModel.effort))throw Error('Mixed benchmark reasoning efforts: '+m.name);
    }
    if(snapshot.routeCoverageVersion&&m.aaModel&&m.routeCapabilities.efforts.length&&m.aaModel.effort&&!m.routeCapabilities.efforts.includes(m.aaModel.effort))throw Error('Unsupported observed effort: '+m.name);

    if(windows&&JSON.stringify(m.generationEligibility)!==JSON.stringify(generationEligibility(m,windows,generationPolicy)))throw new Error('Invalid catalog generation eligibility');
    if(JSON.stringify(m.approximation)!==JSON.stringify(projected.approximation))throw new Error('Invalid approximation identity or policy');
    if(JSON.stringify(m.modelEligibility)!==JSON.stringify(projected.modelEligibility))throw new Error('Invalid complete-model eligibility');
    if(!m.aaModel){
      if([...Object.keys(m.benchmarks),...Object.keys(m.benchmarkProvenance)].some(key=>!external.has(key)))throw new Error('Invalid approximation observations');
      if(m.approximation&&m.mapping.slug)throw new Error('Invalid approximation identity');
    }else{
      if(m.mapping.slug!==m.aaModel.slug||m.mapping.verifiedModelUuid&&m.mapping.verifiedModelUuid!==m.aaModel.id)throw new Error('Snapshot identity mismatch');
      if(m.aaModel.estimated||finite(m.aaModel.intelligenceIndex)&&(!compatibleIndexFamily(m.aaModel.intelligenceIndexVersion)||m.aaModel.intelligenceIndexVersion!==snapshot.sources.artificialAnalysis.intelligenceIndexVersion))throw new Error('Mixed Intelligence versions');
      if(snapshot.sources.artificialAnalysis.parserVersion>=4&&finite(m.aaModel.intelligenceIndex)){
        const p=m.benchmarkProvenance.intelligenceIndex;
        if(p?.status!=='observed'||!['explicit-source-observed-flag','versioned-source-complete-suite'].includes(p.evidence)||p.metricVersion!==m.aaModel.intelligenceIndexVersion||p.modelUuid!==m.aaModel.id||p.sourceEstimatedFlag===true||intelligenceEvidence(p.sourceObservation??{})!==p.evidence||p.sourceObservation.intelligenceIndex!==m.aaModel.intelligenceIndex||p.sourceObservation.intelligenceIndexVersion!==p.metricVersion)throw new Error('Missing Intelligence evidence contract');
      }
      for(const [key,value]of Object.entries(m.benchmarks)){
        if(external.has(key))continue;
        const p=m.benchmarkProvenance[key],spec=config.benchmarks[key];
        if(!spec||p?.measurementKind!=='observed'||p.metricVersion!==spec.version||!p.sourceUrl||p.modelUuid!==m.aaModel.id)throw new Error(`Missing versioned provenance ${m.name}/${key}`);
        if(key==='deepsecBenchAA'&&(p.sourceUrl!==deepsecUrl||p.sourceField!==key||p.implementation!==spec.implementation||
          p.effort!==m.aaModel.effort||!Number.isFinite(Date.parse(p.capturedAt))))throw Error('Invalid DeepsecBench-AA evidence');
        if(normalizeObservation(p.rawValue,spec)!==value)throw new Error('Incorrect normalization');
      }
    }
    if(m.aaModel||m.approximation){
      if(snapshot.costBasis?.id===taskBasis||(archived&&snapshot.costBasis?.id===legacyTaskBasis))validateBenchmarkTaskCost(m,snapshot.costBasis);
      if(snapshot.costBasis?.id==='per-model-aa-tokens-v1'){
        const t=m.taskEfficiency,e=t?.tokenEvidence,profile=t?.costTokenProfile;
        if(!e||e.capturedAt!==snapshot.costBasis.capturedAt||!Array.isArray(e.estimatedBuckets)||!Array.isArray(e.references))throw Error('Missing token provenance for '+m.name);
        const missing=taskBuckets.filter(k=>!Number.isFinite(e.exact?.tokens[k]));
        if(JSON.stringify(missing)!==JSON.stringify(e.estimatedBuckets)||missing.length&&!e.references.length||e.exact&&e.exact.modelUuid!==m.aaModel?.id)throw Error('Invalid token provenance for '+m.name);
        if(t.costBasis!==(missing.length?'estimated_model_task_tokens':'observed_model_task_tokens')||JSON.stringify(t.observedTaskTokenProfile)!==JSON.stringify(e.exact?.tokens??null)||taskBuckets.some(k=>!missing.includes(k)&&profile[k]!==e.exact.tokens[k]))throw Error('Invalid measured task quantities for '+m.name);
        const gross=repriceTask(profile,m);
        if(t.commandCodeCostPerTaskUsd!==gross||t.planAdjustedCostPerTaskUsd!==round(planAdjustedTaskCost(gross,m,snapshot.costBasis.economics)))throw Error('Incorrect task cost for '+m.name);
      }
      if(!finite(m.taskEfficiency?.planAdjustedCostPerTaskUsd)||m.taskEfficiency.planAdjustedCostPerTaskUsd<0||!finite(m.taskEfficiency?.commandCodeCostPerTaskUsd)||m.taskEfficiency.commandCodeCostPerTaskUsd<0)throw new Error(`Invalid cost for ${m.name}`);
    }
    if(Object.keys(m.roleScores).length!==Object.keys(projected.roleScores).length)throw new Error('Invalid approximation role scope');
    for(const [role,wanted]of Object.entries(projected.roleScores)){
      const actual=m.roleScores[role];
      if(!actual||actual.status!==wanted.status||actual.rankingBasis!==wanted.rankingBasis||JSON.stringify(actual.uncertainty)!==JSON.stringify(wanted.uncertainty)||JSON.stringify(actual.inputs)!==JSON.stringify(wanted.inputs)||actual.completeness!==wanted.completeness||actual.measurementKind!==wanted.measurementKind||actual.coverageWeight!==wanted.coverageWeight||JSON.stringify(actual.missingComponents)!==JSON.stringify(wanted.missingComponents)||actual.score!==wanted.score||actual.rankingQuality!==wanted.rankingQuality||JSON.stringify(actual.scoreRange)!==JSON.stringify(wanted.scoreRange)||JSON.stringify(actual.provenance)!==JSON.stringify(wanted.provenance)||JSON.stringify(actual.observedRole)!==JSON.stringify(wanted.observedRole))throw new Error(`Incorrect role score or approximation ${m.name}/${role}`);
      if(actual.status!=='valid'&&actual.status!=='estimated'&&(actual.rankingValue!=null||actual.balancedQualityPercentile!=null))throw new Error('Partial role entered percentile ranking');
    }
  }
  return true;
}
