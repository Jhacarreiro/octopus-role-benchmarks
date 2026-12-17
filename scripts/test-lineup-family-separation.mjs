import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const lineups=JSON.parse(fs.readFileSync(new URL('../site/data/lineups.json',import.meta.url),'utf8'));
const snapshot=JSON.parse(fs.readFileSync(new URL('../site/data/latest.json',import.meta.url),'utf8'));
const vendors=new Map(snapshot.models.map(m=>[m.name,m.routeCapabilities?.vendor]));
const minimum={quality:4,balanced:5,budget:6};
assert.equal(lineups.policy.maxSeatsPerVendor,2);

function checkCompanies(selections,mode){
  const counts=new Map(),company={};
  for(const [role,pick] of Object.entries(selections)){
    const vendor=vendors.get(pick.model);
    assert.ok(vendor,mode+': missing vendor for '+pick.model);
    const key=vendor.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
    company[role]=key;
    counts.set(key,(counts.get(key)??0)+1);
    assert.ok(counts.get(key)<=2,mode+': too many seats for '+vendor);
  }
  assert.deepEqual(Object.keys(company).sort(),snapshot.roles.map(r=>r.id).sort());
  assert.ok(counts.size>=minimum[mode],mode+': too few distinct companies');
  assert.notEqual(company['code-reviewer'],company.implementer);
  assert.notEqual(company['code-reviewer'],company['implementer-heavy']);
  return counts.size;
}

for(const [mode,min] of Object.entries(minimum)){
  const lineup=lineups.modes[mode];
  assert.equal(lineup.minFamilies,min);
  assert.equal(lineup.familyCount,checkCompanies(lineup.selections,mode));
  for(const pick of Object.values(lineup.selections))assert.equal(pick.vendor,vendors.get(pick.model));
  if(lineup.postSelectionOptimization)checkCompanies(lineup.postSelectionOptimization.initialSelections,mode);
}

// Eight specialists win on quality. Cheaper offers consolidate roles into existing labs.
const roles=snapshot.roles.map(r=>r.id);
function offer(name,vendor,role,quality=80,cost=1){
  const score=r=>r===role?quality:role==='implementer-heavy'&&r==='implementer'?85:0;
  return {name,routeCapabilities:{vendor,efforts:[]},billingCategory:'premium',
    max10MonthlyUsageLimitUsd:100,max20MonthlyUsageLimitUsd:200,taskEfficiency:{commandCodeCostPerTaskUsd:cost},
    roleScores:Object.fromEntries(roles.map(r=>[r,{status:'valid',completeness:'complete',rankingQuality:score(r)}]))};
}
const models=roles.map(r=>r==='strategist'?offer('Muse Ember','Meta',r):offer('Specialist '+r,'Lab '+r,r));
// Two price tiers above the specialists are removed by the Budget filter.
models.push(offer('Pricier','Lab architect',null,0,5),offer('High','Lab architect',null,0,20),offer('Higher','Lab architect',null,0,30));
models.push(offer('Muse Spark',' META ','architect',79,.7));
models.push(offer('Same lab reviewer','Lab implementer','code-reviewer',90));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lineup-companies-'));
try{
  const file=path.join(dir,'snapshot.json'),output=path.join(dir,'lineups.json');
  function solve(){
    fs.writeFileSync(file,JSON.stringify({roles:snapshot.roles,models,methodologyVersion:10,sources:snapshot.sources}));
    execFileSync(process.execPath,[fileURLToPath(new URL('build-lineups.mjs',import.meta.url)),'--snapshot',file,'--output',output],{timeout:15000});
    return JSON.parse(fs.readFileSync(output)).modes;
  }
  const above=solve();
  assert.equal(above.quality.familyCount,8);
  for(const mode of Object.values(above))assert.equal(mode.selections['code-reviewer'].model,'Specialist code-reviewer');
  for(const mode of ['balanced','budget']){
    const lineup=above[mode];
    const initial=Object.values(lineup.postSelectionOptimization.initialSelections);
    assert.equal(new Set(initial.map(p=>models.find(m=>m.name===p.model).routeCapabilities.vendor)).size,8);
    assert.equal(lineup.selections.architect.model,'Muse Spark');
    assert.equal(lineup.familyCount,7,'Ember and Spark share one company, and seven companies are allowed');
  }
  models.push(offer('Shared researcher','Lab synthesizer','researcher',79,.7),
    offer('Shared security','Lab implementer','security-reviewer',79,.7));
  const limited=solve();
  assert.equal(limited.balanced.familyCount,5);
  assert.equal(limited.budget.familyCount,6);
  assert.equal(limited.balanced.selections['security-reviewer'].model,'Shared security');
  assert.equal(limited.budget.selections['security-reviewer'].model,'Specialist security-reviewer');
}finally{
  fs.rmSync(dir,{recursive:true,force:true});
}
console.log('ok: company minimums, seat limits and independent reviewers before and after cost exchanges');

// Exact ties on quality, cost, and vendor must prefer (latest) over dated editions.
{
  const dir2=fs.mkdtempSync(path.join(os.tmpdir(),'lineup-latest-tie-'));
  try{
    const tieModels=roles.map(r=>offer('Base '+r,'Lab '+r,r));
    tieModels.push(offer('Pricier','Lab architect',null,0,2.5),offer('High1','Lab architect',null,0,20),offer('High2','Lab architect',null,0,30));
    tieModels.push(offer('TieModel 1214','Lab architect','architect',95,0.8));
    const latestOffer=offer('TieModel (latest)','Lab architect','architect',95,0.8);
    latestOffer.mapping={latestCatalogResolved:true};
    tieModels.push(latestOffer);
    const file2=path.join(dir2,'snapshot.json'),out2=path.join(dir2,'lineups.json');
    fs.writeFileSync(file2,JSON.stringify({roles:snapshot.roles,models:tieModels,methodologyVersion:10,sources:snapshot.sources}));
    execFileSync(process.execPath,[fileURLToPath(new URL('build-lineups.mjs',import.meta.url)),'--snapshot',file2,'--output',out2],{timeout:15000});
    const res=JSON.parse(fs.readFileSync(out2)).modes;
    for(const modeId of ['quality','balanced','budget']){
      assert.equal(res[modeId].selections.architect.model,'TieModel (latest)',modeId+' must prefer (latest) on exact ties');
    }
  }finally{
    fs.rmSync(dir2,{recursive:true,force:true});
  }
}
