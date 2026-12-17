import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..');
const activePath=path.join(root,'config/active-methodology.json');
if(!fs.existsSync(activePath)){console.log('ok: publication not activated');process.exit(0);}
const fixture=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-10-28-selective-inputs.json')));
// Supplement the frozen route fixture with a separately dated AA directory.
fixture.deepsecBenchAA=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-12-14-deepsecbench-aa.json')));
fixture.reviewBoards=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-12-14-review-boards.json')));
fixture.codeReviewBoards=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-12-17-code-review-boards.json')));
for(const o of fixture.observations)if(o.terminalBench41===undefined&&o.terminalBench40!=null)o.terminalBench41=o.terminalBench40;
const files=['data/catalogue-assessment.json','site/data/catalogue-assessment.json','data/latest.json',`data/${fixture.generatedAt.slice(0,10)}.json`,'site/data/latest.json','site/data/lineups.json','data/lineup-opportunities.json','site/data/octopus-routing.json','data/deployment-validation.json'];
const hash=rel=>fs.existsSync(path.join(root,rel))?crypto.createHash('sha256').update(fs.readFileSync(path.join(root,rel))).digest('hex'):null;
const before=files.map(hash),temp=fs.mkdtempSync(path.join(os.tmpdir(),'benchmark-publication-'));
try{
  for(const failure of ['global-source-failure','missing-security','missing-code-review','incomplete-review-panel','missing-intelligence','unknown-component']){
    const data=structuredClone(fixture);
    if(failure==='global-source-failure')data.observations=data.observations.map(r=>({slug:r.slug,sourceUnavailableReason:'test: unavailable'}));
    else if(failure==='unknown-component'){
      for(const row of data.observations)if(Number.isFinite(row.intelligenceIndex)){
        row.intelligenceIndexVersion='5.3';row.intelligenceIndexRevisionSource='explicit-page-title';
        row.intelligenceIndexDescription='Artificial Analysis Intelligence Index v5.3 incorporates 1 evaluations: New Test';
      }
    }
    else if(failure==='missing-security')data.deepsecBenchAA.rows=[];
    else if(failure==='missing-code-review')data.codeReviewBoards.bughunt.rows=[];
    else if(failure==='incomplete-review-panel')data.reviewBoards.cwe.rows=data.reviewBoards.cwe.rows.filter(r=>r.id!=='Hy4');
    else for(const r of data.observations)r.intelligenceIndexIsEstimated=null;
    const input=path.join(temp,failure+'.json');fs.writeFileSync(input,JSON.stringify(data));
    const result=spawnSync(process.execPath,[path.join(root,'scripts/update.mjs'),'--inputs',input],{cwd:root,encoding:'utf8',timeout:45000,maxBuffer:8e6});
    assert.notEqual(result.status,0,`${failure} must reject publication`);
    if(failure==='missing-security')assert.match(result.stderr,/No measured DeepsecBench-AA/);
    if(failure==='missing-code-review')assert.match(result.stderr,/Missing bughunt code review board/);
    if(failure==='incomplete-review-panel')assert.match(result.stderr,/Missing cwe reference Hy4/);
    if(failure==='missing-intelligence')assert.match(result.stderr,/No verified Intelligence scores/,'Explain the source evidence failure before portfolio generation');
    if(failure==='unknown-component')assert.match(result.stderr,/Unrecognized Intelligence component declaration for v5.3.*New Test/);
    assert.deepEqual(files.map(hash),before,`${failure} must preserve every current public artifact`);
  }
}finally{
  assert.equal(path.dirname(path.resolve(temp)),path.resolve(os.tmpdir()));fs.rmSync(temp,{recursive:true,force:true});
}
console.log('ok: failed source extraction and infeasible security portfolios preserve all published artifacts');
