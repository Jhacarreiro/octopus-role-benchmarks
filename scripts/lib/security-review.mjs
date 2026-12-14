import {deepsecUrl,indexDeepsecRows} from '../aa-deepsecbench.mjs';
import {vercelUrl,cweUrl,indexReviewBoard} from './review-boards.mjs';
import {maximumEffort} from './route-evidence.mjs';

export const reviewVersion='matched-release-percentile-v1';
const sources={
  aa:{url:deepsecUrl,label:'DeepsecBench-AA',metric:'median F2'},
  vercel:{url:vercelUrl,label:'Vercel DeepsecBench',metric:'F2'},
  cwe:{url:cweUrl,label:'CWE-bench v2',metric:'Pass@1 (250 tasks)'}
};
const native={
  'tencent-hy4':'https://cloud.tencent.com/document/product/1823/131208',
  'mimo-v2-6-pro':'https://mimo.mi.com/docs/en-US/api/chat/responses-post'
};

// Hy4 and MiMo V2.6 Pro only have one enabled reasoning setting. The score
// alone is insufficient. Verify reasoning tokens in the evaluation itself.
function aaEffort(row){
  if(row.effort!=null)return row.effort;
  if(Object.hasOwn(native,row.release)&&row.slug===row.release&&
     Number.isSafeInteger(row.reasoningTokens)&&row.reasoningTokens>0)return 'high';
  return null;
}

// Frozen reference identities, refreshed results. Every entry must be measured
// at the same effort in both columns. The three protocols have no common triple.
// The comparison uses only scores from the target's own protocol.
const aaVercel=[
  ['gpt-6-2-astra','openai/gpt-6.2-astra','medium','xhigh'],
  ['gpt-6-2-sol','openai/gpt-6.2-sol','medium','xhigh'],
  ['claude-opus-5','anthropic/claude-opus-5','max'],
  ['claude-opus-5-5','anthropic/claude-opus-5.5','max'],
  ['kimi-k3-1-pro','moonshotai/kimi-k3.1-pro','max'],
  ['grok-4-7','spacexai/grok-4.7','xhigh'],
  ['deepseek-v4-1-flash-1017','deepseek/deepseek-v4.1-flash-1017','max'],
  ['glm-5-3','zai/glm-5.3','max'],
  ['glm-5-3-flash','zai/glm-5.3-flash','max']
];
const aaCwe=[
  ['gpt-6-2-astra','GPT-6.2 Astra'],
  ['gpt-6-2-sol','GPT-6.2 Sol'],
  ['mistral-large-4','Mistral Large 4'],
  ['tencent-hy4','Hy4']
];
const vercelCwe=[
  ['google/gemini-4-carbon','Gemini 4 Carbon'],
  ['moonshotai/kimi-k3.1-pro','Kimi K3.1 Pro'],
  ['deepseek/deepseek-v4.1-flash-1017','DeepSeek-V4.1-Flash (1017)'],
  ['zai/glm-5.3','GLM-5.3'],
  ['zai/glm-5.4','GLM-5.4']
];

// Exact catalogue route, linked release, required effort, board and published ID.
// A route without an AA identity requires separate first-party release evidence.
const routes=new Map([
  ['tencent/hy4',['tencent-hy4','high','aa','tencent-hy4']],
  ['xiaomi/mimo-v2.6-pro',['mimo-v2-6-pro','high','aa','mimo-v2-6-pro']],
  ['xiaomi/mimo-v2.6-pro-ultraspeed',['mimo-v2-6-pro','high','aa','mimo-v2-6-pro']],
  ['deepseek/deepseek-v4.1-flash-ultrafast',['deepseek-v4-1-flash-1017','max','aa','deepseek-v4-1-flash-1017',
    'https://x.com/CommandCodeAI/status/2118824521314783243']],
  ['claude-sonnet-5-5',['claude-sonnet-5-5','max','vercel','anthropic/claude-sonnet-5.5']],
  ['claude-sonnet-5',['claude-sonnet-5','max','vercel','anthropic/claude-sonnet-5']],
  ['google/gemini-4-carbon',['gemini-4-carbon','high','vercel','google/gemini-4-carbon']],
  ['zai-org/GLM-5.4',['glm-5-4','max','vercel','zai/glm-5.4']],
  ['Qwen/Qwen3.8-Max',['qwen3-8-max-0803','xhigh','vercel','alibaba/qwen3.8-max']],
  ['xai/grok-4.6',['grok-4-6','xhigh','vercel','xai/grok-4.6']],
  ['google/gemini-4-argon',['gemini-4-argon','high','cwe','Gemini 4 Argon']],
  ['tencent/hy4-preview',['tencent-hy4-preview','high','cwe','Hy4 Preview',
    'https://huggingface.co/tencent/Hy4-preview']]
]);

// Every release has the same total weight, even with multiple effort levels.
// Use weighted midranks at the references and interpolate between them. The
// natural bounds keep distinct measured results below the first reference apart.
export function reviewPercentile(points,groups){
  if(!groups.size||!Number.isFinite(points)||points<0||points>100)throw Error('Invalid review percentile input');
  const weights=new Map();
  for(const values of groups.values()){
    for(const value of values)weights.set(value,(weights.get(value)??0)+100/(groups.size*values.length));
  }
  let x=0,y=0,cumulative=0;
  for(const [next,weight] of [...weights].sort(([a],[b])=>a-b).concat([[100,0]])){
    const rank=cumulative+weight/2;
    if(points<=next){
      const percentile=next===x?rank:y+(rank-y)*(points-x)/(next-x);
      return Math.round(percentile*1e6)/1e6;
    }
    x=next;
    y=rank;
    cumulative+=weight;
  }
}

export function prepareReview(boards){
  const aa=indexDeepsecRows(boards?.aa?.rows);
  if(!Number.isFinite(Date.parse(boards.aa.capturedAt)))throw Error('Missing DeepsecBench-AA capture time');
  const columns={aa:new Map(),vercel:indexReviewBoard(boards.vercel,'vercel'),cwe:indexReviewBoard(boards.cwe,'cwe')};
  for(const row of aa.values()){
    const effort=aaEffort(row);
    if(!effort)continue;
    const key=row.release+'@'+effort;
    if(columns.aa.has(key))throw Error('Ambiguous DeepsecBench-AA release '+key);
    columns.aa.set(key,{...row,score:row.score*100});
  }
  const panels={aa:new Map(),vercel:new Map(),cwe:new Map()},pairs=[];
  function reference(source,id,effort){
    const row=columns[source].get(id+'@'+effort);
    if(!row)throw Error('Missing '+source+' reference '+id+' at '+effort);
    const group=panels[source];
    if(!group.has(id))group.set(id,[]);
    group.get(id).push(row.score);
    return row.score;
  }
  function pair(left,id,right,other,effort){
    const x=reference(left,id,effort),y=reference(right,other,effort);
    pairs.push({left,id,right,other,effort,x,y});
  }
  for(const [id,other,...efforts] of aaVercel)
    for(const effort of efforts)pair('aa',id,'vercel',other,effort);
  for(const [id,other] of aaCwe)pair('aa',id,'cwe',other,'high');
  for(const [id,other] of vercelCwe)pair('vercel',id,'cwe',other,'high');

  function evidence(source,row,effort,effortBasis,links=[]){
    const {url,label,metric}=sources[source],capture=boards[source];
    const rawValue=row.score,points=source==='aa'?100*rawValue:rawValue;
    const score=reviewPercentile(points,panels[source]);
    const record={status:'observed',measurementKind:'observed',metricVersion:reviewVersion,
      implementation:label,source,sourceUrl:url,sourceField:metric,rawValue,rawScale:[0,source==='aa'?1:100],
      normalization:reviewVersion,referenceReleases:panels[source].size,
      publishedId:source==='aa'?row.slug:row.id,effort,effortBasis,capturedAt:capture.capturedAt,
      ...(source==='aa'?{modelUuid:row.id,release:row.release,publishedEffort:row.effort,
        ...(effortBasis==='single-enabled-setting'?{reasoningTokens:row.reasoningTokens}:{})}:{harness:row.harness}),
      ...(source==='cwe'?{edition:capture.asOf}:{}),...(links.length?{identitySources:links}:{})};
    return {score,record};
  }
  function select(m,providerId){
    const primary=m.aaModel,match=aa.get(primary?.slug);
    if(match&&match.id===primary.id&&match.release===primary.release&&
       match.effort===(primary.effort??null))
      return evidence('aa',match,match.effort,match.effort==null?'fixed':'declared');

    const route=m.routeCapabilities,binding=routes.get(route?.id);
    if(!binding||route.id!==providerId||!route.reasoning)return null;
    const [release,effort,source,id,proof]=binding;
    if(m.targetReasoningEffort!==effort||maximumEffort(route)!==effort)return null;
    const linked=primary??m.effortReference;
    if(linked?linked.release!==release:!proof)return null;
    const links=[route.sourceUrl];
    if(proof)links.push(proof);
    if(source==='aa'){
      const row=aa.get(id);
      if(!row||row.release!==release||aaEffort(row)!==effort||linked&&row.id!==linked.id)return null;
      if(row.effort==null)links.push(native[release]);
      return evidence(source,row,effort,row.effort==null?'single-enabled-setting':'declared',links);
    }
    const row=columns[source].get(id+'@'+effort);
    if(!row)return null;
    if(source==='vercel')links.push('https://vercel.com/ai-gateway/models/'+id);
    return evidence(source,row,effort,source==='cwe'?'published-protocol':'declared',links);
  }
  return {select,panels,pairs};
}
