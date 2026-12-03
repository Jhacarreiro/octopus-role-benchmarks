import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const current=JSON.parse(fs.readFileSync(path.join(root,'data/latest.json'),'utf8'));
if(!process.argv.includes('--snapshot')&&current.methodologyVersion>=10){
  const {validateRoleSnapshot}=await import('./lib/role-scoring.mjs');
  const config=JSON.parse(fs.readFileSync(path.join(root,'config/roles-v10.json'),'utf8'));
  validateRoleSnapshot(current,config);
  const mirror=fs.readFileSync(path.join(root,'site/data/latest.json'),'utf8');
  if(mirror!==fs.readFileSync(path.join(root,'data/latest.json'),'utf8'))throw new Error('Published snapshot mirrors differ');
  const lineups=JSON.parse(fs.readFileSync(path.join(root,'site/data/lineups.json'),'utf8'));
  if(lineups.methodologyVersion!==10||lineups.snapshotGeneratedAt!==current.generatedAt)throw new Error('Published portfolio generation mismatch');
  console.log(`ok: active v10; ${current.counts.scoredFamilies} measured identities; ${current.counts.approximatedRows} analogies; statistical estimators disabled`);
  process.exit(0);
}
const inputIndex=process.argv.indexOf('--snapshot');
if(inputIndex>=0){
  const snapshot=JSON.parse(fs.readFileSync(process.argv[inputIndex+1],'utf8'));
  const config=JSON.parse(fs.readFileSync(path.join(root,'config/roles-v10.json'),'utf8'));
  const {validateRoleSnapshot}=await import('./lib/role-scoring.mjs');
  validateRoleSnapshot(snapshot,config,{archived:true});
  console.log(`ok: v10 role completeness/provenance validated; statistical estimators disabled; ${snapshot.counts.scoredFamilies} measured identities; ${snapshot.counts.approximatedRows??0} approximated offers`);
  process.exit(0);
}
const roles=JSON.parse(fs.readFileSync(path.join(root,'config','roles.json'),'utf8'));
if(roles.schemaVersion<6) throw new Error('Expected methodology schema >=6');
if(roles.coveragePolicy!==1) throw new Error('coveragePolicy must remain 1.0');
if(roles.costBasis?.default!=='normalizedTask') throw new Error('Primary cost basis must be normalizedTask');
const ref=roles.costBasis?.normalizedTask?.referenceTokenProfile;
if(!ref||['nonCacheInput','cacheRead','cacheWrite','output'].some(k=>!Number.isFinite(ref[k]))) throw new Error('Normalized reference token profile missing');
if(Math.abs((roles.ranking?.codingAgentWeight??0)-1/3)>1e-12) throw new Error('Coding Agent weight must remain 1/3');
if(!Array.isArray(roles.roles)||roles.roles.length!==8) throw new Error('Expected 8 canonical Octopus roles');
for(const role of roles.roles){
  if(role.externalBenchmark){
    if(role.weights) throw new Error(`External benchmark role ${role.id} must not define weights`);
    if(!roles.benchmarks[role.externalBenchmark]?.external) throw new Error(`Unknown external benchmark ${role.externalBenchmark} in ${role.id}`);
  }else{
    const sum=Object.values(role.weights||{}).reduce((a,b)=>a+b,0);
    if(Math.abs(sum-1)>1e-9) throw new Error(`Weights for ${role.id} sum to ${sum}`);
    for(const key of Object.keys(role.weights||{})) if(!roles.benchmarks[key]) throw new Error(`Unknown benchmark ${key} in ${role.id}`);
  }
}
const latest=JSON.parse(fs.readFileSync(path.join(root,'data','latest.json'),'utf8'));
if(latest.schemaVersion<6) throw new Error('Expected snapshot schema >=6');
for(const [key,c] of Object.entries(latest.coverage||{})){
  if(c.ratio===1&&c.present===c.total) continue;
  for(const slug of c.missing||[]){
    const model=(latest.models||[]).find(m=>m.aaModel?.slug===slug);
    if(model?.mapping?.status!=='partial_scored') throw new Error(`Unapproved coverage gap for ${key}/${slug}`);
    if(model?.benchmarkProvenance?.[key]?.status!=='unavailable') throw new Error(`Coverage gap lacks unavailable provenance for ${key}/${slug}`);
  }
}
for(const c of [latest.efficiencyCoverage,latest.caiStarCoverage]) if(!c||c.ratio!==1||c.present!==c.total) throw new Error('Task-cost and CAI* coverage must both be 100%');
for(const m of latest.models||[]){
  if(m.mapping?.status==='unscored'&&Object.keys(m.roleScores||{}).length) throw new Error(`Unscored model has role score: ${m.name}`);
  if(m.mapping?.status==='source_incomplete'){
    if(Object.keys(m.roleScores||{}).length) throw new Error(`Source-incomplete model has role score: ${m.name}`);
    if(m.caiStar?.value!=null) throw new Error(`Source-incomplete model has CAI*: ${m.name}`);
    continue;
  }
  if(!m.aaModel) continue;
  if(m.taskEfficiency?.commandCodeCostPerTaskUsd==null) throw new Error(`Scored model lacks CC task cost: ${m.name}`);
  if(m.mapping?.status==='partial_scored'){
    for(const key of m.mapping.missingBenchmarks||[]){
      if(m.benchmarkProvenance?.[key]?.status!=='unavailable') throw new Error(`Partial-scored model lacks provenance: ${m.name}/${key}`);
    }
  }else if(m.caiStar?.value==null) throw new Error(`Scored model lacks CAI*: ${m.name}`);
  if(m.aaModel?.intelligenceIndex==null) throw new Error(`Scored model lacks AA Intelligence Index: ${m.name}`);
  if(!["standard","premium","free"].includes(m.billingCategory)) throw new Error("Scored model lacks valid CommandCode billing category: "+m.name);
  if(!Number.isFinite(m.max10MonthlyUsageLimitUsd)||!Number.isFinite(m.max20MonthlyUsageLimitUsd)) throw new Error("Scored model lacks CommandCode Max allowances: "+m.name);
  if(!Number.isFinite(m.taskEfficiency?.planAdjustedCostPerTaskUsd)||m.taskEfficiency.planAdjustedCostPerTaskUsd<0) throw new Error("Scored model lacks plan-adjusted task cost: "+m.name);
  for(const role of latest.roles){
    const r=m.roleScores?.[role.id];
    if(!r){
      if(role.externalBenchmark) continue;
      throw new Error(`Missing role score: ${m.name}/${role.id}`);
    }
    const cost=m.taskEfficiency?.commandCodeCostPerTaskUsd;
    if(r.rankingValue==null&&cost!==0) throw new Error(`Missing ranking value: ${m.name}/${role.id}`);
    if(role.codingAdjusted&&r.rankingQuality==null) throw new Error(`Missing coding-adjusted quality: ${m.name}/${role.id}`);
  }
}
const v=JSON.parse(fs.readFileSync(path.join(root,'data','cai-validation.json'),'utf8'));
if(v.vendorHoldout.ensemble.mae>v.guardrails.ensembleMaeMax) throw new Error('CAI validation MAE guardrail failed');
if(v.vendorHoldout.ensemble.spearman<v.guardrails.ensembleSpearmanMin) throw new Error('CAI validation Spearman guardrail failed');
for(const [role,m] of Object.entries(v.finalRanking)){
  if(m.spearman<v.guardrails.finalRankingSpearmanMin) throw new Error(`${role} final ranking Spearman guardrail failed`);
  if(m.top5Hit<v.guardrails.finalRankingTop5HitMin) throw new Error(`${role} final ranking top5 guardrail failed`);
}
console.log(`ok: ${roles.roles.length} roles; mapped rows scoreable=${latest.counts?.scoredRows??0}; partial-scored=${latest.counts?.partialScoredRows??0}; source-incomplete=${latest.counts?.sourceIncompleteFamilies??0}; declared coverage gaps validated; reverse-validation guardrails pass`);
