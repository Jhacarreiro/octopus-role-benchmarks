// Small, reproducible text diagnostics for previously uncovered offers. Probe
// results have their own scale. They never populate Artificial Analysis fields.
import {createHash} from 'node:crypto';
import {portfolioIntelligence} from './role-approximations.mjs';
const cases=[
  ['architect','A write commits and then the process may crash before acknowledging. Retries reuse one key. Which record prevents a second effect: a trace ID, a durable unique operation key, or a request timestamp?','durable unique operation key'],
  ['architect','A dependency chain reads A -> B -> C (A needs B, B needs C). Which service must start first?','C'],
  ['strategist','Tickets P and Q have equal benefit. P costs two days and unblocks T. Q costs four days and unblocks nothing. Which is first?','P'],
  ['strategist','Capacity is 7. Indivisible options A=(cost 4,value 8), B=(3,7), C=(5,12). Which set maximizes value? Use sorted letters only.','AB'],
  ['security-reviewer','A billing reader also has tenant-wide write privileges. Which privilege should be removed? Answer read or write.','write'],
  ['security-reviewer','An audit export contains unmasked authentication tokens. What field needs redaction: timestamp, token, or service name?','token'],
  ['code-reviewer','A zero-indexed loop over n items runs while i <= n. Which last index is invalid? Answer n or n-1.','n'],
  ['code-reviewer','Two concurrent updates each read an initial count of 4 and each stores 5. What final count would an atomic increment produce?','6'],
  ['implementer','For [3,1,3,2], deduplicate while preserving first occurrence. Reply with digits only.','312'],
  ['implementer','Round 105 minutes up to complete 30-minute slots. How many slots?','4'],
  ['implementer-heavy','A ledger starts at 5. Apply +4 with key X, +4 again with key X, then -2 with key Y. Each key applies once. Final balance?','7'],
  ['implementer-heavy','Snapshot has events 1 through 4. Replay 4,5,6,6 with exactly-once handling. How many new events apply?','2'],
  ['synthesizer','Source A reports 8 completed and 3 pending. B corrects pending to 2 with no change to completed. Total current items?','10'],
  ['synthesizer','Two reports name blocked tasks {A,B} and {B,C}. How many distinct blocked tasks?','3'],
  ['researcher','In a randomized experiment 18/60 treated and 12/60 controls recover. Absolute difference in percentage points?','10'],
  ['researcher','A study reports median 7 and mean 10. Another reports only median 9. Which statistic permits comparison?','median']
];
const version=createHash('sha256').update(JSON.stringify(cases)).digest('hex');
const normalize=s=>String(s).trim().toLowerCase();
const roles=[...new Set(cases.map(([role])=>role))];
const scriptUrl='https://github.com/Jhacarreiro/octopus-role-benchmarks/blob/main/scripts/lib/own-evaluation.mjs';
export const needsEvaluation=m=>m.generationEligibility.eligible&&m.mapping.identityStatus!=='external_verified_noncomparable'&&(!m.modelEligibility.eligible||!Number.isFinite(portfolioIntelligence(m)));
function scores(answers){
  if(!Array.isArray(answers)||answers.length!==cases.length||answers.some(x=>typeof x!=='string'||x.length>70))throw Error('Invalid diagnostic answers');
  return Object.fromEntries(roles.map(role=>[role,50*cases.filter(([r,q,expected],i)=>r===role&&normalize(answers[i])===normalize(expected)).length]));
}
async function probe(model,providerId,token,request){
  const effort=model.routeCapabilities.efforts.includes(model.aaModel?.effort)?model.aaModel.effort:null;
  const prompt='Return only a JSON array of 16 short answer strings in order. Use the spelling requested. No explanations.\n'+cases.map(([,q],i)=>(i+1)+'. '+q).join('\n');
  const endpoints=model.routeCapabilities.endpoints??['/chat/completions'];
  const endpoint=['/chat/completions','/responses','/messages'].find(e=>endpoints.includes(e));
  if(!endpoint)throw Error('No supported text endpoint');
  const messages=[{role:'user',content:prompt}];
  let payload={model:providerId,messages,max_tokens:2048,...(effort?{reasoning_effort:effort}:{})};
  if(endpoint==='/responses')payload={model:providerId,input:prompt,max_output_tokens:2048,...(effort?{reasoning:{effort}}:{})};
  if(endpoint==='/messages')payload={model:providerId,messages,max_tokens:2048,...(effort?{output_config:{effort}}:{})};
  const response=await request('https://api.commandcode.ai/provider/v1'+endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(45000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  const result=await response.json();
  const output=endpoint==='/responses'?result.output?.flatMap(o=>o.content??[]).filter(o=>o.type==='output_text').map(o=>o.text).join(''):endpoint==='/messages'?result.content?.filter(o=>o.type==='text').map(o=>o.text).join(''):result.choices?.[0]?.message?.content;
  let answers;
  try{answers=JSON.parse(String(output).trim().replace(/^'?\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60'?$/g,''));}catch{throw Error('Provider returned an incomplete diagnostic answer');}
  // Only release correctness bits, never raw provider-generated text.
  scores(answers);
  return {model:model.name,providerId,effort,correct:answers.map((answer,i)=>normalize(answer)===normalize(cases[i][2]))};
}
export async function collectDiagnostics(snapshot,{request=fetch,token=process.env.COMMAND_CODE_API_KEY}={}){
  const targets=snapshot.models.filter(needsEvaluation);
  if(!targets.length)return null;
  const names=targets.map(m=>m.name).join(', ');
  if(!token)throw Error('Alternative evaluation failed: '+names+' (provider access unavailable)');
  if(targets.length>8)throw Error('Alternative evaluation failed: '+names+' (system-wide coverage loss requires review)');
  const ids=snapshot.sources.commandCodeMax.providerModels;
  const candidates=snapshot.models.filter(m=>ids[m.name]&&m.generationEligibility.eligible&&Number.isFinite(m.aaModel?.intelligenceIndex)&&roles.every(r=>m.roleScores[r]?.status==='valid')).sort((a,b)=>a.taskEfficiency.planAdjustedCostPerTaskUsd-b.taskEfficiency.planAdjustedCostPerTaskUsd||a.name.localeCompare(b.name));
  const anchors=[],errors=[];
  for(const m of candidates.slice(0,8)){
    if(anchors.some(a=>a.slug===m.aaModel.slug))continue;
    try{anchors.push({...await probe(m,ids[m.name],token,request),slug:m.aaModel.slug});}catch(error){errors.push(m.name+' '+error.message);}
    if(anchors.length===2)break;
  }
  if(anchors.length!==2)throw Error('Alternative evaluation failed: '+names+' (two measured references required: '+errors.join(', ')+')');
  const runs=[];
  for(const m of targets){
    if(!ids[m.name]||m.mapping.slug&&!m.aaModel)throw Error('Alternative evaluation failed: '+m.name+' (route or expected source identity unavailable)');
    try{runs.push(await probe(m,ids[m.name],token,request));}catch(error){throw Error('Alternative evaluation failed: '+m.name+' ('+error.message+')');}
  }
  return {version,capturedAt:snapshot.generatedAt,anchors,runs};
}
function verify(run,model,providerModels){
  if(!model||run.providerId!==providerModels[model.name]||run.effort!==(model.routeCapabilities.efforts.includes(model.aaModel?.effort)?model.aaModel.effort:null)||run.correct?.length!==cases.length||!run.correct.every(x=>typeof x==='boolean'))throw Error('Inconsistent role diagnostic');
}
export function applyDiagnostics(models,evaluation,generatedAt,providerModels){
  if(!evaluation)return;
  if(evaluation.version!==version||evaluation.capturedAt!==generatedAt||evaluation.anchors.length!==2||new Set(evaluation.anchors.map(a=>a.slug)).size!==2)throw Error('Invalid role diagnostic comparison');
  const refs=evaluation.anchors.map(run=>{
    const m=models.find(m=>m.name===run.model);verify(run,m,providerModels);
    if(m.aaModel?.slug!==run.slug||!Number.isFinite(m.aaModel.intelligenceIndex)||!roles.every(r=>m.roleScores[r]?.status==='valid'))throw Error('Unmeasured diagnostic reference');
    return m;
  });
  const average=(run,role)=>{const bits=run.correct.filter((v,i)=>!role||cases[i][0]===role);return 100*bits.filter(Boolean).length/bits.length;};
  for(const run of evaluation.runs){
    const m=models.find(m=>m.name===run.model);verify(run,m,providerModels);
    if(!needsEvaluation(m))throw Error('Unexpected diagnostic target '+m.name);
    const differs=(role)=>evaluation.anchors.some(a=>a.correct.some((bit,i)=>(!role||cases[i][0]===role)&&bit!==run.correct[i]));
    if(!differs(null))throw Error('Alternative evaluation failed: '+m.name+' (the text diagnostics did not distinguish the target from either reference)');
    const ids=refs.map(a=>a.aaModel.slug),sources=[{url:scriptUrl,summary:'Identical short reasoning tasks run against target and two measured references. Transfer to production roles carries substantial uncertainty.',capturedAt:generatedAt.slice(0,10)}];
    const margin=40, floor=(role,observed)=>role&&!differs(role)?0:Math.max(0,Math.min(...refs.map((ref,i)=>observed(ref)-Math.max(0,average(evaluation.anchors[i],role)-average(run,role))))-margin);
    const p=m.approximation??{status:'estimated',method:'matched-role-diagnostics-v1',kind:'matched-text-diagnostics',anchors:ids,margin,scope:[],sources:[],evidenceIds:[],reviewAfter:generatedAt.slice(0,10),reason:sources[0].summary,portfolioAllowed:true};
    p.evidenceIds=[...new Set([...p.evidenceIds,...ids.map(x=>'aa:'+x)])];p.sources=[...p.sources,...sources];
    for(const role of roles){
      const current=m.roleScores[role];
      if(Number.isFinite(current?.rankingQuality))continue;
      const lo=floor(role,ref=>ref.roleScores[role].rankingQuality),reference=Math.min(...refs.map(a=>a.roleScores[role].score));
      const coverage=current?.coverageWeight??0,measured=current?.scoreRange?.lower??0;
      const lower=measured+(1-coverage)*lo,upper=measured+(1-coverage)*100;
      m.roleScores[role]={status:'estimated',completeness:'estimated',measurementKind:'estimated',score:measured+(1-coverage)*reference,rankingQuality:lower,rankingValue:null,coverageWeight:coverage,missingComponents:current?.missingComponents??[],scoreRange:{lower,upper},observedRole:current??null,provenance:{method:p.method,anchors:ids,sources,margin,scope:role}};
      p.scope=[...new Set([...p.scope,role])];
    }
    if(!p.intelligence||!Number.isFinite(portfolioIntelligence(m)))p.intelligence={status:'estimated',method:'matched-role-diagnostics-v1',referenceVersion:refs[0].aaModel.intelligenceIndexVersion,estimate:Math.min(...refs.map(a=>a.aaModel.intelligenceIndex)),cutoffLowerBound:floor(null,ref=>ref.aaModel.intelligenceIndex),margin,anchors:ids,reason:sources[0].summary};
    m.approximation=p;m.mapping.status=m.aaModel?'partial_approximated':'approximated';
    m.modelEligibility={eligible:true,policy:'all-eight-roles-v1',missingRoles:[],reason:null};
  }
}
