import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'octopus-review-'));
const run=(bin,...args)=>execFileSync(bin,args,{cwd,encoding:'utf8'}).trim();
const review=()=>run(process.execPath,'scripts/write-public-weekly-review.mjs');
try{
  for(const dir of ['scripts','data','site','site/data'])fs.mkdirSync(path.join(cwd,dir));
  for(const script of ['write-refresh-status.mjs','write-public-weekly-review.mjs']){
    fs.copyFileSync(new URL(script,import.meta.url),path.join(cwd,'scripts',script));
  }
  fs.writeFileSync(path.join(cwd,'data/latest.json'),'{"date":"2026-12-03"}');
  fs.writeFileSync(path.join(cwd,'site/data/lineups.json'),'{}');
  fs.writeFileSync(path.join(cwd,'data/refresh-status.json'),'{}');
  run('git','init','-q');
  run('git','add','.');
  run('git','-c','user.name=Test','-c','user.email=test@example.org','commit','-qm','baseline');
  const log=['a','b','c'].map(slug=>'Directory at /models/'+slug+': Ambiguous Command Code route: Muse Ember 1.1');
  log.push('Error: Command Code detailed route directory unavailable');
  fs.writeFileSync(path.join(cwd,'refresh.log'),log.join('\n'));
  fs.writeFileSync(path.join(cwd,'data/latest.json'),'{"date":"2026-12-14"}');
  run(process.execPath,'scripts/write-refresh-status.mjs','--status','error','--stage','update','--log-file','refresh.log');
  const message=review();
  assert.equal(message.match(/Muse Ember 1\.1/g)?.length,1);
  assert.match(message,/Lineups não reavaliadas/);
  assert.match(message,/Última atualização válida: 2026-12-03/);
  assert.doesNotMatch(message,/2026-12-14|Snapshot|Nenhuma alteração/);
  run(process.execPath,'scripts/write-refresh-status.mjs','--status','success');
  assert.match(review(),/Nenhuma alteração efectiva nas lineups/);
  const writeRelease=(tag,pending)=>{
    const models=['Flash','Flash Fast','Flash Ultrafast'].map(name=>({
      name:'DeepSeek V4.1 '+name,aaModel:{release:'deepseek-v4-1-flash-'+tag},
      mapping:{latestCatalogResolved:true,...(pending?{pendingRelease:{slug:'deepseek-v4-1-flash-'+pending}}:{})}
    }));
    fs.writeFileSync(path.join(cwd,'data/latest.json'),JSON.stringify({date:'2027-01-05',models}));
  };
  writeRelease('1214','0105');
  const pending=review();
  assert.equal(pending.match(/saiu a 0105/g)?.length,1);
  assert.match(pending,/ainda usa a 1214/);
  run('git','add','data/latest.json','data/refresh-status.json');
  run('git','-c','user.name=Test','-c','user.email=test@example.org','commit','-qm','December release');
  writeRelease('0105');
  const updated=review();
  assert.equal(updated.match(/atualizados de 1214 para 0105/g)?.length,1);
  assert.doesNotMatch(updated,/aguardamos/);
  console.log('ok: weekly failure, lineup comparison and shared benchmark revisions');
}finally{
  fs.rmSync(cwd,{recursive:true,force:true});
}
