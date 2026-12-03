import {inferModelFamily} from './model-family.mjs';
import {effortReference} from './route-evidence.mjs';
import {planAdjustedTaskCost} from './plan-economics.mjs';

export const taskBuckets=['nonCacheInput','cacheRead','cacheWrite','output'];
const available=n=>Number.isFinite(n)&&n>=0;
const complete=p=>taskBuckets.every(k=>available(p?.[k]));
const round=n=>Math.round((n+Number.EPSILON)*1e6)/1e6;
const close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
function quantities(usd,rate){
  if(!available(usd)||!(rate>0))return null;
  return usd/rate*1e6;
}

// AA publishes weighted per-task output tokens directly. Recover input/cache quantities
// from the matching UUID's own cost buckets. Cache writes can carry a separate premium.
export function readTaskTelemetry(row){
  const task=row.intelligenceIndexCostPerTask?.cost;
  const output=row.intelligenceIndexOutputTokensPerTask?.output;
  if(!task&&!available(output))return null;
  const total=row.intelligenceIndexCost,counts=row.canonicalIntelligenceIndexTokenCount;
  const inputPrice=row.price1mInputTokens,outputPrice=row.price1mOutputTokens;
  const readPrice=row.cacheHitPrice??inputPrice;
  const raw={nonCacheInput:task?.nonCacheInput??null,cacheRead:task?.cacheRead??null,cacheWrite:task?.cacheWrite??null,output:task?.output??null};
  const verified=available(counts?.output)&&counts.output>0&&available(total?.output)&&outputPrice>0
    &&close(counts.output*outputPrice/1e6,total.output)&&available(output)&&available(raw.output)&&close(output*outputPrice/1e6,raw.output);
  let writePrice=row.cacheWritePrice??null,emptyWrites=false;
  if(writePrice===null&&verified&&available(counts.input)&&available(total.cacheWrite)){
    const input=quantities(total.nonCacheInput,inputPrice),read=quantities(total.cacheRead,readPrice);
    if(input!==null&&read!==null){
      const writes=counts.input-input-read;
      if(total.cacheWrite>0&&writes>0)writePrice=total.cacheWrite*1e6/writes;
      else emptyWrites=total.cacheWrite===0&&close(counts.input,input+read);
    }
  }
  const reliable=verified||available(row.cacheWritePrice)&&available(output)&&available(raw.output)&&outputPrice>0&&close(output*outputPrice/1e6,raw.output);
  const tokens={nonCacheInput:reliable?quantities(raw.nonCacheInput,inputPrice):null,cacheRead:reliable?quantities(raw.cacheRead,readPrice):null,cacheWrite:emptyWrites&&raw.cacheWrite===0?0:reliable?quantities(raw.cacheWrite,writePrice):null,output:available(output)?output:null};
  return {tokens,indexTokenTotals:counts?{input:counts.input,output:counts.output}:null,indexCostsUsd:total?Object.fromEntries(taskBuckets.map(k=>[k,total[k]??null])):null,aaTaskCostUsd:task?.total??null,aaBucketCostsUsd:raw,aaPricesPerMillion:{input:inputPrice??null,read:readPrice??null,write:writePrice,output:outputPrice??null}};
}

export function repriceTask(profile,model){
  const rates=[model.inputPerM,model.cacheReadPerM??model.inputPerM,model.cacheWritePerM??model.inputPerM,model.outputPerM];
  if(!complete(profile)||!rates.every(available))throw Error('Invalid task quantities or CommandCode rates for '+model.name);
  return round(taskBuckets.reduce((total,k,i)=>total+profile[k]*rates[i],0)/1e6);
}

function median(values){
  const sorted=values.toSorted((a,b)=>a-b),mid=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2;
}

export function applyModelTaskCosts(models,sources,references,policy,economics,capturedAt){
  const catalogue=new Map([...sources.values(),...references].filter(s=>s?.taskTelemetry&&s.id).map(s=>[s.id,s]));
  const completeSources=[...catalogue.values()].filter(s=>complete(s.taskTelemetry.tokens));
  if(!completeSources.length)throw Error('Per-model AA task telemetry unavailable for the entire catalogue');
  const bySlug=new Map(completeSources.map(s=>[s.slug,s]));
  const familyByRelease=new Map();
  for(const m of models){
    const donor=bySlug.get(m.aaModel?.slug)??bySlug.get(m.effortReference?.slug);
    if(donor?.release)familyByRelease.set(donor.release,inferModelFamily(m,policy).family);
  }
  const representative=completeSources.filter(s=>sources.has(s.slug));
  const cohort=representative.length?representative:completeSources;
  for(const m of models){
    if(!m.aaModel&&!m.approximation)continue;
    const source=sources.get(m.aaModel?.slug),own=source?.taskTelemetry;
    const missing=taskBuckets.filter(k=>!available(own?.tokens[k]));
    let basis='exact-model-effort',peers=[];
    if(missing.length){
      const release=source?.release??m.effortReference?.release;
      const family=inferModelFamily(m,policy).family;
      const matchingFamily=cohort.filter(s=>familyByRelease.get(s.release)===family);
      const sameRelease=completeSources.filter(s=>release&&s.release===release);
      const closest=sameRelease.length&&m.routeCapabilities&&effortReference({release},sameRelease,m.routeCapabilities);
      const releasePeers=closest?[closest]:sameRelease;
      const anchors=(m.approximation?.anchors??[]).map(slug=>bySlug.get(slug)).filter(Boolean);
      [basis,peers]=[
        ['same-release-other-effort',releasePeers],
        ['family-same-effort',matchingFamily.filter(s=>s.effort===(m.targetReasoningEffort??null))],
        ['model-family',matchingFamily],
        ['model-analogues',anchors],
        ['catalogue-same-effort',cohort.filter(s=>s.effort===(m.targetReasoningEffort??null))],
        ['catalogue',cohort]
      ].find(([,rows])=>rows.length);
    }
    const tokens={};
    for(const k of taskBuckets){
      if(!missing.includes(k)){tokens[k]=own.tokens[k];continue;}
      // For tiered prices, retain the model's own measured dollar component
      // and use its base rate (or the peers' write premium) as a labeled estimate.
      const rates=own?.aaPricesPerMillion,usd=own?.aaBucketCostsUsd[k];
      const writeFactors=peers.map(s=>s.taskTelemetry.aaPricesPerMillion).filter(p=>p.input>0&&p.write>0).map(p=>p.write/p.input);
      const rate=k==='cacheWrite'&&rates?.input>0&&writeFactors.length?rates.input*median(writeFactors):rates?.[{nonCacheInput:'input',cacheRead:'read',cacheWrite:'write',output:'output'}[k]];
      tokens[k]=quantities(usd,rate)??median(peers.map(s=>s.taskTelemetry.tokens[k]));
    }
    const gross=repriceTask(tokens,m);
    const ref=s=>({slug:s.slug,modelUuid:s.id,effort:s.effort??null,sourceUrl:s.sourceUrl});
    m.taskEfficiency={commandCodeCostPerTaskUsd:gross,planAdjustedCostPerTaskUsd:round(planAdjustedTaskCost(gross,m,economics)),
      costBasis:missing.length?'estimated_model_task_tokens':'observed_model_task_tokens',costTokenProfile:tokens,
      observedTaskTokenProfile:own?.tokens??null,tokenEvidence:{capturedAt,basis,estimatedBuckets:missing,
        exact:own?{...ref(source),...own}:null,references:peers.map(ref)}};
  }
}
