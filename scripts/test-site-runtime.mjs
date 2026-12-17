import {load} from 'cheerio';

import fs from 'node:fs';

class El {
  constructor(sel){
    this.sel=sel;
    this.innerHTML='';
    this.textContent='';
    this.hidden=false;
    this.dataset={};
    this.handlers={};
    this.classList={toggle(){}};
  }
  addEventListener(type,fn){this.handlers[type]=fn}
  closest(){return null}
  trigger(type,event){this.handlers[type]?.(event)}
}

const els=new Map();
const one=s=>{if(!els.has(s))els.set(s,new El(s));return els.get(s)};
const lineupButtons=['quality','balanced','budget'].map(mode=>{const e=new El(`lineup-${mode}`);e.dataset.lineupMode=mode;return e});
const rankButtons=['quality','balanced','budget'].map(mode=>{const e=new El(`rank-${mode}`);e.dataset.mode=mode;return e});

globalThis.document={
  querySelector:one,
  querySelectorAll:(s)=>{
    if(s==='[data-lineup-mode]') return lineupButtons;
    if(s==='[data-mode]') return rankButtons;
    if(s==='#roles button') return [];
    return [];
  }
};

let rawCalls=0;
globalThis.fetch=async (url)=>{
  const u=String(url).replace(/\?v=\d+$/,'');
  if(u.startsWith('https://raw.githubusercontent.com/')){
    rawCalls++;
    throw new Error('raw GitHub deliberately unavailable in site smoke');
  }
  const rel=u.replace(/^\.\//,'');
  const p=new URL(`../site/${rel}`,import.meta.url);
  const body=fs.readFileSync(p,'utf8');
  let payload=JSON.parse(body);
  if(process.env.SELECTIVE_SNAPSHOT&&rel==='data/latest.json')payload=JSON.parse(fs.readFileSync(process.env.SELECTIVE_SNAPSHOT??new URL('../site/data/latest.json',import.meta.url),'utf8'));
  if(process.env.SELECTIVE_LINEUPS&&rel==='data/lineups.json')payload=JSON.parse(fs.readFileSync(process.env.SELECTIVE_LINEUPS,'utf8'));
  if(process.env.SELECTIVE_MISMATCH&&rel==='data/lineups.json')payload.methodologyVersion=9;
  if(rel==='data/latest.json'){
    payload.validationStatus='partial';
    payload.validationIssues=[{benchmark:'scicode',targetSlug:'fixture-model',status:'stale',reason:'fixture validation failure',lastObserved:{observedAt:'2026-09-16T12:39:00.000Z'}}];
    payload.counts={...payload.counts,partialRows:1};
  }
  return {ok:true,status:200,json:async()=>payload};
};

const isSelective=JSON.parse(fs.readFileSync(process.env.SELECTIVE_SNAPSHOT??new URL('../site/data/latest.json',import.meta.url),'utf8')).methodologyVersion>=10;
const expectedLineups=JSON.parse(fs.readFileSync(process.env.SELECTIVE_LINEUPS??new URL('../site/data/lineups.json',import.meta.url),'utf8'));
const code=fs.readFileSync(new URL('../site/app.js',import.meta.url),'utf8');
eval(code);

await new Promise(r=>setTimeout(r,25));

if(rawCalls!==0) throw new Error(`same-origin was not preferred; raw calls=${rawCalls}`);
if(process.env.SELECTIVE_MISMATCH){
  if(!one('#lineupNote').textContent.includes('do not match'))throw new Error('Mixed methodology portfolios were not rejected');
  if(one('#lineup').innerHTML)throw new Error('Mixed methodology portfolio rendered');
  console.log('ok: mismatched methodology portfolios rejected while role rankings remain available');
  process.exit(0);
}
const expectedBalanced=expectedLineups.modes.balanced.selections.architect.model;
if(!one('#lineup').innerHTML.includes(expectedBalanced)) throw new Error('default Balanced lineup did not render expected model: '+expectedBalanced);
if(one('#rows').innerHTML.length<100) throw new Error('ranking table did not render');
for(const button of lineupButtons){
  const mode=expectedLineups.modes[button.dataset.lineupMode];
  if(!mode.candidatesByRole)continue;
  one('.lineup-modes').trigger('click',{target:{closest:()=>button}});
  const counts=Object.values(mode.candidatesByRole).map(l=>l.length),minC=Math.min(...counts),maxC=Math.max(...counts);
  const expectedCoverage=minC===maxC?mode.candidateModels+' models considered for each of the 8 roles':`${minC}–${maxC} models considered per role across the 8 roles (${mode.candidateModels} unique)`;
  if(!one('#lineupNote').textContent.includes(expectedCoverage))throw Error('Missing candidate coverage for '+button.dataset.lineupMode);
}
one('.lineup-modes').trigger('click',{target:{closest:()=>lineupButtons[1]}});
if(isSelective){
  const snapshot=JSON.parse(fs.readFileSync(process.env.SELECTIVE_SNAPSHOT??new URL('../site/data/latest.json',import.meta.url),'utf8'));
  const general=snapshot.models.filter(m=>m.generationEligibility?.eligible!==false&&m.mapping?.identityStatus!=='external_verified_noncomparable');
  const complete=general.filter(m=>snapshot.roles.every(r=>Number.isFinite(m.roleScores[r.id]?.rankingQuality))&&m.modelEligibility?.eligible);
  if(!one('#catalogueCoverage').innerHTML.includes(complete.length+'/'+general.length+' active general-purpose offers'))throw new Error('Dashboard coverage does not match the general-purpose catalogue');
  if(['per-model-aa-tokens-v1','per-benchmark-aa-tokens-v2','per-benchmark-role-aa-tokens-v3'].includes(snapshot.costBasis?.id)){
    const table=load('<table>'+one('#rows').innerHTML+'</table>');
    for(const m of general.filter(m=>m.modelEligibility?.eligible)){
      const row=table('tr').toArray().find(tr=>table(tr).find('.model').text()===m.name);
      const note=table(row).children('td').eq(3).find('button').attr('aria-label')??'';
      const expected=m.taskEfficiency.tokenEvidence.estimatedBuckets.length?'Estimated token quantities':'Model and reasoning effort matched';
      if(['per-benchmark-aa-tokens-v2','per-benchmark-role-aa-tokens-v3'].includes(snapshot.costBasis.id)&&m.taskEfficiency.tokenEvidence.references.some(r=>!note.includes(r.slug)))throw Error('Missing task reference in ranked table: '+m.name);
      if(!note.startsWith(expected))throw Error('Missing cost provenance in the ranked table: '+m.name);
    }
  }
  if(snapshot.routeCoverageVersion===2){
    const first=snapshot.models.find(m=>m.modelEligibility?.eligible&&m.targetReasoningEffort==='max');
    const $=load('<table>'+one('#rows').innerHTML+'</table>');
    const labels=$('tr').toArray().map(row=>$(row).children('td').eq(1).text());
    if(first&&!labels.some(label=>label.startsWith(first.name+' Max')))throw Error('Ranking row omitted the maximum reasoning setting');
  }
  for(const m of snapshot.models.filter(m=>m.generationEligibility?.eligible===false))if(one('#rows').innerHTML.includes(`>${m.name}</span>`))throw new Error('Historical model leaked into current ranking');
  if(snapshot.models.some(m=>m.roleScores.implementer?.status==='estimated')&&(!one('#rows').innerHTML.includes('ESTIMATED')||!one('#rows').innerHTML.includes('Benchmark provenance: estimated role analogy')))throw new Error('Role approximations must retain their label and explanation');
  if(snapshot.coverageScope==='all-roles'){
    const excludedActive=snapshot.models.filter(m=>m.generationEligibility?.eligible!==false&&m.modelEligibility?.eligible===false&&m.mapping?.identityStatus!=='external_verified_noncomparable');
    if(excludedActive.length){
      if(one('#modelNotices').hidden)throw Error('Homepage notice banner must be visible when active models are excluded');
      for(const m of excludedActive){
        if(!one('#modelNotices').innerHTML.includes(m.name)||!one('#modelNotices').innerHTML.includes('stealthmodels.com/benchmarks/models/'))
          throw Error('Missing homepage stealth notice or check link for '+m.name);
      }
    }else if(!one('#modelNotices').hidden)throw Error('Homepage notice banner must stay hidden when no active models are excluded');
    const expected=snapshot.models.filter(m=>m.modelEligibility?.eligible).length;
    for(const role of snapshot.roles){
      one('#roles').trigger('click',{target:{closest:()=>({dataset:{role:role.id}})}});
      if(role.id==='code-reviewer'&&!role.externalBenchmark){
        const rows=load('<table>'+one('#rows').innerHTML+'</table>');
        for(const m of complete.filter(m=>m.aaModel?.effortEvidence||m.mapping?.routeId)){
          const row=rows('tr').toArray().find(el=>rows(el).find('.model').text()===m.name);
          const info=rows(row).find('td').eq(1).find('button').attr('data-estimate')??'';
          if(!info.includes(m.mapping.externalSource.url)||!info.includes(m.benchmarkProvenance.intelligenceIndex.sourceUrl))
            throw Error('Missing model or reasoning attribution for '+m.name);
          if(rows(row).text().includes('ESTIMATED')!==m.roleScores[role.id].inputs.some(i=>i.status!=='observed'))
            throw Error('Incorrect Code Reviewer measurement label for '+m.name);
        }
      }
      if(role.externalBenchmark==='securityReview'||role.externalBenchmark==='codeReview'){
        const rows=load('<table>'+one('#rows').innerHTML+'</table>');
        const measured=complete.filter(m=>m.roleScores[role.id].status==='valid');
        if(!one('#catalogueCoverage').innerHTML.includes(measured.length+' observed +'))throw Error('Incorrect external review offer count for '+role.id);
        for(const m of measured){
          const row=rows('tr').toArray().find(el=>rows(el).find('.model').text()===m.name);
          const info=rows(row).find('td').eq(1).find('button').attr('data-estimate')??'';
          const proof=m.benchmarkProvenance[role.externalBenchmark];
          if(!info.includes(proof.sourceUrl)||!info.includes(proof.sourceField)||rows(row).text().includes('ESTIMATED'))
            throw Error('Missing direct review attribution for '+m.name);
        }
      }
      if(role.weights?.scicode && snapshot.models.some(m=>m.modelEligibility?.eligible && m.benchmarkProvenance.scicode?.effortBasis==='assumed-route-maximum') && !one('#rows').innerHTML.includes('Maximum effort assumed'))throw Error('Missing Kaggle effort disclosure on the ranked role');
      if(role.weights?.lcr&&snapshot.models.some(m=>m.modelEligibility?.eligible&&m.benchmarkProvenance.lcr?.implementation==='Kaggle Benchmarks')&&!one('#rows').innerHTML.includes('AA-LCR v1.1'))throw Error('Missing AA-LCR evidence in role view');
      if((one('#rows').innerHTML.match(/<tr>/g)||[]).length!==expected)throw new Error('A model disappeared when switching role: '+role.id);
    }
    one('#roles').trigger('click',{target:{closest:()=>({dataset:{role:'implementer'}})}});
  }
}
const published=JSON.parse(fs.readFileSync(process.env.SELECTIVE_SNAPSHOT??new URL('../site/data/latest.json',import.meta.url),'utf8'));
if(one('#status').textContent!=='Last updated: '+(published.benchmarkDate||published.date)||code.includes('refresh-status.json'))throw Error('Show only the published benchmark date');

const before=one('#lineup').innerHTML;
const qualityButton={dataset:{lineupMode:'quality'}};
one('.lineup-modes').trigger('click',{target:{closest:()=>qualityButton}});
const after=one('#lineup').innerHTML;
if(after===before) throw new Error('lineup mode button did not change rendered lineup');
const expectedQuality=expectedLineups.modes.quality.selections.architect.model;
if(!after.includes(expectedQuality)) throw new Error('Quality lineup did not render expected model after button click: '+expectedQuality);

const rankButton={dataset:{mode:'quality'}};
one('.ranking-modes').trigger('click',{target:{closest:()=>rankButton}});
if(one('#metricHeading').textContent!=='Role Quality ↑') throw new Error('ranking mode button did not switch to Quality');
const budgetButton={dataset:{mode:'budget'}};
one('.ranking-modes').trigger('click',{target:{closest:()=>budgetButton}});
if(one('#metricHeading').textContent!=='Budget Role Score ↑') throw new Error('ranking mode button did not switch to Budget');
const budgetRows=one('#rows').innerHTML;

if(isSelective){
  eval(fs.readFileSync(new URL('../site/methodology.js',import.meta.url),'utf8'));
  await new Promise(r=>setTimeout(r,25));
  const coverage=load(one('#coverage').innerHTML);
  // Derive both totals independently from raw measurements. Counting all
  // ranked scores as observations would also credit the estimated terms.
  const data=JSON.parse(fs.readFileSync(process.env.SELECTIVE_SNAPSHOT??new URL('../site/data/latest.json',import.meta.url),'utf8'));
  const weights=data.models.filter(m=>m.modelEligibility?.eligible).flatMap(m=>data.roles.map(r=>
    Object.entries(r.weights??{[r.externalBenchmark]:1}).reduce((a,[key,w])=>a+(Number.isFinite(m.benchmarks[key])?w:0),0)));
  const measured=weights.filter(w=>Math.abs(1-w)<1e-8).length;
  const avg=(100*weights.reduce((a,w)=>a+w,0)/weights.length).toFixed(1);
  const percent=(n,total)=>(100*n/total).toFixed(1)+'%';
  if(coverage('.share').text()!==percent(measured,weights.length)||coverage('.observed').text()!==avg+'%')
    throw Error('Coverage summary disagrees with measured role inputs');
  const offers=data.models.filter(m=>m.modelEligibility?.eligible);
  for(const [index,role] of data.roles.entries()){
    const row=coverage('details[data-role="'+role.id+'"]');
    const full=offers.filter((_,i)=>Math.abs(weights[i*data.roles.length+index]-1)<1e-8).length;
    const count=selector=>parseInt(row.find('summary '+selector).text(),10);
    if(count('.measured')!==full||count('.estimated')!==offers.length-full||
        row.find('summary .percent > span').first().text()!==percent(full,offers.length))
      throw Error('Incorrect measured and estimated offer counts for '+role.id);
    for(const [key,value] of Object.entries(role.weights??{[role.externalBenchmark]:1})){
      const term=row.find('dt').filter((_,el)=>coverage(el).text()===data.benchmarks[key].label);
      if(term.next('dd').text()!==Math.round(100*value)+'%')throw Error('Incorrect weight for '+role.id+'/'+key);
    }
  }
}

console.log('ok: site renders from same-origin data with raw GitHub unavailable, and mode buttons work');
