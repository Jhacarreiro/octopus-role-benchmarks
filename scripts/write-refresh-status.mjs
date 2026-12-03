import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);
const arg=(name,fallback=null)=>{
  const i=args.indexOf(`--${name}`);
  return i>=0&&args[i+1]!=null?args[i+1]:fallback;
};
const state=arg('status');
if(!['success','partial','error'].includes(state)) throw new Error('Expected --status success|partial|error');
const attemptedAt=arg('attempted-at',new Date().toISOString());
const stage=arg('stage',null);
const runUrl=arg('run-url',null);
const logFile=arg('log-file',null);
const mode=arg('mode',null);
const message=arg('message',null);

function readLatest({committed=false}={}){
  try{
    const raw=committed
      ? execFileSync('git',['show','HEAD:data/latest.json'],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024})
      : fs.readFileSync(path.join(root,'data','latest.json'),'utf8');
    return JSON.parse(raw)
  }
  catch{return null}
}
function summarizeLog(file){
  if(!file) return null;
  try{
    const clean=fs.readFileSync(file,'utf8')
      .replace(/\u001b\[[0-9;]*m/g,'')
      .split(/\r?\n/)
      .map(s=>s.trim())
      .filter(Boolean);
    const candidates=clean.filter(s=>/^(error:|error\b|.*failed\b|.*failure\b|.*coverage\b|.*row count\b|.*quality floor\b)/i.test(s));
    const coverage=clean.find(s=>s.startsWith('Error: Incomplete active role candidates:')||s.startsWith('Error: Provider/catalogue discrepancy:')||s.startsWith('Error: Alternative evaluation failed:')||s.startsWith('Error: Kaggle SciCode collection failed:')||s.startsWith('Error: Kaggle AA-LCR collection failed:'));
    const line=(coverage||candidates.at(-1)||clean.at(-1)||'').replace(/\s+/g,' ').trim();
    return line?line.slice(0,coverage?2600:280):null;
  }catch{return null}
}

const latest=readLatest({committed:state==='error'});
const effectiveState=state==='success'&&latest?.validationStatus==='partial'?'partial':state;
const generatedAt=latest?.generatedAt??null;
const benchmarkDate=latest?.benchmarkDate??latest?.date??null;
const benchmarkGeneratedAt=latest?.benchmarkGeneratedAt??generatedAt;
const lineupInputsRefreshedAt=latest?.lineupInputsRefreshedAt??generatedAt;
const snapshotSummary=latest?{
  date:latest.date??null,
  generatedAt,
  benchmarkDate,
  benchmarkGeneratedAt,
  lineupInputsRefreshedAt
}:null;
const validatedBenchmark=latest?{
  date:benchmarkDate,
  generatedAt:benchmarkGeneratedAt
}:null;
const payload={
  schemaVersion:3,
  status:effectiveState,
  attemptedAt,
  lastSuccessfulSnapshot:validatedBenchmark,
  lastPublishedSnapshot:snapshotSummary,
  lastValidatedBenchmark:validatedBenchmark,
  mode:effectiveState==='error'?null:mode,
  message:message||(effectiveState==='partial'?(latest?.methodologyVersion>=10?'Published v10 with explicit per-role coverage gaps and labeled conservative analogies. Statistical estimators disabled.':'Published with partial validation; affected benchmark results are explicitly marked stale or unavailable.'):null),
  stage:effectiveState==='error'?stage:null,
  errorSummary:effectiveState==='error'?(summarizeLog(logFile)||'Refresh failed; see run details.'):null,
  validationIssues:latest?.validationIssues??[],
  runUrl:runUrl||null
};
const json=JSON.stringify(payload,null,2)+'\n';
for(const rel of ['data/refresh-status.json','site/data/refresh-status.json']){
  const out=path.join(root,rel);
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,json);
}
console.log(JSON.stringify(payload,null,2));
