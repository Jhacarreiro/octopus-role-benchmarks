export const AA_CYBER_INDEX_URL='https://artificialanalysis.ai/evaluations/artificial-analysis-cyber-index';
const UA='Mozilla/5.0 (compatible; OctopusRoleBenchmarks/1.0; +https://github.com/Jhacarreiro/octopus-role-benchmarks)';

function textField(obj,field){
  const m=obj.match(new RegExp('\\\\"'+field+'\\\\":\\\\"([^\"]*)\\\\"'));
  return m?m[1]:null;
}
function numberField(obj,field){
  const m=obj.match(new RegExp('\\\\"'+field+'\\\\":(null|-?[0-9]+(?:\\.[0-9]+)?)'));
  return !m||m[1]==='null'?null:Number(m[1]);
}
function extractObjects(html){
  const starts=[];
  const re=/\{\\"id\\":\\"[^\"]+\\",\\"slug\\":\\"/g;
  for(let m;(m=re.exec(html));)starts.push(m.index);
  const out=[];
  for(const start of starts){
    let depth=0,end=-1;
    for(let i=start;i<html.length;i++){
      if(html[i]==='{')depth++;
      else if(html[i]==='}'){
        depth--;
        if(depth===0){end=i+1;break}
      }
    }
    if(end>start)out.push(html.slice(start,end));
  }
  return out;
}
export function parseArtificialAnalysisCyberIndex(html){
  const bySlug=new Map();
  for(const obj of extractObjects(html)){
    const slug=textField(obj,'slug');
    const score=numberField(obj,'cyberIndex');
    if(!slug||!Number.isFinite(score))continue;
    bySlug.set(slug,{
      slug,
      name:textField(obj,'name')??slug,
      value:score,
      components:{
        cweBench:numberField(obj,'cweBench'),
        deepsecBench:numberField(obj,'deepsecBench'),
        cybergymE2e:numberField(obj,'cybergymE2e')
      },
      safetyBlocks:{
        cweBench:numberField(obj,'cweBenchRefusalRate'),
        deepsecBench:numberField(obj,'deepsecBenchRefusalRate'),
        cybergymE2e:numberField(obj,'cybergymE2eRefusalRate')
      }
    });
  }
  if(!bySlug.size)throw new Error('Artificial Analysis Cyber Index parser found no scored model rows');
  return bySlug;
}
export function parseCyberScores(rows){
  const bySlug=new Map();
  const components=values=>({
    cweBench:values?.['cwe-bench-aa']??null,
    deepsecBench:values?.['deepsecbench-aa']??null,
    cybergymE2e:values?.['cybergym-e2e-aa']??null
  });
  for(const row of rows){
    if(row.score==null)continue;
    if(!row.slug||!row.id||bySlug.has(row.slug)||!Number.isFinite(row.score)||row.score<0||row.score>100)
      throw Error('Invalid AA Cyber Index row: '+row.slug);
    bySlug.set(row.slug,{id:row.id,slug:row.slug,name:row.name,value:row.score,
      components:components(row.scoreByEvaluation),safetyBlocks:components(row.refusalRateByEvaluation)});
  }
  if(!bySlug.size)throw Error('Missing AA Cyber Index scores');
  return bySlug;
}

export async function fetchArtificialAnalysisCyberIndex({url=AA_CYBER_INDEX_URL,timeoutMs=20000}={}){
  const api=url.replace('/evaluations/','/api/evaluations/')+'/models';
  const response=await fetch(api,{headers:{'User-Agent':UA,'Accept':'application/json'},signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok)throw Error('Artificial Analysis Cyber Index HTTP '+response.status);
  const bySlug=parseCyberScores(await response.json());
  return {sourceUrl:url,fetchedAt:new Date().toISOString(),version:'v1',bySlug};
}

// Preserve the original external metric for archived v10 snapshots and the
// frozen v9 comparison. Never relabel a composite score as review F2.
export function legacyCyberConfig(active){
  const config=structuredClone(active);
  delete config.benchmarks.securityReview;
  delete config.benchmarks.codeReview;
  delete config.benchmarks.deepsecBenchAA;
  config.benchmarks.cyberIndex={
    sourceField:'cyberIndex',label:'Artificial Analysis Cyber Index v1',version:'1',
    implementation:'Artificial Analysis',rawRange:[0,100],multiplier:1,offset:0,
    scale:'0-100',lifecycle:'current',experimental:false,external:true,sourceUrl:AA_CYBER_INDEX_URL
  };
  config.roles.find(r=>r.id==='security-reviewer').externalBenchmark='cyberIndex';
  const policy=config.profileCompletion;
  if(policy?.medianBenchmarks&&!policy.medianBenchmarks.includes('cyberIndex'))policy.medianBenchmarks.push('cyberIndex');
  return config;
}
