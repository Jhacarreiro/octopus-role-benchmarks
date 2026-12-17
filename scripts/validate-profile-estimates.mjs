// The AA directory supplies held-out targets only. Production peers stay fixed.
import fs from 'node:fs';
import {prepareReview,reviewPercentile} from './lib/security-review.mjs';
import {normalizeObservation} from './lib/role-scoring.mjs';

const data=JSON.parse(fs.readFileSync(process.argv[2]??'data/latest.json'));
const external=data.roles.find(r=>r.id==='security-reviewer').externalBenchmark;
const review=data.securityReviewSources?prepareReview(data.securityReviewSources):null;
const sources={
  briefcase:'aa-briefcase',gdpPdfAllPass:'gdp-pdf',lcr:'artificial-analysis-long-context-reasoning',
  hleDiamond:'hle-diamond',automationBenchPartialScore:'automationbench-aa',
  omniscience:'omniscience',terminalBench40:'terminalbench-4-0',terminalBench41:'terminalbench-4-1',scicode:'scicode',
  cyberIndex:'artificial-analysis-cyber-index',deepsecBenchAA:'deepsecbench-aa',securityReview:'deepsecbench-aa'
};
const keys=[...new Set(data.roles.flatMap(r=>Object.keys(r.weights??{})))];
const active=new Map(data.models.filter(m=>m.generationEligibility.eligible&&m.aaModel).map(m=>[m.aaModel.id,m]));
const anchors=[...active.values()].filter(m=>data.roles.every(r=>m.roleScores[r.id].status==='valid'));
const directory=new Map();
for(const key of [...keys,external]){
  if(!sources[key])throw Error('Missing evaluation source for '+key);
  const url='https://artificialanalysis.ai/api/evaluations/'+sources[key]+'/models';
  const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error(url+' HTTP '+response.status);
  const rows=await response.json();
  if(!Array.isArray(rows)||!rows.length)throw Error('Empty directory for '+key);
  for(const row of rows){
    if(row.score==null)continue;
    const {id,slug,creator,release}=row;
    if(!id||!slug)throw Error('Missing identity for '+key);
    const target=directory.get(id)??{id,slug,benchmarks:{}};
    if(target.slug!==slug||key in target.benchmarks)throw Error('Ambiguous observation '+slug+' '+key);
    if(creator?.id&&release?.slug){
      if(target.vendor&&(target.vendor!==creator.id||target.release!==release.slug))throw Error('Conflicting identity '+slug);
      target.vendor=creator.id;
      target.release=release.slug;
    }
    if(key==='securityReview'){
      const captured=data.securityReviewSources.aa.rows.find(x=>x.id===row.id&&x.slug===row.slug);
      if(!captured)continue;
      target.benchmarks[key]=reviewPercentile(captured.score*100,review.panels.aa);
    }else target.benchmarks[key]=normalizeObservation(row.score,data.benchmarks[key]);
    directory.set(id,target);
  }
}
// The extra review boards cover some of the same AA feature identities.
// Only an exact AA feature vector can join this holdout population.
if(review)for(const [id,m] of active){
  const target=directory.get(id);
  const selected=review.select(m,data.sources.commandCodeMax.providerModels?.[m.name]);
  if(target&&selected){
    if(target.slug!==m.aaModel.slug)throw Error('Mismatched review validation identity');
    target.benchmarks.securityReview=selected.score;
  }
}
for(const {aaModel} of anchors){
  const peer=directory.get(aaModel.id);
  if(!peer?.vendor||peer.slug!==aaModel.slug)throw Error('Unmatched reference '+aaModel.slug);
}
const mean=xs=>xs.reduce((s,v)=>s+v,0)/xs.length;
const targets=[...directory.values()];
console.log('Complete reference identities',anchors.length);
for(const key of [...keys,external]){
  const measured=targets.filter(t=>Number.isFinite(t.benchmarks[key]));
  const report={key,measured:measured.length};
  for(const block of ['identity','release','vendor','activeIdentity','activeVendor']){
    const errors=[];
    for(const target of measured){
      if(block.startsWith("active")&&!active.has(target.id))continue;
      const shared=keys.filter(k=>k!==key&&Number.isFinite(target.benchmarks[k]));
      if(shared.length<2||!target.vendor)continue;
      const candidates=anchors.filter(m=>{
        const peer=directory.get(m.aaModel.id);
        if(peer.id===target.id)return false;
        if(block==='vendor'||block==='activeVendor')return peer.vendor!==target.vendor;
        return block!=='release'||peer.vendor!==target.vendor||peer.release!==target.release;
      });
      const distance=m=>Number(mean(shared.map(k=>Math.abs(target.benchmarks[k]-m.benchmarks[k]))).toFixed(6));
      const near=candidates.sort((a,b)=>distance(a)-distance(b)||a.aaModel.slug.localeCompare(b.aaModel.slug)).slice(0,3);
      if(near.length!==3)continue;
      const values=near.map(m=>m.benchmarks[key]).sort((a,b)=>a-b);
      errors.push({release:target.vendor+'/'+target.release,errors:values.map(v=>Math.abs(v-target.benchmarks[key]))});
    }
    if(!errors.length)throw Error('No validation cases for '+key);
    // Give each release equal weight in the release holdout, regardless of effort variants.
    const groups=block==='release'?Object.values(Object.groupBy(errors,e=>e.release)):errors.map(e=>[e]);
    report[block]=[groups.length,...[0,1].map(i=>+mean(groups.map(g=>mean(g.map(e=>e.errors[i])))).toFixed(3))];
  }
  console.log(JSON.stringify(report));
}
