import {Readable} from 'node:stream';
import {createInterface} from 'node:readline';
import {tieBreakCases} from './diagnostic-tiebreak.mjs';
import {executionEffort} from './route-evidence.mjs';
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
const tieBreakVersion=createHash('sha256').update(JSON.stringify({cases:tieBreakCases,outputTokensPerTask:4096})).digest('hex');
const sameAnswers=(a,b)=>a.correct.every((bit,i)=>bit===b.correct[i]);
const normalize=s=>String(s).trim().toLowerCase();
const roles=[...new Set(cases.map(([role])=>role))];
const scriptUrl='https://github.com/Jhacarreiro/octopus-role-benchmarks/blob/main/scripts/lib/own-evaluation.mjs';
export const needsEvaluation=m=>m.generationEligibility.eligible&&m.mapping.identityStatus!=='external_verified_noncomparable'&&(!m.modelEligibility.eligible||!Number.isFinite(portfolioIntelligence(m)));
// Consume only visible answer text. Thinking deltas never enter the grader.
async function readDiagnosticReply(response,endpoint){
  if(response.headers?.get('content-type')?.includes('text/event-stream')){
    const lines=createInterface({input:Readable.fromWeb(response.body),crlfDelay:Infinity});
    let output='',reason=null;
    for await(const line of lines){
      if(!line.startsWith('data:'))continue;
      const data=line.slice(5).trim();
      if(!data||data==='[DONE]')continue;
      const event=JSON.parse(data);
      if(event.error||['error','response.failed'].includes(event.type))throw Error('Provider diagnostic stream failed');
      if(endpoint==='/chat/completions'){
        output+=event.choices?.[0]?.delta?.content??'';
        reason=event.choices?.[0]?.finish_reason??reason;
      }else if(endpoint==='/responses'){
        if(event.type==='response.output_text.delta')output+=event.delta;
        if(event.type==='response.completed'||event.type==='response.incomplete')reason=event.response?.incomplete_details?.reason??event.response?.status;
      }else{
        if(event.delta?.type==='text_delta')output+=event.delta.text;
        reason=event.delta?.stop_reason??reason;
      }
    }
    if(!reason)throw Error('Provider diagnostic stream ended without a completion event');
    return {output,reason};
  }
  const result=await response.json();
  const output=endpoint==='/responses'?result.output?.flatMap(o=>o.content??[]).filter(o=>o.type==='output_text').map(o=>o.text).join(''):endpoint==='/messages'?result.content?.filter(o=>o.type==='text').map(o=>o.text).join(''):result.choices?.[0]?.message?.content;
  return {output,reason:result.choices?.[0]?.finish_reason??result.stop_reason??result.incomplete_details?.reason??result.status??'unknown'};
}
async function probe(model,providerId,token,request,questions=cases){
  const effort=executionEffort(model);
  const extended=questions!==cases, budget=extended?4096:2048;
  const prompt='Return only a JSON array of '+questions.length+' short answer strings in order. Use the spelling requested. No explanations.\\n'+questions.map(([,q],i)=>(i+1)+'. '+q).join('\\n');
  const endpoints=model.routeCapabilities.endpoints??['/chat/completions'];
  const endpoint=['/chat/completions','/responses','/messages'].find(e=>endpoints.includes(e));
  if(!endpoint)throw Error('No supported text endpoint');
  const messages=[{role:'user',content:prompt}];
  let payload={model:providerId,messages,max_tokens:budget,...(effort?{reasoning_effort:effort}:{})};
  if(endpoint==='/responses')payload={model:providerId,input:prompt,max_output_tokens:budget,...(effort?{reasoning:{effort}}:{})};
  if(endpoint==='/messages')payload={model:providerId,messages,max_tokens:budget,...(effort?{output_config:{effort}}:{})};
  if(extended)payload.stream=true;
  const response=await request('https://api.commandcode.ai/provider/v1'+endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(extended?240000:45000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  const {output,reason}=await readDiagnosticReply(response,endpoint);
  // A single task has a published, identical output-token limit for all routes.
  // Provider or transport errors remain failures. Only an explicit token-limit
  // finish can be recorded as an unanswered task.
  if(extended&&['length','max_tokens','max_output_tokens'].includes(reason)){
    return {model:model.name,providerId,effort,correct:[false],tokenLimit:true};
  }
  let answers;
  try{answers=JSON.parse(String(output).trim().replace(/^'?\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60'?$/g,''));}catch{throw Error('Provider returned an incomplete diagnostic answer ('+String(reason).slice(0,40)+')');}
  if(extended&&Array.isArray(answers))answers=answers.map(a=>typeof a==='number'&&Number.isFinite(a)?String(a):a);
  // Only release correctness bits, never raw provider-generated text.
  if(!Array.isArray(answers)||answers.length!==questions.length||answers.some(x=>typeof x!=='string'||x.length>70))throw Error('Invalid diagnostic answers');
  return {model:model.name,providerId,effort,correct:answers.map((answer,i)=>normalize(answer)===normalize(questions[i][2]))};
}
export async function collectDiagnostics(snapshot,{request=fetch,token=process.env.COMMAND_CODE_API_KEY}={}){
  // Replaying older captures can still include diagnostics for Intelligence alone.
  const targets=snapshot.models.filter(m=>needsEvaluation(m)&&!m.modelEligibility.eligible);
  if(!targets.length)return null;
  const names=targets.map(m=>m.name).join(', ');
  if(!token)throw Error('Alternative evaluation failed: '+names+' (provider access unavailable)');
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
    if(!ids[m.name])throw Error('Alternative evaluation failed: '+m.name+' (route or expected source identity unavailable)');
    try{runs.push(await probe(m,ids[m.name],token,request));}catch(error){throw Error('Alternative evaluation failed: '+m.name+' ('+error.message+')');}
  }
  return completeTiedDiagnostics(snapshot,{version,capturedAt:snapshot.generatedAt,anchors,runs},{token,request});
}
export async function completeTiedDiagnostics(snapshot,evaluation,{token=process.env.COMMAND_CODE_API_KEY,request=fetch}={}){
  const {anchors,runs}=evaluation;
  if(evaluation.version!==version||evaluation.capturedAt!==snapshot.generatedAt||anchors.length!==2||new Set(anchors.map(a=>a.slug)).size!==2)throw Error('Invalid first diagnostic capture');
  for(const row of [...anchors,...runs])verify(row,snapshot.models.find(m=>m.name===row.model),snapshot.sources.commandCodeMax.providerModels);
  const tied=runs.filter(run=>anchors.every(ref=>sameAnswers(run,ref)));
  if(tied.length){
    const participants=[...anchors,...tied], pending=[];
    for(const row of participants)row.tieBreak={version:tieBreakVersion,correct:[],tokenLimitTasks:[]};
    // Interleave identities so a slow route cannot hold up both references.
    for(const [index,question] of tieBreakCases.entries()){
      for(const row of participants)pending.push({row,index,question});
    }
    async function worker(){
      while(pending.length){
        const {row,index,question}=pending.shift();
        const model=snapshot.models.find(m=>m.name===row.model);
        try{
          let answer;
          try{
            answer=await probe(model,row.providerId,token,request,[question]);
          }catch(error){
            if(!/HTTP (429|5\d\d)|fetch failed|timed? ?out|terminated|stream ended without/i.test(error.message))throw error;
            await new Promise(resolve=>setTimeout(resolve,1500));
            answer=await probe(model,row.providerId,token,request,[question]);
          }
          row.tieBreak.correct[index]=answer.correct[0];
          if(answer.tokenLimit)row.tieBreak.tokenLimitTasks.push(index+1);
          console.log('Second diagnostic '+model.name+': task '+(index+1)+' graded');
        }catch(error){
          pending.length=0;
          throw Error('Alternative evaluation failed: '+row.model+' (second diagnostic task '+(index+1)+': '+error.message+')');
        }
      }
    }
    const workers=await Promise.allSettled(Array.from({length:Math.min(3,pending.length)},worker));
    const failed=workers.find(result=>result.status==='rejected');
    if(failed)throw failed.reason;
    for(const row of participants)row.tieBreak.tokenLimitTasks.sort((a,b)=>a-b);
  }
  return evaluation;
}
function verify(run,model,providerModels){
  if(run.tieBreak&&(!Array.isArray(run.tieBreak.tokenLimitTasks)||run.tieBreak.tokenLimitTasks.some(i=>!Number.isInteger(i)||i<1||i>tieBreakCases.length||run.tieBreak.correct?.[i-1]!==false)))throw Error('Inconsistent second diagnostic token limit');
  if(run.tieBreak&&(run.tieBreak.version!==tieBreakVersion||run.tieBreak.correct?.length!==tieBreakCases.length||!run.tieBreak.correct.every(x=>typeof x==='boolean')))throw Error('Inconsistent second diagnostic');
  if(!model||run.providerId!==providerModels[model.name]||run.effort!==(executionEffort(model))||run.correct?.length!==cases.length||!run.correct.every(x=>typeof x==='boolean'))throw Error('Inconsistent role diagnostic');
}
export function applyDiagnostics(models,evaluation,generatedAt,providerModels,usePointEstimate=false){
  if(!evaluation)return;
  if(evaluation.version!==version||evaluation.capturedAt!==generatedAt||evaluation.anchors.length!==2||new Set(evaluation.anchors.map(a=>a.slug)).size!==2)throw Error('Invalid role diagnostic comparison');
  const refs=evaluation.anchors.map(run=>{
    const m=models.find(m=>m.name===run.model);verify(run,m,providerModels);
    if(m.aaModel?.slug!==run.slug||!Number.isFinite(m.aaModel.intelligenceIndex)||!roles.every(r=>m.roleScores[r]?.status==='valid'))throw Error('Unmeasured diagnostic reference');
    return m;
  });
  const anyTies=evaluation.runs.some(run=>evaluation.anchors.every(ref=>sameAnswers(run,ref)));
  if(!anyTies&&evaluation.anchors.some(ref=>ref.tieBreak))throw Error('Unexpected second diagnostic references');
  for(const run of evaluation.runs){
    const m=models.find(m=>m.name===run.model);verify(run,m,providerModels);
    if(!needsEvaluation(m))throw Error('Unexpected diagnostic target '+m.name);
    const tied=evaluation.anchors.every(ref=>sameAnswers(run,ref));
    if(!tied&&run.tieBreak)throw Error('Unexpected second diagnostic for '+m.name);
    if(tied&&(!run.tieBreak||evaluation.anchors.some(ref=>!ref.tieBreak)))throw Error('Alternative evaluation failed: '+m.name+' (the text diagnostics did not distinguish the target; second diagnostic required)');
    const questions=tied?tieBreakCases:cases;
    const target=tied?run.tieBreak:run, comparisons=evaluation.anchors.map(a=>tied?a.tieBreak:a);
    const average=(result,role)=>{
      const bits=result.correct.filter((bit,i)=>!role||questions[i][0]===role);
      return 100*bits.filter(Boolean).length/bits.length;
    };
    const differs=role=>comparisons.some(a=>a.correct.some((bit,i)=>(!role||questions[i][0]===role)&&bit!==target.correct[i]));
    if(!differs(null)&&!usePointEstimate)throw Error('Alternative evaluation failed: '+m.name+' (the text diagnostics did not distinguish the target from either reference)');
    const ids=refs.map(a=>a.aaModel.slug),sources=[{url:scriptUrl,summary:!differs(null)?'Both diagnostic rounds tied. Reference results provide a provisional estimate with a broad uncertainty range.':tied?'The first diagnostic tied. The same three routes completed a second 16-task diagnostic. Role transfer is uncertain.':'Identical short reasoning tasks run against target and two measured references. Transfer to production roles carries substantial uncertainty.',capturedAt:generatedAt.slice(0,10)}];
    const margin=40, floor=(role,observed)=>role&&!differs(role)?0:Math.max(0,Math.min(...refs.map((ref,i)=>observed(ref)-Math.max(0,average(comparisons[i],role)-average(target,role))))-margin);
    const p=m.approximation??{status:'estimated',method:tied?'matched-role-diagnostics-tiebreak-v1':'matched-role-diagnostics-v1',kind:'matched-text-diagnostics',anchors:ids,margin,scope:[],sources:[],evidenceIds:[],reviewAfter:generatedAt.slice(0,10),reason:sources[0].summary,portfolioAllowed:true};
    p.evidenceIds=[...new Set([...p.evidenceIds,...ids.map(x=>'aa:'+x)])];p.sources=[...p.sources,...sources];
    for(const role of roles){
      const current=m.roleScores[role];
      if(Number.isFinite(current?.rankingQuality))continue;
      const lo=floor(role,ref=>ref.roleScores[role].rankingQuality);
      const reference=Math.max(0,Math.min(...refs.map((ref,i)=>ref.roleScores[role].score-(usePointEstimate?Math.max(0,average(comparisons[i],role)-average(target,role)):0))));
      const coverage=current?.coverageWeight??0,measured=current?.scoreRange?.lower??0;
      const lower=measured+(1-coverage)*lo,upper=measured+(1-coverage)*100;
      m.roleScores[role]={status:'estimated',completeness:'estimated',measurementKind:'estimated',score:measured+(1-coverage)*reference,rankingQuality:lower,rankingValue:null,coverageWeight:coverage,missingComponents:current?.missingComponents??[],scoreRange:{lower,upper},observedRole:current??null,provenance:{method:p.method,anchors:ids,sources,margin,scope:role}};
      p.scope=[...new Set([...p.scope,role])];
    }
    if(!p.intelligence||!Number.isFinite(portfolioIntelligence(m)))p.intelligence={status:'estimated',method:tied?'matched-role-diagnostics-tiebreak-v1':'matched-role-diagnostics-v1',referenceVersion:refs[0].aaModel.intelligenceIndexVersion,estimate:Math.min(...refs.map(a=>a.aaModel.intelligenceIndex)),cutoffLowerBound:floor(null,ref=>ref.aaModel.intelligenceIndex),margin,anchors:ids,reason:sources[0].summary};
    m.approximation=p;m.mapping.status=m.aaModel?'partial_approximated':'approximated';
    m.modelEligibility={eligible:true,policy:'all-eight-roles-v1',missingRoles:[],reason:null};
  }
}
