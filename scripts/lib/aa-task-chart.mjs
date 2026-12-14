export const chartUrl='https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index';
const endpoint=slug=>'https://artificialanalysis.ai/api/evaluations/'+slug+'/models';
const quantity=value=>Number.isFinite(value)&&value>=0;

// The composite chart only publishes totals. Each component publishes the
// measured input split directly, including fractional cache reads and writes.
export function joinEvaluations(evaluations){
  const models=new Map();
  for(const {key,slug,rows} of evaluations){
    const seen=new Set();
    let measured=0;
    for(const r of rows){
      const t=r.tokenCounts,cache=r.evalCacheTokens;
      if(!t)continue;
      const label=slug+'/'+r.slug;
      if(!r.id||!r.slug||seen.has(r.id))throw Error('Invalid AA evaluation identity: '+label);
      seen.add(r.id);
      const identity={id:r.id,slug:r.slug,release:r.release?.slug??null,effort:r.effort?.slug??null,reasoning:r.isReasoning};
      const model=models.get(r.id)??{...identity,name:r.name,counts:{}};
      if(Object.keys(identity).some(k=>model[k]!==identity[k]))throw Error('Conflicting AA evaluation identity: '+label);
      const count={input:t.inputTokens,answer:t.answerTokens,reasoning:t.reasoningTokens};
      if(!Object.values(count).every(quantity)||count.answer+count.reasoning!==t.outputTokens)throw Error('Invalid AA token counts: '+label);
      if(cache){
        const {nonCacheInput,cacheRead,cacheWrite}=cache;
        if(![nonCacheInput,cacheRead,cacheWrite].every(quantity)||Math.abs(nonCacheInput+cacheRead+cacheWrite-count.input)>0.001)throw Error('Invalid AA input split: '+label);
        count.inputSplit={nonCacheInput,cacheRead,cacheWrite};
        measured++;
      }
      model.counts[key]=count;
      models.set(r.id,model);
    }
    if(!measured)throw Error('Missing AA input measurements: '+slug);
  }
  return [...models.values()];
}

export async function collectTaskChart(suite){
  const evaluations=[];
  for(const {key,slug} of suite){
    const response=await fetch(endpoint(slug),{signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error('AA evaluation '+slug+' HTTP '+response.status);
    evaluations.push({key,slug,rows:await response.json()});
  }
  return {version:2,capturedAt:new Date().toISOString(),sourceUrl:chartUrl,
    evaluationUrls:Object.fromEntries(suite.map(t=>[t.key,endpoint(t.slug)])),rows:joinEvaluations(evaluations)};
}
