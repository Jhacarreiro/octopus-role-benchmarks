import {declaredSuite} from './aa-index.mjs';
import {inferModelFamily} from './model-family.mjs';
import {repriceTask,taskBuckets} from './model-task-cost.mjs';
import {planAdjustedTaskCost} from './plan-economics.mjs';

export const taskBasis='per-benchmark-role-aa-tokens-v3';
export const legacyTaskBasis='per-benchmark-aa-tokens-v2';
export const taskSuite=[
  ['briefcase','aa-briefcase',91,15],['automationBench','automationbench-aa',657,5],['gdpPdf','gdp-pdf',100,5],
  ['frontierCode20','frontiercode-2-0',132,15],['terminalBench41','terminalbench-4-1',66,10],
  ['terminalBenchScience','terminal-bench-science',70,15],['critptAgenticHard','critpt-v2-hard',40,10],
  ['omniscience','omniscience',3000,15],['hleDiamond','hle-diamond',1000,10]
].map(([key,slug,tasks,percent])=>({key,slug,tasks,percent}));

export const roleCostProfiles={
  coding:{
    label:'Coding & Review',
    roles:['implementer','implementer-heavy','code-reviewer','security-reviewer'],
    weights:{frontierCode20:60,terminalBench41:40}
  },
  research:{
    label:'Research & Planning',
    roles:['architect','strategist','researcher'],
    weights:{briefcase:50,critptAgenticHard:20,automationBench:15,gdpPdf:15}
  },
  synthesis:{
    label:'Synthesis',
    roles:['synthesizer'],
    weights:{gdpPdf:50,omniscience:30,hleDiamond:20}
  }
};

export const roleCostProfileByRole=Object.fromEntries(
  Object.entries(roleCostProfiles).flatMap(([id,p])=>p.roles.map(r=>[r,id]))
);

const totalRoles=Object.keys(roleCostProfileByRole).length;
const profileList=Object.values(roleCostProfiles);
export const operationalSuite=taskSuite
  .filter(t=>t.key!=='terminalBenchScience')
  .map(t=>{
    const percent=profileList.reduce((sum,p)=>sum+(p.weights[t.key]??0)*p.roles.length/totalRoles,0);
    return {key:t.key,slug:t.slug,tasks:t.tasks,percent};
  });

export function rolePlanAdjustedCost(model,role){
  const id=role?roleCostProfileByRole[role]:null;
  const v=id?model?.taskEfficiency?.byProfile?.[id]?.planAdjustedCostPerTaskUsd:null;
  return Number.isFinite(v)?v:model?.taskEfficiency?.planAdjustedCostPerTaskUsd;
}

export function roleCommandCodeCost(model,role){
  const id=role?roleCostProfileByRole[role]:null;
  const v=id?model?.taskEfficiency?.byProfile?.[id]?.commandCodeCostPerTaskUsd:null;
  return Number.isFinite(v)?v:model?.taskEfficiency?.commandCodeCostPerTaskUsd;
}

const adjacentEdition={'qwen3-8-max-0803':'qwen3-8-max','ling-3-1-flash-1001':'ling-3-1-flash'};
const order=['off','minimal','low','medium','high','xhigh','max'];
const round=n=>Math.round((n+Number.EPSILON)*1e6)/1e6;
const quantity=n=>Number.isFinite(n)&&n>=0;
const close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
const zeros=()=>Object.fromEntries(taskBuckets.map(k=>[k,0]));

export function taskQuantities(row,key){
  const b=row.counts[key],q={};
  if(!b)return q;
  if(quantity(b.answer)&&quantity(b.reasoning))q.output=b.answer+b.reasoning;
  if(b.inputSplit)return {...q,...b.inputSplit};
  if(!Object.hasOwn(b,'cacheableInput'))return q;
  if(b.cacheableInput===null){
    if(quantity(b.input))q.nonCacheInput=b.input;
    q.cacheRead=q.cacheWrite=0;
  }else if(quantity(b.cacheableInput)){
    q.nonCacheInput=0;
    if(b.cacheableInput===0||quantity(row.cacheHitRate)&&row.cacheHitRate<=1){
      q.cacheRead=b.cacheableInput===0?0:b.cacheableInput*row.cacheHitRate;
      if(quantity(b.input)&&b.input>=q.cacheRead)q.cacheWrite=b.input-q.cacheRead;
    }
  }
  return q;
}

function median(values){
  const sorted=values.toSorted((a,b)=>a-b),mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}

function verifyChart(usage,observations){
  if(!Array.isArray(usage.rows)||!usage.rows.length)throw Error('Missing AA task chart measurements');
  const required=taskSuite.map(t=>t.slug).sort().join();
  const byId=new Map(usage.rows.map(r=>[r.id,r]));
  if(byId.size!==usage.rows.length||new Set(usage.rows.map(r=>r.slug)).size!==byId.size)throw Error('Duplicate AA task chart identity');
  let controls=0;
  for(const s of observations.values()){
    const r=byId.get(s.id);
    if(s.intelligenceIndexDescription&&declaredSuite(s.intelligenceIndexDescription,s.intelligenceIndexVersion)?.map(x=>x[0]).sort().join()!==required)throw Error('AA task cost suite changed: '+s.intelligenceIndexDescription);
    const expected=s.taskTelemetry?.tokens?.output;
    if(!quantity(expected)||expected===0)continue;
    if(!r||r.slug!==s.slug)throw Error('AA task chart missing measured identity: '+s.slug);
    let output=0;
    for(const t of taskSuite){
      const tokens=taskQuantities(r,t.key).output;
      if(!quantity(tokens))throw Error('AA task chart missing measured output: '+s.slug+'/'+t.slug);
      output+=tokens*t.percent/100/t.tasks;
    }
    if(!close(output,expected))throw Error('AA task chart weights disagree with published output: '+s.slug);
    controls++;
  }
  if(!controls)throw Error('No independent AA task output control');
  return controls;
}

function effortDistance(row,route){
  const target=route.targetReasoningEffort;
  if(row.effort===target)return 0;
  if(row.effort==null)return 10;
  return (route.routeCapabilities.efforts.includes(row.effort)?0:20)+Math.abs(order.indexOf(row.effort)-order.indexOf(target));
}

function matchesSetting(model,row){
  const target=model.targetReasoningEffort??null;
  if(target===null)return row.id===model.aaModel?.id;
  return row.effort===target||(row.effort===null&&row.id===model.aaModel?.id&&
    model.aaModel?.effortEvidence?.effort===target);
}

function comparisonGroups(model,rows,bySlug,policy){
  const link=model.aaModel??model.effortReference;
  const linked=link&&bySlug.get(link.slug);
  if(link&&linked&&link.id!==linked.id)throw Error('AA task chart identity mismatch: '+link.slug);
  const target=model.targetReasoningEffort??null,mode=model.routeCapabilities.reasoning;
  const family=m=>inferModelFamily(m,policy).family;
  const peers=rows.filter(r=>r.reasoning===mode&&Object.keys(r.counts).length);
  const sorted=peers.toSorted((a,b)=>effortDistance(a,model)-effortDistance(b,model)||a.slug.localeCompare(b.slug));
  const release=link?.release;
  const siblings=sorted.filter(r=>release&&r.release===release);
  const exact=linked?.reasoning===mode&&model.aaModel&&matchesSetting(model,linked)?linked:
    target!==null?siblings.find(r=>r.effort===target):null;
  if(target!==null&&siblings.filter(r=>r.effort===target).length>1)throw Error('Ambiguous task effort: '+model.name);
  const groups=[];
  function add(kind,rows){if(rows.length)groups.push({kind,rows});}
  if(exact)add('observed',[exact]);
  if(linked?.reasoning===mode&&linked!==exact)add('same-release-reference',[linked]);
  for(const r of siblings)if(r!==exact&&r!==linked)add('same-release-reference',[r]);
  const edition=bySlug.get(adjacentEdition[link?.slug]);
  if(edition?.reasoning===mode)add('adjacent-edition',[edition]);
  const anchors=(model.approximation?.anchors??[]).map(s=>bySlug.get(s)).filter(r=>r?.reasoning===mode);
  const analogy=model.approximation?.kind;
  const anchorKind=analogy==='serving-variant'?'documented-base':'documented-analogue';
  if(!model.aaModel)add(anchorKind,anchors);
  const ownFamily=family(model);
  add('model-family',sorted.filter(r=>family(r)===ownFamily));
  if(model.aaModel)add(anchorKind,anchors);
  if(!model.aaModel&&anchors.length){
    const families=new Set(anchors.map(family));
    add('analogue-family',sorted.filter(r=>families.has(family(r))));
  }
  add('same-reasoning-cohort',sorted.filter(r=>operationalSuite.every(t=>r.counts[t.key])));
  add('same-reasoning-cohort',sorted);
  return {groups,linked,exact};
}

function resolveTest(groups,test,register){
  const tokens={},parts=[];
  for(const bucket of taskBuckets){
    for(const group of groups){
      const byRelease=new Map();
      for(const row of group.rows){
        const value=row.quantities[test.key][bucket],id=row.release??row.slug;
        if(quantity(value)&&!byRelease.has(id))byRelease.set(id,{row,value});
      }
      if(!byRelease.size)continue;
      const donors=[...byRelease.values()];
      const slugs=donors.map(d=>d.row.slug);
      tokens[bucket]=median(donors.map(d=>d.value));
      let part=parts.find(p=>p.kind===group.kind&&p.slugs.join()===slugs.join());
      if(!part){part={kind:group.kind,slugs,buckets:[]};parts.push(part);}
      part.buckets.push(bucket);
      for(const donor of donors)register(donor.row);
      break;
    }
    if(!quantity(tokens[bucket]))throw Error('No same-mode measurement for '+test.slug+'/'+bucket);
  }
  return {tokens,parts};
}

function computeSuiteTokens(suite,tests,exact,model,economics){
  const weight=zeros(),observedSubtotal=zeros(),profile=zeros();
  for(const t of suite){
    const test=tests[t.key];
    for(const p of test.parts){
      for(const k of p.buckets){
        const n=test.tokens[k]*t.percent/100/t.tasks;
        profile[k]+=n;
        if(p.kind==='observed'){weight[k]+=t.percent;observedSubtotal[k]+=n;}
      }
    }
  }
  for(const k of taskBuckets)weight[k]=round(weight[k]);
  const missing=taskBuckets.filter(k=>weight[k]<100-1e-9);
  const observed=exact?Object.fromEntries(taskBuckets.map(k=>[k,weight[k]>=100-1e-9?profile[k]:null])):null;
  const gross=repriceTask(profile,model);
  return {
    profile,weight,observedSubtotal,missing,observed,gross,
    adjusted:round(planAdjustedTaskCost(gross,model,economics)),
    costBasis:missing.length?'estimated_model_task_tokens':'observed_model_task_tokens'
  };
}

const operationalByKey=new Map(operationalSuite.map(t=>[t.key,t]));

export function applyBenchmarkTaskCosts(models,sources,usage,policy,economics){
  const controls=verifyChart(usage,sources);
  const rows=usage.rows.map(row=>({...row,quantities:Object.fromEntries(operationalSuite.map(t=>[t.key,taskQuantities(row,t.key)]))}));
  const bySlug=new Map(rows.map(r=>[r.slug,r])),measurements=new Map();
  function register(row){
    if(!measurements.has(row.slug)){
      const {quantities,...raw}=row;
      measurements.set(row.slug,raw);
    }
  }
  for(const m of models.filter(m=>m.aaModel||m.approximation)){
    const {groups,linked,exact}=comparisonGroups(m,rows,bySlug,policy);
    if(linked)register(linked);
    const tests={},references=new Set();
    for(const t of operationalSuite){
      const test=resolveTest(groups,t,register);
      tests[t.key]=test;
      for(const p of test.parts)if(p.kind!=='observed')for(const s of p.slugs)references.add(s);
    }
    const avg=computeSuiteTokens(operationalSuite,tests,exact,m,economics);
    const byProfile=Object.fromEntries(Object.entries(roleCostProfiles).map(([id,spec])=>{
      const profileSuite=Object.entries(spec.weights).map(([key,percent])=>({...operationalByKey.get(key),percent}));
      const res=computeSuiteTokens(profileSuite,tests,exact,m,economics);
      return [id,{
        commandCodeCostPerTaskUsd:res.gross,
        planAdjustedCostPerTaskUsd:res.adjusted,
        costBasis:res.costBasis,
        costTokenProfile:res.profile,
        observedTaskTokenProfile:res.observed,
        estimatedBuckets:res.missing,
        observedPercent:res.weight,
        observedSubtotal:res.observedSubtotal
      }];
    }));
    const ref=r=>({slug:r.slug,modelUuid:r.id,effort:r.effort,reasoning:r.reasoning,sourceUrl:'https://artificialanalysis.ai/models/'+r.slug});
    const exactTests=Object.values(tests).filter(t=>t.parts.every(p=>p.kind==='observed')).length;
    m.taskEfficiency={
      commandCodeCostPerTaskUsd:avg.gross,
      planAdjustedCostPerTaskUsd:avg.adjusted,
      costBasis:avg.costBasis,
      costTokenProfile:avg.profile,
      observedTaskTokenProfile:avg.observed,
      byProfile,
      tokenEvidence:{
        capturedAt:usage.capturedAt,
        basis:avg.missing.length?'per-benchmark-reference':'exact-model-effort',
        estimatedBuckets:avg.missing,
        requestedEffort:m.targetReasoningEffort,
        requestedReasoning:m.routeCapabilities.reasoning,
        linked:linked?ref(linked):null,
        exact:exact?{...ref(exact),tokens:avg.observed}:null,
        exactTests,
        observedPercent:avg.weight,
        observedSubtotal:avg.observedSubtotal,
        tests,
        references:[...references].sort().map(slug=>ref(bySlug.get(slug)))
      }
    };
  }
  return {
    suite:operationalSuite,
    controlSuite:taskSuite,
    roleProfiles:roleCostProfiles,
    roleProfileByRole:roleCostProfileByRole,
    controls,
    evaluationUrls:usage.evaluationUrls,
    sourceUrl:usage.sourceUrl,
    methodologyUrl:'https://artificialanalysis.ai/methodology/intelligence-benchmarking',
    measurements:Object.fromEntries([...measurements.entries()].sort(([a],[b])=>a.localeCompare(b)))
  };
}

export function validateBenchmarkTaskCost(model,basis){
  const t=model.taskEfficiency,e=t?.tokenEvidence;
  const fail=()=>{throw Error('Invalid benchmark task cost evidence: '+model.name);};
  const isV3=basis.id==null||basis.id===taskBasis;
  const isV2=basis.id===legacyTaskBasis;
  if(!isV3&&!isV2)fail();
  const activeSuite=isV3?operationalSuite:taskSuite;
  if(!e||!basis.controls||!Array.isArray(e.references)||
    e.references.some(ref=>{const r=basis.measurements[ref.slug];return !r||r.id!==ref.modelUuid||r.reasoning!==ref.reasoning||r.effort!==ref.effort;})||
    e.capturedAt!==basis.capturedAt||e.requestedReasoning!==model.routeCapabilities.reasoning||e.requestedEffort!==model.targetReasoningEffort||
    JSON.stringify(basis.suite)!==JSON.stringify(activeSuite)||Object.keys(e.tests??{}).length!==activeSuite.length)fail();
  if(isV3){
    if(JSON.stringify(basis.controlSuite)!==JSON.stringify(taskSuite)||
      JSON.stringify(basis.roleProfiles)!==JSON.stringify(roleCostProfiles)||
      JSON.stringify(basis.roleProfileByRole)!==JSON.stringify(roleCostProfileByRole))fail();
  }
  const refs=new Set();
  let exactTests=0;
  for(const test of activeSuite){
    const entry=e.tests[test.key],seen=new Set();
    if(!entry?.parts.length)fail();
    if(entry.parts.every(p=>p.kind==='observed'))exactTests++;
    for(const p of entry.parts){
      if(!['observed','same-release-reference','adjacent-edition','documented-base','documented-analogue','model-family','analogue-family','same-reasoning-cohort'].includes(p.kind)||!p.slugs.length||new Set(p.slugs).size!==p.slugs.length)fail();
      const donors=p.slugs.map(s=>basis.measurements[s]);
      if(donors.some(r=>!r||r.reasoning!==e.requestedReasoning))fail();
      if(p.kind==='observed'){
        const r=donors[0],release=model.aaModel?.release??model.effortReference?.release;
        if(donors.length!==1||r.id!==e.exact?.modelUuid||r.release!==release||!matchesSetting(model,r))fail();
      }else for(const s of p.slugs)refs.add(s);
      for(const k of p.buckets){
        if(seen.has(k)||!taskBuckets.includes(k))fail();
        seen.add(k);
        const values=donors.map(r=>taskQuantities(r,test.key)[k]);
        if(values.some(v=>!quantity(v))||entry.tokens[k]!==median(values))fail();
      }
    }
    if(seen.size!==taskBuckets.length)fail();
  }
  function checkSuiteResult(suite,actual){
    const profile=zeros(),weight=zeros(),observed=zeros();
    for(const test of suite){
      const entry=e.tests[test.key];
      for(const p of entry.parts){
        for(const k of p.buckets){
          const value=entry.tokens[k]*test.percent/100/test.tasks;
          profile[k]+=value;
          if(p.kind==='observed'){weight[k]+=test.percent;observed[k]+=value;}
        }
      }
    }
    for(const k of taskBuckets)weight[k]=round(weight[k]);
    const missing=taskBuckets.filter(k=>weight[k]<100-1e-9);
    if(JSON.stringify(missing)!==JSON.stringify(actual.estimatedBuckets)||
      taskBuckets.some(k=>!close(profile[k],actual.costTokenProfile[k])||Math.abs(weight[k]-actual.observedPercent[k])>1e-6||!close(observed[k],actual.observedSubtotal[k])||
        (actual.observedTaskTokenProfile?.[k]??null)!==(weight[k]>=100-1e-9?profile[k]:null))||
      actual.costBasis!==(missing.length?'estimated_model_task_tokens':'observed_model_task_tokens')||
      repriceTask(profile,model)!==actual.commandCodeCostPerTaskUsd||
      round(planAdjustedTaskCost(actual.commandCodeCostPerTaskUsd,model,basis.economics))!==actual.planAdjustedCostPerTaskUsd)fail();
  }
  if(exactTests!==e.exactTests||JSON.stringify([...refs].sort())!==JSON.stringify(e.references.map(r=>r.slug)))fail();
  checkSuiteResult(activeSuite,{
    estimatedBuckets:e.estimatedBuckets,
    costTokenProfile:t.costTokenProfile,
    observedPercent:e.observedPercent,
    observedSubtotal:e.observedSubtotal,
    observedTaskTokenProfile:t.observedTaskTokenProfile,
    costBasis:t.costBasis,
    commandCodeCostPerTaskUsd:t.commandCodeCostPerTaskUsd,
    planAdjustedCostPerTaskUsd:t.planAdjustedCostPerTaskUsd
  });
  if(isV3){
    if(!t.byProfile||Object.keys(t.byProfile).length!==Object.keys(roleCostProfiles).length)fail();
    for(const [id,spec] of Object.entries(roleCostProfiles)){
      if(!t.byProfile[id])fail();
      const profileSuite=Object.entries(spec.weights).map(([key,percent])=>({...operationalByKey.get(key),percent}));
      checkSuiteResult(profileSuite,t.byProfile[id]);
    }
  }
}
