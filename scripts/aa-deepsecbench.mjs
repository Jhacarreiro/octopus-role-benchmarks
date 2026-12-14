// Only AA's published median F2 belongs on this scale. The original
// Vercel scores come from different agent environments.
export const deepsecUrl='https://artificialanalysis.ai/evaluations/deepsecbench-aa';

export function indexDeepsecRows(rows){
  if(!Array.isArray(rows))throw Error('Missing DeepsecBench-AA directory');
  const bySlug=new Map(),ids=new Set();
  for(const row of rows){
    if(row.score==null)continue;
    if(![row.slug,row.id,row.release].every(s=>typeof s==='string'&&s.trim())
        ||(row.effort!==null&&(typeof row.effort!=='string'||!row.effort.trim()))
        ||bySlug.has(row.slug)||ids.has(row.id)
        ||!Number.isFinite(row.score)||row.score<0||row.score>1)
      throw Error('Invalid or duplicate DeepsecBench-AA observation: '+row.slug);
    bySlug.set(row.slug,row);
    ids.add(row.id);
  }
  if(!bySlug.size)throw Error('No measured DeepsecBench-AA scores');
  return bySlug;
}

export async function collectDeepsec(request=fetch){
  const api=deepsecUrl.replace('/evaluations/','/api/evaluations/')+'/models';
  const response=await request(api,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('DeepsecBench-AA HTTP '+response.status);
  const data=await response.json();
  if(!Array.isArray(data))throw Error('Missing DeepsecBench-AA directory');
  const rows=data.map(({slug,id,release,effort,score,isReasoning,tokenCounts})=>{
    if(score!=null&&effort!=null&&!effort.slug)throw Error('Invalid DeepsecBench-AA effort for '+slug);
    return {slug,id,release:release?.slug,effort:effort?.slug??null,score,
      ...(effort==null&&isReasoning===true&&tokenCounts?.reasoningTokens>0
        ?{reasoningTokens:tokenCounts.reasoningTokens}:{})};
  });
  const measured=indexDeepsecRows(rows);
  return {capturedAt:new Date().toISOString(),rows:[...measured.values()]};
}

export function attachDeepsec(observations,capture){
  if(!Number.isFinite(Date.parse(capture?.capturedAt)))throw Error('Missing DeepsecBench-AA capture time');
  const bySlug=indexDeepsecRows(capture.rows);
  return observations.map(source=>{
    const row=bySlug.get(source.slug);
    const matches=row&&row.id===source.id&&row.release===source.release
      &&(row.effort??null)===(source.effort??null);
    return {...source,deepsecBenchAA:matches?row.score:null};
  });
}
