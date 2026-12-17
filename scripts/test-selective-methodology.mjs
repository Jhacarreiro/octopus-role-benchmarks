import {parseVercel,parseCwe} from './lib/review-boards.mjs';
import {prepareReview,reviewPercentile} from './lib/security-review.mjs';
import {prepareCodeReview} from './lib/code-review.mjs';
import {attachDeepsec,collectDeepsec} from './aa-deepsecbench.mjs';
import {parseKaggleSciCode,selectKaggleSciCode,parseKaggleLcr,selectKaggleLcr} from './lib/kaggle-scicode.mjs';
import './test-benchmark-task-cost.mjs';
import {readTaskTelemetry,repriceTask,applyModelTaskCosts} from './lib/model-task-cost.mjs';
import {planEconomics} from './lib/plan-economics.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseModelObservations,intelligenceEvidence} from './lib/aa-observations.mjs';
import {assessCatalogue,buildRoleSnapshot,normalizeObservation,validateRoleSnapshot,latestCatalogMapping} from './lib/role-scoring.mjs';
import {isolatedOutput,deepSeekAnnouncement} from './selective-update.mjs';
import {generationWindows,generationEligibility} from './lib/generation-window.mjs';
import {portfolioIntelligence,portfolioRoleQuality,independentEvidence} from './lib/role-approximations.mjs';
const root=path.resolve(import.meta.dirname,'..');
const inputs=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-10-28-selective-inputs.json')));
// Supplement the frozen route fixture with a separately dated AA directory.
inputs.deepsecBenchAA=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-12-14-deepsecbench-aa.json')));
inputs.reviewBoards=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-12-14-review-boards.json')));
inputs.codeReviewBoards=JSON.parse(fs.readFileSync(path.join(root,'methodology/fixtures/2026-12-17-code-review-boards.json')));
for(const o of inputs.observations)if(o.terminalBench41===undefined&&o.terminalBench40!=null)o.terminalBench41=o.terminalBench40;
const config=JSON.parse(fs.readFileSync(path.join(root,'config/roles-v10.json')));
const policy=JSON.parse(fs.readFileSync(path.join(root,'config/lineup-policy.json')));
// The same questions and unit prices can produce different task costs. AA's
// cache-write premium must be removed before CommandCode's rates are applied.
{
  const raw={price1mInputTokens:2,cacheHitPrice:1,price1mOutputTokens:10,
    intelligenceIndexOutputTokensPerTask:{output:10000},intelligenceIndexCostPerTask:{cost:{nonCacheInput:.04,cacheRead:.12,cacheWrite:.20,output:.10,total:.46}},
    canonicalIntelligenceIndexTokenCount:{input:220000,output:10000},intelligenceIndexCost:{nonCacheInput:.04,cacheRead:.12,cacheWrite:.20,output:.10}};
  const base=readTaskTelemetry(raw);
  assert.deepEqual(base.tokens,{nonCacheInput:20000,cacheRead:120000,cacheWrite:80000,output:10000});
  const faster={...base,tokens:{...base.tokens,output:1000}};
  const rates={inputPerM:2,cacheReadPerM:.5,cacheWritePerM:3,outputPerM:10};
  assert.equal(repriceTask(base.tokens,rates),.44);
  assert.equal(repriceTask(faster.tokens,rates),.35);
  const ownPartial=readTaskTelemetry({...raw,intelligenceIndexCost:null});
  const sample=(slug,id,taskTelemetry)=>({slug,id,release:'test-release',effort:slug==='a'?'max':'high',sourceUrl:'https://example.test/'+slug,taskTelemetry});
  const sources=new Map([['a',sample('a','1',ownPartial)],['b',sample('b','2',faster)]]);
  const m={...rates,name:'test',aaModel:sources.get('a'),billingCategory:'premium',max10MonthlyUsageLimitUsd:policy.planEconomics.premiumMonthlyUsageLimitUsd,max20MonthlyUsageLimitUsd:policy.planEconomics.premiumMonthlyUsageLimitUsd*policy.planEconomics.max20Scale,targetReasoningEffort:'max'};
  applyModelTaskCosts([m],sources,[],policy,planEconomics(policy),'2026-12-03T00:00:00Z');
  assert.equal(m.taskEfficiency.costTokenProfile.output,10000);
  assert.deepEqual(m.taskEfficiency.tokenEvidence.estimatedBuckets,['nonCacheInput','cacheRead','cacheWrite']);
  assert.equal(m.taskEfficiency.tokenEvidence.references[0].modelUuid,'2');
  assert.equal(m.taskEfficiency.costBasis,'estimated_model_task_tokens');
}
const build=(data=inputs,c=config)=>buildRoleSnapshot({...data,config:c,policy});
const snapshot=build();
validateRoleSnapshot(snapshot,config);
{
  const row={slug:'alpha-max',id:'a',release:'alpha',effort:'max',score:0};
  const source=await collectDeepsec(async()=>({ok:true,json:async()=>[
    {...row,release:{slug:'alpha'},effort:{slug:'max'}},
    {slug:'other',score:null}
  ]}));
  const observation={...row,deepsecBenchAA:1,cyberIndex:99};
  assert.equal(attachDeepsec([observation],source)[0].deepsecBenchAA,0);
  for(const field of ['slug','id','release','effort']){
    const other={...observation,[field]:'different'};
    assert.equal(attachDeepsec([other],source)[0].deepsecBenchAA,null,'Require exact '+field);
  }
  for(const rows of [[row,row],[row,{...row,slug:'alias'}],[{...row,score:1.2}]]){
    assert.throws(()=>attachDeepsec([observation],{...source,rows}),/Invalid or duplicate/);
  }
  const model=snapshot.models.find(m=>Number.isFinite(m.benchmarks.deepsecBenchAA));
  const measured=inputs.deepsecBenchAA.rows.find(r=>r.id===model.aaModel.id);
  assert.equal(model.benchmarks.deepsecBenchAA,Number((measured.score*100).toFixed(6)));
  assert.equal(model.benchmarkProvenance.deepsecBenchAA.capturedAt,inputs.deepsecBenchAA.capturedAt);
  const tainted=structuredClone(snapshot);
  tainted.models.find(m=>m.name===model.name).benchmarkProvenance.deepsecBenchAA.sourceUrl='https://example.test/composite';
  assert.throws(()=>validateRoleSnapshot(tainted,config),/Invalid DeepsecBench-AA evidence/);
}
{
  // More settings for a release cannot give it additional weight. Values
  // outside the measured interval retain their ordering, including zero.
  const refs=new Map([['alpha',[20,20]],['beta',[80]]]);
  assert.equal(reviewPercentile(20,refs),25);
  assert.equal(reviewPercentile(50,refs),50);
  assert.equal(reviewPercentile(0,refs),0);
  assert.ok(reviewPercentile(10,refs)<reviewPercentile(15,refs));

  const boards={aa:inputs.deepsecBenchAA,...inputs.reviewBoards};
  const {select}=prepareReview(boards);
  const route=(id,effort,release)=>({
    targetReasoningEffort:effort,routeCapabilities:{id,reasoning:true,efforts:[effort],sourceUrl:'https://example.test/route'},
    effortReference:release?boards.aa.rows.find(r=>r.release===release):undefined
  });
  const mimo='xiaomi/mimo-v2.6-pro',m=route(mimo,'high','mimo-v2-6-pro');
  assert.equal(select(m,mimo).record.effortBasis,'single-enabled-setting');
  const noTokens=structuredClone(boards);
  delete noTokens.aa.rows.find(r=>r.release==='mimo-v2-6-pro').reasoningTokens;
  assert.equal(prepareReview(noTokens).select(m,mimo),null);
  const alt='google/gemini-4-carbon',other=route(alt,'high');
  other.aaModel={release:'gemini-4-carbon',slug:'gemini-4-carbon',effort:'high'};
  assert.equal(select(other,alt).record.source,'vercel');
  assert.equal(select(other,alt+'-preview'),null);
  assert.equal(select({...other,aaModel:{release:'gemini-4-neon'}},alt),null);
  assert.equal(select({...other,targetReasoningEffort:'max'},alt),null);
  const ultra='deepseek/deepseek-v4.1-flash-ultrafast';
  assert.equal(select(route(ultra,'max'),ultra),null,'A rolling route alone cannot establish the 1017 review result');
  const current={id:'new-release',release:'deepseek-v4-1-flash-1214',slug:'deepseek-v4-1-flash-1214',effort:'max'};
  assert.equal(select({...route(ultra,'max'),aaModel:current},ultra),null,'Never carry a prior review score into a new release');
  const hy='tencent/hy4-preview';
  assert.equal(select(route(hy,'high'),hy).record.source,'cwe');
  const conflict=structuredClone(boards);
  conflict.vercel.rows[0].score=conflict.vercel.rows[0].score>50?0:100;
  assert.throws(()=>prepareReview(conflict),/Inconsistent DeepsecBench F2/);

  const changed=structuredClone(snapshot);
  const recorded=changed.models.find(m=>m.benchmarkProvenance.securityReview);
  recorded.benchmarkProvenance.securityReview.rawValue=0.12345;
  assert.throws(()=>validateRoleSnapshot(changed,config),/Invalid security review measurement/);
}
{
  const {panels,pairs}=prepareCodeReview(inputs.codeReviewBoards);
  assert.ok(pairs.length>=8&&panels.bughunt.size===pairs.length);
  const changed=structuredClone(snapshot);
  const recorded=changed.models.find(m=>m.benchmarkProvenance.codeReview);
  assert.ok(recorded,'Expected at least one codeReview measurement');
  recorded.benchmarkProvenance.codeReview.rawValue=99.999;
  assert.throws(()=>validateRoleSnapshot(changed,config),/Invalid code review measurement/);
}
{
  const columns=['#','Model','Score','Recall','Precision','FP','Cost','Total time','Tokens (K)','Harness'];
  const header='<thead><tr>'+columns.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead>';
  const link='<a href="/ai-gateway/models/lab/model"><span>Model <span>max</span></span><span>lab/model</span></a>';
  const cells=['1',link,'50.00','50%','50%','1','$10','1h','100','Pi'];
  const page='<table>'+header+'<tbody><tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr></tbody></table>';
  assert.equal(parseVercel(page)[0].effort,'max');
  assert.throws(()=>parseVercel(page.replace('50.00','')),/Invalid review/);
  const combined='<div id="leaderboard">Results as of December 12, 2026, on all 250 tasks, public and held-out.'+
    '<table><thead><tr><th>Pass@1</th></tr></thead><tbody><tr data-model="Sample">'+
    '<td>1</td><td>Sample</td><td>Runner</td><td data-k="p1" data-p1-all="50" data-p1-public="70">50.0%</td>'+
    '</tr></tbody></table></div><p>four rollouts on each of the 250 tasks, at high reasoning.</p>';
  const html=combined.replace('data-model="Sample"','data-model="Sample" data-p1-all="50"');
  assert.equal(parseCwe(html).rows[0].score,50);
  assert.throws(()=>parseCwe(html.replace('50.0%','70.0%')),/Conflicting/);
  assert.throws(()=>parseCwe(html.replace('250 tasks, public','100 tasks, public')),/protocol/);
}
const assessment=assessCatalogue(snapshot,inputs.offers);
assert.equal(assessment.entries.length,inputs.offers.length,'Every raw offer must have an assessment');
assert.equal(Object.values(assessment.counts).reduce((a,b)=>a+b,0),inputs.offers.length);
for(const entry of assessment.entries)if(entry.status!=='superseded')assert.equal(Object.keys(entry.roles).length,8,'Every retained offer accounts for all eight roles');
assert.equal(assessment.entries.find(e=>e.name==='Jev').status,'non-comparable');
const hy3=snapshot.models.find(m=>m.aaModel?.slug==='hy3');
assert.equal(hy3.roleScores.strategist.status,'estimated','Missing role components receive a labeled analogy');
assert.ok(Number.isFinite(hy3.roleScores.strategist.rankingValue));
assert.ok(hy3.roleScores.strategist.observedRole.missingComponents.includes('omniscience'));
assert.ok(hy3.roleScores.strategist.rankingQuality>=hy3.roleScores.strategist.observedRole.scoreRange.lower,'Completion preserves known contributions');
assert.equal(hy3.aaModel.intelligenceIndex,null,'No model Intelligence imputation');
const fugu=snapshot.models.find(m=>m.name==='Fugu Ultra');
assert.equal(fugu.aaModel,null,'Historical reference evidence cannot become the target identity');
assert.ok(config.roles.every(r=>Number.isFinite(portfolioRoleQuality(fugu,r.id))),'A reviewed launch reference can complete the target profile');

const historicalReferenceInputs=structuredClone(inputs);
for(const name of ['Claude Fable 5.1','Claude Fable 5.2'])if(!historicalReferenceInputs.offers.some(o=>o.name===name))historicalReferenceInputs.offers.push({...inputs.offers[0],name,mapping:{status:'unscored'},free:false});
const historicalReferenceSnapshot=build(historicalReferenceInputs);
assert.equal(historicalReferenceSnapshot.models.find(m=>m.aaModel?.slug==='claude-fable-5').generationEligibility.eligible,false);
assert.equal(historicalReferenceSnapshot.models.find(m=>m.name==='Fugu Ultra').modelEligibility.eligible,true,'Historical evidence can support the reviewed target without ranking its anchor');
const eligible=snapshot.models.filter(m=>m.modelEligibility.eligible);
assert.ok(eligible.length>0);
for(const model of eligible)assert.ok(snapshot.roles.every(role=>Number.isFinite(portfolioRoleQuality(model,role.id))),'An admitted model must work in every role');
const missingOmni=structuredClone(inputs);
const missingTarget=missingOmni.observations.find(r=>r.slug==='gpt-6-1-sol');
missingTarget.omniscience=null;
const completed=build(missingOmni).models.find(m=>m.aaModel?.slug===missingTarget.slug);
assert.equal(completed.aaModel.intelligenceIndex,missingTarget.intelligenceIndex,'Role completion cannot replace Intelligence');
assert.equal(completed.benchmarks.omniscience,undefined,'Profile completion does not invent measurements');
assert.equal(completed.roleScores.implementer.status,'valid','Missing factuality must not erase independently observed implementation capability');
assert.ok(snapshot.roles.every(r=>Number.isFinite(portfolioRoleQuality(completed,r.id))));
const sparse=structuredClone(inputs),sparseTarget=sparse.observations.find(r=>r.slug==='gpt-6-1-sol');
for(const spec of Object.values(config.benchmarks))sparseTarget[spec.sourceField]=null;
const rejected=build(sparse),excluded=rejected.models.find(m=>m.aaModel?.slug===sparseTarget.slug);
assert.equal(excluded.modelEligibility.eligible,false,'No evidence excludes the entire model');
assert.ok(snapshot.roles.every(r=>Number.isNaN(portfolioRoleQuality(excluded,r.id))));
assert.equal(rejected.validationIssues.filter(i=>i.targetSlug===sparseTarget.slug).length,1,'An excluded identity has exactly one issue');
const peers=hy3.approximation.profileCompletion.anchors.map(a=>snapshot.models.find(m=>m.aaModel?.slug===a.slug));
assert.ok(peers.every(m=>snapshot.roles.every(r=>m.roleScores[r.id].status==='valid')),'Only measured profiles can anchor completion');
assert.equal(independentEvidence(snapshot.models.find(m=>m.name==='Claude Sonnet 5.5'),snapshot.models.find(m=>m.name==='Gemini 4 Argon'),'implementer','code-reviewer'),true,'Unrelated estimated security roles cannot couple measured coding evidence');

const diagnosticOnly=structuredClone(inputs);for(const r of diagnosticOnly.observations){r.terminalBenchScience=null;}
assert.deepEqual(build(diagnosticOnly).models.map(m=>m.roleScores),snapshot.models.map(m=>m.roleScores),'Experimental coverage must not affect core ranks');
const withOtherEffort=inputs.observations.find(r=>r.slug==='claude-opus-5-5');
const target={...withOtherEffort,slug:'fixture-low',id:'fixture-low-id',scicode:null,name:'name with {braces}'};
const other={...withOtherEffort,slug:'fixture-high',id:'fixture-high-id',scicode:.99};
const flight=JSON.stringify([1,JSON.stringify({models:[target,other]})]);
const html=`<script>self.__next_f.push(${flight})</script>`;
assert.equal(parseModelObservations(html,'fixture-low').scicode,null,'Do not borrow an adjacent effort score');
assert.equal(parseModelObservations(html,'fixture-low').name,'name with {braces}','String braces do not end source objects');
const conflict=`<script>self.__next_f.push(${JSON.stringify([1,JSON.stringify({models:[target,{...target,scicode:.2}]})])})</script>`;
assert.throws(()=>parseModelObservations(conflict,'fixture-low'),/Conflicting AA/);
const duplicateHtml=rows=>`<script>self.__next_f.push(${JSON.stringify([1,JSON.stringify({models:rows})])})</script>`;
const breakdown={...target,briefcaseElo:null,briefcaseBreakdown:{overall:{elo:1200}}};
assert.throws(()=>parseModelObservations(duplicateHtml([breakdown,{...breakdown,briefcaseBreakdown:{overall:{elo:1400}}}]),target.slug),/Conflicting AA/,'Fallback-only duplicates must not depend on stream order');
assert.equal(parseModelObservations(duplicateHtml([breakdown,{...breakdown,briefcaseElo:1200,briefcaseBreakdown:null}]),target.slug).briefcaseElo,1200,'Equivalent supported source shapes resolve to the same observation');
assert.throws(()=>parseModelObservations(duplicateHtml([{...breakdown,briefcaseBreakdown:{overall:{elo:1200},elo:1400}}]),target.slug),/Conflicting Briefcase/);
const bound={...target,intelligenceIndexEvaluations:[{slug:'frontiercode-2-0'},{slug:'hle-diamond'}]};
assert.equal(parseModelObservations(duplicateHtml([bound,{...bound,intelligenceIndexEvaluations:[...bound.intelligenceIndexEvaluations].reverse()}]),target.slug).intelligenceIndexVersion,'5.0');
assert.throws(()=>parseModelObservations(duplicateHtml([bound,{...bound,intelligenceIndexEvaluations:[{slug:'hle-diamond'}]}]),target.slug),/Conflicting AA/,'Conflicting version bindings cannot select Intelligence eligibility by stream order');
// Current pages publish the revision explicitly and omit the retired flag.
const suite=['aa-briefcase','automationbench-aa','gdp-pdf','frontiercode-2-0','terminalbench-4-0','terminal-bench-science','critpt-v2-hard','omniscience','hle-diamond'].map(slug=>({slug,score:0}));
const modern={...target,intelligenceIndexIsEstimated:null,intelligenceIndexEvaluations:suite};
const modernHtml=(row,title='5.0.1')=>duplicateHtml([row])+`<script>self.__next_f.push(${JSON.stringify([1,JSON.stringify({name:'Artificial Analysis Intelligence Index v'+title})])})</script>`;
const modernParsed=parseModelObservations(modernHtml(modern),modern.slug);
assert.equal(modernParsed.intelligenceIndexIsEstimated,null,'Never invent a false source flag');
assert.equal(modernParsed.intelligenceIndexVersion,'5.0.1');
assert.equal(intelligenceEvidence(modernParsed),'versioned-source-complete-suite','Zero is a valid measured component');
assert.equal(intelligenceEvidence(parseModelObservations(duplicateHtml([modern]),modern.slug)),null,'Components cannot identify a grading revision');
for(const row of [{...modern,intelligenceIndexIsEstimated:true},{...modern,intelligenceIndexEvaluations:suite.slice(1)},{...modern,intelligenceIndexEvaluations:[...suite.slice(1),suite[1]]},{...modern,intelligenceIndexEvaluations:suite.map((e,i)=>i?e:{...e,score:null})}])assert.equal(intelligenceEvidence(parseModelObservations(modernHtml(row),modern.slug)),null,'Estimates and incomplete/duplicate suites remain unavailable');
assert.equal(intelligenceEvidence(parseModelObservations(modernHtml(modern,'5.1'),modern.slug)),null,'An unfamiliar revision requires its own component declaration');
assert.throws(()=>parseModelObservations(modernHtml(modern)+modernHtml(modern,'5.0'),modern.slug),/Conflicting Intelligence revisions/);
const declaration=(revision,terminal='4.1')=>'Artificial Analysis Intelligence Index v'+revision+' incorporates 9 evaluations: AA-Briefcase v1.1, AutomationBench-AA, Terminal-Bench '+terminal+', FrontierCode-AA 2.0, AA-Omniscience v1.1, GDP.pdf, HLE-Diamond, CritPt v2 (Hard Subset), and Terminal-Bench-Science 0.1';
const scalar={id:'exact',slug:'test-model',scicode:null,intelligenceIndex:42,briefcaseBreakdown:{overall:{elo:1200}},automationBenchPartialScore:.5,terminalBench40:.8,terminalBench41:0,frontierCode20:.2,omniscience:-4,gdpPdfAllPass:.7,hleDiamond:.3,critptAgenticHard:.9,terminalBenchScience:.1};
const declaredHtml=(rows,description)=>duplicateHtml(rows)+'<script>self.__next_f.push('+JSON.stringify([1,JSON.stringify({intelligenceIndexDescription:description,articles:[{title:'Announcing the Artificial Analysis Intelligence Index v4.3'}]})])+')</script>';
const scalarObservation=(row,description)=>parseModelObservations(declaredHtml([row],description),scalar.slug);
for(const [version,terminal,field] of [['5.0.2','4.1','terminalBench41'],['5.12.37','4.2','terminalBench42']]){
  const row=scalarObservation({...scalar,[field]:0},declaration(version,terminal));
  assert.equal(intelligenceEvidence(row),'versioned-source-complete-suite');
  assert.equal(row.intelligenceIndex,42);
  assert.equal(row.terminalBench40,.8,'The independently versioned role metric keeps its original score');
  if(field==='terminalBench41')assert.equal(row.terminalBench41,0,'Terminal-Bench 4.1 parses independently of 4.0');
  assert.equal(row.intelligenceIndexEvaluations.find(e=>e.sourceField===field).score,0);
}
for(const row of [{...scalar,terminalBench41:null},{...scalar,terminalBench41:33},{...scalar,intelligenceIndexIsEstimated:true},{...scalar,intelligenceIndexEvaluations:[]}]){
  assert.equal(intelligenceEvidence(scalarObservation(row,declaration('5.0.2'))),null);
}
for(const version of ['6.0','5.1.0-beta','5.0.2.1']){
  assert.equal(intelligenceEvidence(scalarObservation(scalar,declaration(version))),null);
}
for(const change of [s=>s.replace('9 evaluations','10 evaluations'),s=>s.replace('GDP.pdf','New Benchmark'),s=>s.replace('GDP.pdf','HLE-Diamond')]){
  assert.equal(intelligenceEvidence(scalarObservation(scalar,change(declaration('5.7')))),null);
}
assert.equal(intelligenceEvidence(parseModelObservations(modernHtml({...modern,intelligenceIndexEvaluations:[...suite,suite[0]]}),modern.slug)),null,'Duplicate measurements within one object cannot be deduplicated into coverage');
assert.throws(()=>parseModelObservations(declaredHtml([scalar,{...scalar,terminalBench41:.9}],declaration('5.0.2')),scalar.slug),/Conflicting AA observations/);
const currentInputs=structuredClone(inputs);
for(const r of currentInputs.observations)if(Number.isFinite(r.intelligenceIndex)){r.intelligenceIndexVersion='5.0.1';r.intelligenceIndexRevisionSource='explicit-page-title';r.intelligenceIndexIsEstimated=null;r.intelligenceIndexEvaluations=suite;}
const currentSnapshot=build(currentInputs);validateRoleSnapshot(currentSnapshot,config);
assert.equal(currentSnapshot.models.length,snapshot.models.length,'Revision migration retains the full catalogue');
assert.equal(currentSnapshot.sources.artificialAnalysis.intelligenceIndexVersion,'5.0.1');
const mixed=structuredClone(currentInputs),mixedRow=mixed.observations.find(r=>Number.isFinite(r.intelligenceIndex));mixedRow.intelligenceIndexVersion='5.0';
assert.throws(()=>build(mixed),/Mixed Intelligence versions/);
const forged=structuredClone(currentSnapshot);forged.models.find(m=>Number.isFinite(m.aaModel?.intelligenceIndex)).benchmarkProvenance.intelligenceIndex.sourceObservation.intelligenceIndexEvaluations=[];
assert.throws(()=>validateRoleSnapshot(forged,config),/Intelligence evidence/);
assert.equal(normalizeObservation(1500,config.benchmarks.briefcase),50);
assert.equal(normalizeObservation(-100,config.benchmarks.omniscience),0);
assert.equal(normalizeObservation(0,config.benchmarks.omniscience),50);
assert.throws(()=>normalizeObservation(45,config.benchmarks.terminalBench41),/Out-of-scale/);
const corrupt=structuredClone(inputs);corrupt.observations[0].terminalBench41=45;
assert.throws(()=>build(corrupt),/Out-of-scale/,'Scale corruption is an integrity failure');
const olderIndex=structuredClone(inputs);const older=olderIndex.observations.find(r=>Number.isFinite(r.intelligenceIndex));older.intelligenceIndexVersion='4.3';
assert.equal(build(olderIndex).models.find(m=>m.aaModel?.slug===older.slug).aaModel.intelligenceIndex,null,'Old Intelligence cannot enter v5 eligibility');
const estimatedIndex=structuredClone(inputs);const estimated=estimatedIndex.observations.find(r=>Number.isFinite(r.intelligenceIndex));estimated.intelligenceIndexIsEstimated=true;
assert.equal(build(estimatedIndex).models.find(m=>m.aaModel?.slug===estimated.slug).aaModel.intelligenceIndex,null,'Source estimates cannot be relabeled observed');
const incompatible=structuredClone(snapshot);incompatible.models.find(m=>m.aaModel&&m.benchmarks.briefcase!=null).benchmarkProvenance.briefcase.metricVersion='1.0';
assert.throws(()=>validateRoleSnapshot(incompatible,config),/provenance/);
assert.throws(()=>build({...inputs,observations:inputs.observations.map(r=>({slug:r.slug,sourceUnavailableReason:'offline'}))}),/Global AA/);
const isolatedFailure=structuredClone(inputs);isolatedFailure.observations[0]={slug:inputs.observations[0].slug,sourceUnavailableReason:'timeout'};
assert.ok(build(isolatedFailure).models.some(m=>m.roleScores.implementer?.status==='valid'),'One source failure must not abort independent models');
assert.equal(snapshot.models.filter(m=>m.name==='MiniMax M3.1 Flash').length,1,'Free offer supersedes paid duplicate');
assert.equal(snapshot.models.find(m=>m.name==='MiniMax M3.1 Flash').free,true);
assert.equal(snapshot.models.find(m=>m.name==='Qwen 3.8 Max Prime').aaModel,null,'Synthetic AA proxies are not observations');
assert.throws(()=>isolatedOutput(root,path.join(root,'site/data')),/outside/);
assert.throws(()=>isolatedOutput(root,null),/requires/);
const changed=structuredClone(config);changed.intelligenceEstimator.enabled=true;
assert.throws(()=>build(inputs,changed),/disabled/);

// New, unmeasured releases must advance the age window too. Scores cannot
// rescue a release outside it; Claude tiers have independent release series.
const catalog=[{name:'GPT-5.4'},{name:'GPT-6 Sol'},{name:'GPT-6.1 Terra'},{name:'GPT-6.1 Sol'},{name:'Claude Haiku 4.5'},{name:'Claude Opus 5.5'}];
const windows=generationWindows(catalog);
assert.equal(generationEligibility(catalog[0],windows).eligible,false);
assert.equal(generationEligibility(catalog[1],windows).eligible,true);
assert.equal(generationEligibility(catalog[4],windows).eligible,true);
assert.equal(generationEligibility(catalog[1],generationWindows([...catalog,{name:'GPT-6.2 Unmeasured',mapping:{status:'unscored'}}])).eligible,false);
assert.equal(generationEligibility({name:'Unversioned public model'},windows).eligible,true);
// An unmatched product tier ages out when its series gains a second successor.
const tierOffers=['GPT-6 Luna','GPT-6.1 Sol','GPT-6.2 Astra'].map(name=>({...inputs.offers[0],name}));
const tierSnapshot=build({...inputs,offers:[...inputs.offers.filter(o=>!o.name.startsWith('GPT-')), ...tierOffers],routeCoverageVersion:1});
assert.deepEqual(tierSnapshot.models.filter(m=>m.name.startsWith('GPT-')).map(m=>[m.name,m.generationEligibility.eligible]),[
  ['GPT-6 Luna',false],['GPT-6.1 Sol',true],['GPT-6.2 Astra',true]
]);
const old=snapshot.models.find(m=>m.name==='GPT-5.4');
assert.equal(old.generationEligibility.eligible,false);
assert.ok(config.roles.every(r=>['valid','estimated'].includes(old.roleScores[r.id]?.status)),'Historical models are assessed in every role where profile evidence suffices');
assert.equal(old.modelEligibility.eligible,false);
assert.equal(old.approximation?.portfolioAllowed,false,'Historical assessment cannot admit an estimated portfolio seat');
assert.ok(Object.values(old.roleScores).every(s=>s.rankingValue==null),'Historical scores cannot define active percentiles');

const prime=snapshot.models.find(m=>m.name==='Qwen 3.8 Max Prime');
assert.equal(prime.aaModel,null,'An approximation must not create an AA identity');
assert.deepEqual(prime.benchmarks,{},'No raw AA benchmark may be invented');
assert.ok(portfolioIntelligence(prime)<prime.approximation.intelligence.estimate);
assert.equal(portfolioRoleQuality(prime,'implementer'),prime.roleScores.implementer.score);
assert.ok(Number.isFinite(portfolioRoleQuality(prime,'security-reviewer')));
assert.equal(prime.roleScores['security-reviewer'].status,'estimated');
assert.equal(prime.benchmarks.securityReview,undefined,'An estimate has no measured review rank');
assert.equal(prime.benchmarks.deepsecBenchAA,undefined,'Security analogy must not invent a measured F2');
assert.equal(independentEvidence(prime,snapshot.models.find(m=>m.name==='Qwen 3.8 Max')),false,'A proxy and its anchor are not independent coding evidence');
const omni=snapshot.models.find(m=>m.name==='Qwen 3.8 Omni Flash');
assert.ok(Number.isNaN(portfolioIntelligence(omni)),'Missing anchor Intelligence cannot become zero or use the residual estimator');
const withoutApproximations=structuredClone(config);withoutApproximations.approximations.enabled=false;withoutApproximations.profileCompletion.enabled=false;
const measuredOnly=build(inputs,withoutApproximations);
for(const model of measuredOnly.models.filter(m=>m.aaModel)){
  const actual=snapshot.models.find(m=>m.name===model.name);
  assert.deepEqual(actual.benchmarks,model.benchmarks,'Analogies must preserve observed raw components');
  assert.deepEqual(actual.benchmarkProvenance,model.benchmarkProvenance,'Analogies must preserve measurement provenance');
  for(const [role,score]of Object.entries(model.roleScores))if(score.completeness==='complete')assert.equal(actual.roleScores[role].rankingQuality,score.rankingQuality,'Adding analogies must preserve complete measured scores');
}
for(const name of ['Step 3.7 Flash','Claude Haiku 4.5']){
  const hybrid=snapshot.models.find(m=>m.name===name),measured=measuredOnly.models.find(m=>m.name===name);
  assert.ok(hybrid.aaModel,'Partial measured identity must remain intact');
  assert.equal(hybrid.aaModel.intelligenceIndex,null,'Analogy Intelligence must not be stored as an AA observation');
  assert.equal(hybrid.benchmarks.terminalBench41,undefined,'Missing observed benchmark stays missing');
  assert.deepEqual(hybrid.roleScores.implementer.observedRole,measured.roleScores.implementer,'Original partial score remains recoverable');
  assert.ok(hybrid.roleScores.implementer.rankingQuality>=measured.roleScores.implementer.scoreRange.lower,'Known observed contribution cannot be erased by the haircut');
}
const completedTarget=structuredClone(inputs);completedTarget.observations.find(r=>r.slug==='step-3-7-flash').terminalBench41=.2;
completedTarget.observations.find(r=>r.slug==='step-3-7-flash').hleDiamond=.35;
completedTarget.observations.find(r=>r.slug==='step-3-7-flash').frontierCode20=.25;
assert.equal(build(completedTarget).models.find(m=>m.name==='Step 3.7 Flash').roleScores.implementer.status,'valid','A new complete observed role supersedes its analogy');
const failedPartial=structuredClone(inputs);failedPartial.observations.find(r=>r.slug==='step-3-7-flash').hle=null;
assert.equal(build(failedPartial).models.find(m=>m.name==='Step 3.7 Flash').approximation.kind,'partial-observed-profile','Insufficient recipe evidence uses the broader measured-profile policy rather than claiming the narrow recipe');
const beam=snapshot.models.find(m=>m.name==='Beam 1.0');
assert.equal(beam.aaModel.slug,'reflection-beam');
assert.equal(beam.mapping.identityStatus,'public_verified');
assert.equal(beam.roleScores.implementer.status,'valid','Verified measurements retain priority even if a different role needs completion');
assert.equal(beam.roleScores.implementer.status,'valid');
const wrongBeam=structuredClone(inputs);wrongBeam.observations.find(r=>r.slug==='reflection-beam').id='wrong-source-uuid';
assert.throws(()=>build(wrongBeam),/Unverified source identity/,'A verified catalog alias must bind the exact AA UUID');
const unavailableBeam=structuredClone(inputs);unavailableBeam.observations=unavailableBeam.observations.filter(r=>r.slug!=='reflection-beam');
assert.equal(build(unavailableBeam).models.find(m=>m.name==='Beam 1.0').approximation,undefined,'Source failures must not turn a verified identity into a proxy');
assert.ok(Number.isNaN(portfolioIntelligence(snapshot.models.find(m=>m.name==='Fugu Ultra'))),'Unverified Fugu revision cannot invent Intelligence');
assert.equal(independentEvidence(snapshot.models.find(m=>m.name==='Fugu Ultra'),snapshot.models.find(m=>m.name==='Claude Sonnet 5.5')),false,'A multi-agent worker family is not independent coding evidence');
const expired=build({...inputs,generatedAt:'2026-11-28T00:00:00.000Z'});
assert.equal(expired.models.find(m=>m.name===prime.name).approximation,undefined,'Expired evidence fails closed');
const missingAnchor=structuredClone(inputs);missingAnchor.observations=missingAnchor.observations.filter(r=>r.slug!=='qwen3-8-max');
assert.equal(build(missingAnchor).models.find(m=>m.name===prime.name).approximation,undefined,'Missing source is not another proxy opportunity');
const badEstimate=structuredClone(snapshot);badEstimate.models.find(m=>m.name===prime.name).roleScores.implementer.rankingQuality=99;
assert.throws(()=>validateRoleSnapshot(badEstimate,config),/approximation/);
const fakeRaw=structuredClone(snapshot);fakeRaw.models.find(m=>m.name===prime.name).benchmarks.terminalBench41=90;
assert.throws(()=>validateRoleSnapshot(fakeRaw,config),/approximation/);
const badSecurity=structuredClone(config);badSecurity.approximations.recipes[0].roles.push('security-reviewer');
assert.throws(()=>build(inputs,badSecurity),/evidence or role/);

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'octopus-v10-'));
try{
  const file=path.join(temp,'snapshot.json');fs.writeFileSync(file,JSON.stringify(snapshot));
  const output=path.join(temp,'lineups.json');
  const run=spawnSync(process.execPath,[path.join(root,'scripts/build-lineups.mjs'),'--snapshot',file,'--output',output],{encoding:'utf8',timeout:45000});
  assert.equal(run.status,0,run.stderr);
  const lineups=JSON.parse(fs.readFileSync(output));
  assert.equal(lineups.methodologyVersion,10);
  assert.equal(lineups.snapshotGeneratedAt,snapshot.generatedAt);
  for(const mismatch of [false,true]){
    const env={...process.env,SELECTIVE_SNAPSHOT:file,SELECTIVE_LINEUPS:output};
    if(mismatch)env.SELECTIVE_MISMATCH='1';else delete env.SELECTIVE_MISMATCH;
    const site=spawnSync(process.execPath,[path.join(root,'scripts/test-site-runtime.mjs')],{encoding:'utf8',timeout:15000,env});
    assert.equal(site.status,0,site.stderr);
  }
  for(const [modeId,mode] of Object.entries(lineups.modes)){
    assert.equal(Object.keys(mode.selections).length,8);
    for(const [role,pick]of Object.entries(mode.selections)){
      const model=snapshot.models.find(m=>m.name===pick.model);
      if(Number.isFinite(model.aaModel?.intelligenceIndex))assert.equal(model.aaModel.intelligenceIndexVersion,'5.0');
      assert.ok(['complete','estimated'].includes(model.roleScores[role].completeness));
      assert.equal(model.modelEligibility.eligible,true);
      assert.ok(snapshot.roles.every(r=>Number.isFinite(portfolioRoleQuality(model,r.id))));
    }
    assert.ok(mode.familyCount>=mode.minFamilies&&mode.familyCount<=policy.maxFamilies);
    const counts=new Map();for(const p of Object.values(mode.selections))counts.set(p.family,(counts.get(p.family)??0)+1);
    assert.ok([...counts.values()].every(n=>n<=policy.maxSeatsPerFamily));
    const security=mode.selections['security-reviewer'];
    const selected=snapshot.models.find(m=>m.name===security.model);
    const reviewerScore=selected.benchmarks.securityReview;
    if(Number.isFinite(reviewerScore)){
      assert.equal(security.source,'securityReview');
      assert.deepEqual(security.benchmarkProvenance,selected.benchmarkProvenance.securityReview);
    }else{
      assert.equal(security.source,'estimated-role-quality');
      assert.equal(security.benchmarkProvenance?.measurementKind??'unavailable','unavailable');
    }
    const codeRevSel=mode.selections['code-reviewer'];
    const selectedCodeRev=snapshot.models.find(m=>m.name===codeRevSel.model);
    if(Number.isFinite(selectedCodeRev.benchmarks.codeReview)){
      assert.equal(codeRevSel.source,'codeReview');
      assert.deepEqual(codeRevSel.benchmarkProvenance,selectedCodeRev.benchmarkProvenance.codeReview);
    }else{
      assert.equal(codeRevSel.source,'estimated-role-quality');
    }
    const picks=mode.selections;
    assert.notEqual(picks['code-reviewer'].family,picks.implementer.family);
    assert.notEqual(picks['code-reviewer'].family,picks['implementer-heavy'].family);
    assert.notEqual(picks.implementer.benchmarkIdentity,picks['implementer-heavy'].benchmarkIdentity);
    const impl=snapshot.models.find(m=>m.name===picks.implementer.model),heavy=snapshot.models.find(m=>m.name===picks['implementer-heavy'].model);
    const reviewer=snapshot.models.find(m=>m.name===picks['code-reviewer'].model);
    for(const worker of [impl,heavy])assert.ok(portfolioRoleQuality(reviewer,'code-reviewer')+1e-6>=portfolioRoleQuality(worker,'code-reviewer')+2,'Reviewer must exceed both workers on the same reviewer metric');
    assert.ok(heavy.roleScores.implementer.rankingQuality+1e-6>=impl.roleScores.implementer.rankingQuality+2,'Heavy must improve the Implementer score by two points');
    const sigma=policy.modes[modeId].priceOutlierFilter?.standardDeviations;
    if(mode.priceFilter?.byProfile){
      const expectedByProfile={};
      for(const [profileId,pf] of Object.entries(mode.priceFilter.byProfile)){
        const rankExcluded=new Set(pf.rankFilter.excluded);
        const reference=snapshot.models.filter(m=>m.modelEligibility.eligible&&!rankExcluded.has(m.name));
        const prices=reference.map(m=>Number(m.taskEfficiency.byProfile[profileId].planAdjustedCostPerTaskUsd.toFixed(6)));
        const mean=prices.reduce((sum,cost)=>sum+cost,0)/prices.length;
        const variance=prices.reduce((sum,cost)=>sum+(cost-mean)**2,0)/prices.length;
        assert.equal(pf.referenceModels,prices.length);
        const cutoff=mean+sigma*Math.sqrt(variance);
        assert.ok(Math.abs(pf.cutoffCostPerTaskUsd-cutoff)<1e-6);
        expectedByProfile[profileId]=reference.filter((_,i)=>prices[i]<=cutoff+1e-12).map(m=>m.name).sort();
      }
      for(const role of snapshot.roles){
        const expected=expectedByProfile[mode.priceFilter.byRole[role.id]];
        assert.deepEqual([...mode.candidatesByRole[role.id]].sort(),expected);
        if(mode.postSelectionOptimization)assert.equal(mode.postSelectionOptimization.consideredByRole[role.id],expected.length);
      }
    }else{
      const excluded=new Set((mode.priceFilter?.excluded??[]).map(row=>row.model));
      const expected=snapshot.models.filter(m=>m.modelEligibility.eligible&&!excluded.has(m.name)).map(m=>m.name).sort();
      if(mode.priceFilter){
        const rankExcluded=new Set(mode.priceFilter.rankFilter.excluded);
        const reference=snapshot.models.filter(m=>m.modelEligibility.eligible&&!rankExcluded.has(m.name));
        const prices=reference.map(m=>Number(m.taskEfficiency.planAdjustedCostPerTaskUsd.toFixed(6)));
        const mean=prices.reduce((sum,cost)=>sum+cost,0)/prices.length;
        const variance=prices.reduce((sum,cost)=>sum+(cost-mean)**2,0)/prices.length;
        assert.equal(mode.priceFilter.referenceModels,prices.length);
        const cutoff=mean+sigma*Math.sqrt(variance);
        assert.ok(Math.abs(mode.priceFilter.cutoffCostPerTaskUsd-cutoff)<1e-6);
        assert.deepEqual(expected,reference.filter((_,i)=>prices[i]<=cutoff+1e-12).map(m=>m.name).sort());
      }
      for(const role of snapshot.roles){
        assert.deepEqual([...mode.candidatesByRole[role.id]].sort(),expected);
        if(mode.postSelectionOptimization)assert.equal(mode.postSelectionOptimization.consideredByRole[role.id],expected.length);
      }
    }
  }
  // A deliberately strong hypothetical candidate proves that estimates can
  // actually be selected for multiple roles in the same portfolio. These values are test inputs, not published model claims.
  const stress=structuredClone(snapshot);
  for(const [i,name] of ['Hypothetical candidate A','Hypothetical candidate B'].entries()){
    const m=structuredClone(prime);m.name=name;m.free=true;m.billingCategory='free';
    m.max10MonthlyUsageLimitUsd=0;m.max20MonthlyUsageLimitUsd=0;m.max10EffectiveUsageUsd=0;m.max20EffectiveUsageUsd=0;
    delete m.taskEfficiency.byProfile;m.taskEfficiency.commandCodeCostPerTaskUsd=0;m.taskEfficiency.planAdjustedCostPerTaskUsd=0;
    m.approximation.intelligence.cutoffLowerBound=58;
    m.approximation.scope=['architect','strategist','synthesizer','researcher'];
    m.approximation.evidenceIds=['test-independent-evidence-'+i];
    m.roleScores={...m.roleScores,...Object.fromEntries(m.approximation.scope.map(role=>[role,{status:'estimated',completeness:'estimated',measurementKind:'estimated',rankingBasis:'point-estimate',score:95,rankingQuality:95,rankingValue:100,balancedQualityPercentile:100,balancedAffordabilityPercentile:100,scoreRange:{lower:40,upper:100}}]))};
    m.approximation.scope=stress.roles.map(r=>r.id);
    stress.models.push(m);
  }
  const stressFile=path.join(temp,'hypothetical.json'),stressOutput=path.join(temp,'hypothetical-lineups.json');
  fs.writeFileSync(stressFile,JSON.stringify(stress));
  const stressRun=spawnSync(process.execPath,[path.join(root,'scripts/build-lineups.mjs'),'--snapshot',stressFile,'--output',stressOutput],{encoding:'utf8',timeout:45000});
  assert.equal(stressRun.status,0,stressRun.stderr);
  for(const mode of Object.values(JSON.parse(fs.readFileSync(stressOutput)).modes)){
    const picks=Object.values(mode.selections).filter(s=>s.measurementKind==='estimated');
    assert.ok(picks.filter(p=>p.model.startsWith('Hypothetical candidate')).length>=2,'Two strong estimated seats must be able to win together');
    assert.ok(picks.every(p=>p.source==='estimated-role-quality'));
    assert.equal(picks.find(p=>p.model.startsWith('Hypothetical candidate')).intelligenceIndex,58);

  }
  // A missing general Intelligence index cannot hide a stronger role specialist.
  const qualityFirstStress=structuredClone(snapshot);
  const seed=snapshot.models.find(m=>Number.isFinite(m.aaModel?.intelligenceIndex)&&snapshot.roles.every(r=>m.roleScores[r.id]?.status==='valid'));
  for(const [name,iq,quality,cost,weighted]of [['Low Intelligence quality specialist',1,99,.01,0],['Free weaker quality specialist',1,90,0,100],['Unknown Intelligence specialist',null,100,0,100]]){
    const m=structuredClone(seed);m.name=name;delete m.approximation;
    m.aaModel.slug=name;m.aaModel.intelligenceIndex=iq;m.aaModel.intelligenceIndexVersion=iq===null?null:'5.0';
    m.benchmarkProvenance.intelligenceIndex={status:iq===null?'unavailable':'observed'};
    m.free=cost===0;m.billingCategory=cost===0?'free':'standard';m.max10MonthlyUsageLimitUsd=cost===0?0:150;m.max20MonthlyUsageLimitUsd=cost===0?0:300;m.max10EffectiveUsageUsd=m.max10MonthlyUsageLimitUsd;m.max20EffectiveUsageUsd=m.max20MonthlyUsageLimitUsd;delete m.taskEfficiency.byProfile;m.taskEfficiency.commandCodeCostPerTaskUsd=cost;m.taskEfficiency.planAdjustedCostPerTaskUsd=cost/1.5;
    for(const role of snapshot.roles){const q=role.id==='architect'?quality:0;m.roleScores[role.id]={status:'valid',completeness:'complete',rankingQuality:q,rankingValue:weighted,balancedQualityPercentile:weighted,balancedAffordabilityPercentile:weighted,scoreRange:{lower:q,upper:q}};}
    qualityFirstStress.models.push(m);
  }
  const lowFile=path.join(temp,'quality-first.json'),lowOutput=path.join(temp,'quality-first-lineups.json');
  fs.writeFileSync(lowFile,JSON.stringify(qualityFirstStress));
  const lowRun=spawnSync(process.execPath,[path.join(root,'scripts/build-lineups.mjs'),'--snapshot',lowFile,'--output',lowOutput],{encoding:'utf8',timeout:45000});
  assert.equal(lowRun.status,0,lowRun.stderr);
  const lowModes=JSON.parse(fs.readFileSync(lowOutput)).modes;
  for(const mode of Object.values(lowModes)){
    assert.equal(mode.intelligenceThreshold,0);
    const initial=mode.postSelectionOptimization?.initialSelections??mode.selections;
    assert.equal(initial.architect.model,'Unknown Intelligence specialist');
    assert.equal(mode.selections.architect.intelligenceIndex,null);
    for(const candidates of Object.values(mode.candidatesByRole)){
      assert.ok(candidates.includes('Unknown Intelligence specialist'));
      assert.ok(candidates.includes('Low Intelligence quality specialist'));
    }
  }
}finally{assert.equal(path.dirname(path.resolve(temp)),path.resolve(os.tmpdir()));fs.rmSync(temp,{recursive:true,force:true});}
console.log('ok: complete model profiles, versions, scales, identity, disabled estimators, free offers, isolated output and portfolio eligibility');

// Use real model-page parsing. No current year is implied by the suffix.
{
  const base='deepseek-v4-1-flash';
  const page=(tag,releaseDate,extra={})=>{
    const slug=base+'-'+tag;
    const row={id:slug,slug,name:slug,release:{slug},releaseDate,effort:{slug:'max'},intelligenceIndex:null,scicode:0.5,gdpPdfAllPass:0.5,...extra};
    return [slug,[parseModelObservations(duplicateHtml([row]),slug)]];
  };
  const pages=new Map([
    page('0105','2027-01-05'),page('1214','2026-12-14'),page('1017','2026-10-17'),
    page('1231','2025-12-31'),page('0106','2027-01-06',{effort:{slug:'high'}}),
    page('0107','2027-01-07',{scicode:null,gdpPdfAllPass:null,hle:0.6,terminalBenchScience:0.5}),page('0108','2027-01-09'),
    page('0109-max','2027-01-09'),page('0230','2027-02-30'),page('0110',null)
  ]);
  const other='deepseek-v4-2-flash-0111';
  pages.set(other,[{...pages.get(base+'-0105')[0],slug:other,release:other,releaseDate:'2027-01-11'}]);
  for(const name of ['DeepSeek V4.1 Flash (latest)','DeepSeek V4.1 Flash Fast (latest)','DeepSeek V4.1 Flash Ultrafast']){
    const offer={name,routeCapabilities:{id:name,reasoning:true,efforts:['high','max']}};
    const pick=day=>latestCatalogMapping(offer,pages,config,day).slug;
    assert.equal(pick('2026-11-30'),base+'-1017');
    assert.equal(pick('2027-01-04'),base+'-1214');
    assert.equal(pick('2027-01-05'),base+'-1214');
    assert.equal(pick('2027-01-06'),base+'-0105');
    assert.equal(pick('2027-03-01'),base+'-0105');
    assert.throws(()=>latestCatalogMapping(offer,new Map(),config,'2027-01-05'),/No dated AA measurement/);
  }
  const basePages=new Map([
    [base,[{...pages.get(base+'-1017')[0],slug:base,release:base,releaseDate:'2026-12-14'}]],
    page('1017','2026-10-17')
  ]);
  const baseOffer={name:'DeepSeek V4.1 Flash (latest)',routeCapabilities:{id:'DeepSeek V4.1 Flash (latest)',reasoning:true,efforts:['high','max']}};
  assert.equal(latestCatalogMapping(baseOffer,basePages,config,'2026-12-15').slug,base);
  assert.equal(latestCatalogMapping(baseOffer,basePages,config,'2026-12-14').slug,base+'-1017');
  assert.equal(latestCatalogMapping({name:'DeepSeek V4 Pro (latest)'},pages,config,'2027-01-05'),null);
  const notes=['## Date: 2027-01-05','### DeepSeek-V4.1-Flash-0105 Update','Compared with DeepSeek-V4.1-Flash-1214',
               '## Date: 2026-12-14','### DeepSeek-V4.1-Flash-1214 Update'].join('\n');
  const get=async()=>new Response(notes);
  assert.equal((await deepSeekAnnouncement('2027-01-04',get)).slug,base+'-1214');
  assert.equal((await deepSeekAnnouncement('2027-01-05',get)).slug,base+'-0105');
  assert.equal(await deepSeekAnnouncement('2027-01-05',async()=>new Response('Unknown format')),null);
}

// Exercise the uncovered-model path with a real scoring fixture and an
// injected transport. Both references and target must receive identical tasks.
{
  const {selectRouteObservation,maximumEffort,effortReference,executionEffort,singleSettingEvidence}=await import('./lib/route-evidence.mjs');
  // A reasoning-capable route can also be evaluated with reasoning off.
  const flash={id:'xiaomi/mimo-v2.6-flash',reasoning:true,efforts:['off','high']};
  const aa={id:'measured',slug:'mimo-v2-6-flash',release:'mimo-v2-6-flash',effort:null};
  const usage={...aa,reasoning:true,counts:{omniscience:{reasoning:500}}};
  const proof=(record,route=flash)=>singleSettingEvidence(route,route.id,aa,record);
  assert.equal(proof(usage)?.effort,'high');
  assert.equal(proof({...usage,counts:{omniscience:{reasoning:0}}}),null);
  assert.equal(proof({...usage,reasoning:false}),null);
  assert.equal(proof({...usage,id:'other-mode'}),null);
  assert.equal(proof(usage,{...flash,efforts:['off','high','max']}),null);
  assert.equal(proof(usage,{...flash,id:'xiaomi/mimo-v2.6-pro'}),null);
  assert.equal(singleSettingEvidence(flash,'unverified',aa,usage),null);
  assert.equal(singleSettingEvidence(flash,flash.id,{...aa,effort:'low'},usage),null);

  const measured=snapshot.models.filter(m=>Number.isFinite(m.aaModel?.intelligenceIndex)&&config.roles.every(r=>m.roleScores[r.id]?.status==='valid'));
  const refs=[measured[0],measured.find(m=>m.aaModel.slug!==measured[0].aaModel.slug)];
  const offers=refs.map(m=>({...structuredClone(inputs.offers.find(o=>o.name===m.name)),routeCapabilities:{id:m.name,efforts:[],reasoning:true}}));
  offers.push({...offers[0],name:'Uncovered stealth model',routeCapabilities:{id:'stealth/uncovered:free',efforts:[],reasoning:true},mapping:{status:'unscored'}});
  const fixture={...inputs,offers,rawOfferCount:offers.length,providerModels:Object.fromEntries(offers.map(o=>[o.name,o.routeCapabilities.id])),routeCoverageVersion:1};
  const uncoveredSnap=build(fixture);
  validateRoleSnapshot(uncoveredSnap,config);
  assert.equal(uncoveredSnap.models.find(m=>m.name==='Uncovered stealth model').modelEligibility.eligible,false);
  const exactOffers=offers.slice(0,2).map(o=>({...structuredClone(o),targetReasoningEffort:null}));
  const wrongMode=build({...fixture,offers:exactOffers,rawOfferCount:2,routeCoverageVersion:2});
  validateRoleSnapshot(wrongMode,config);
  const first=wrongMode.models[0];
  first.routeCapabilities.efforts=['low','max'];
  first.targetReasoningEffort='max';
  first.aaModel.effort='low';
  assert.throws(()=>validateRoleSnapshot(wrongMode,config),/Maximum reasoning effort mismatch/);
  const beamContrib=snapshot.models.find(m=>m.name==='Beam 1.0 Contributor');
  if(beamContrib)assert.equal(beamContrib.aaModel?.slug,'reflection-beam');
  const dsBoards=structuredClone(inputs.codeReviewBoards);
  const {select:dsSelect}=prepareCodeReview(dsBoards);
  const dsRolling=dsSelect({name:'DeepSeek V4.1 Flash (latest)',aaModel:{release:'deepseek-v4-1-flash-1017'},mapping:{latestCatalogResolved:true}});
  assert.equal(dsRolling.record.components[0].publishedId,'DeepSeek V4.1 Flash 1214');
  const source={...inputs.observations.find(o=>o.slug===refs[0].aaModel.slug),release:'fixture',effort:'max'};
  const low={...source,slug:'fixture-low',effort:'low'};
  assert.equal(selectRouteObservation(source,[source,low],{reasoning:true,efforts:['low']})?.slug,low.slug);
  const maxMissing={...source,intelligenceIndex:null};
  const route={reasoning:true,efforts:['max','low','high']};
  assert.equal(maximumEffort(route),'max');
  assert.equal(selectRouteObservation(low,[low,maxMissing],route),maxMissing,'Keep measured Max components even when only Low has a composite');
  assert.equal(selectRouteObservation(low,[low],route),null,'No lower effort may be reported as a target observation');
  assert.equal(effortReference(low,[low],route),low);
  assert.equal(executionEffort({targetReasoningEffort:'max',routeCapabilities:route,aaModel:null}),'max');
  assert.throws(()=>maximumEffort({id:'new',efforts:['new-effort','low']}),/Unrecognized reasoning/);

  assert.equal(selectRouteObservation(source,[source],{reasoning:true,efforts:['low']}),null);
  assert.equal(selectRouteObservation({...source,deprecated:true},[source],{reasoning:true,efforts:['max']})?.slug,source.slug);
}

{
// Exercise the live parser and selection path with deliberately different scores per task and setting.
const capturedAt=inputs.generatedAt;
const taskPath='/benchmarks/open-benchmarks/scicode-subproblem-with-background/versions/1';
function kaggleRow(slug,name,value){
  const task={benchmarkTaskSlug:taskPath,taskVersion:3,displayType:'PERCENTAGES',
    result:{evaluationDate:capturedAt,numericResult:{value,confidenceInterval:0.05}}};
  return {candidateClass:'BENCHMARK_CANDIDATE_CLASS_MODEL_VERSION',modelVersionSlug:slug,modelVersionName:name,
    taskResults:[{...task,benchmarkTaskSlug:taskPath.replace('subproblem','main'),result:{...task.result,numericResult:{value:.99}}},task]};
}
const routeData=structuredClone(inputs);
const routed=routeData.offers.find(o=>o.name==='GPT-6.1 Sol');
const routeId='gpt-6.1-sol';
routed.routeCapabilities={id:routeId,efforts:['high','max'],reasoning:true};
routed.targetReasoningEffort='max';
routeData.providerModels={...routeData.providerModels,[routed.name]:routeId};
const unknown=kaggleRow(routeId,routed.name,.58),maximum=kaggleRow(routeId+'-max',routed.name+' (Max)',0);
const lower=kaggleRow(routeId+'-high',routed.name+' (High)',.89);
const board=(...rows)=>parseKaggleSciCode({rows},capturedAt);
const pick=(...rows)=>selectKaggleSciCode(routed,board(...rows),routeId);
assert.equal(pick(lower),null);
assert.equal(pick(unknown,unknown),null);
assert.equal(pick(kaggleRow(routeId+'-preview',routed.name,.99)),null);
assert.equal(pick(lower,unknown).effortBasis,'assumed-route-maximum');
assert.equal(pick(unknown,maximum,lower).rawValue,0);
assert.equal(pick(unknown,maximum).effortBasis,'declared');
assert.equal(selectKaggleSciCode({...routed,targetReasoningEffort:null},board(unknown),routeId).effortBasis,'fixed-route');
assert.throws(()=>board({...unknown,taskResults:[unknown.taskResults[0]]}),/Empty/);
routeData.kaggleSciCode=board(unknown);
const source=routeData.observations.find(row=>row.slug===routed.mapping.slug);
source.scicode=0;
assert.equal(build(routeData).models.find(m=>m.name===routed.name).benchmarkProvenance.scicode.implementation,'Artificial Analysis');
source.scicode=null;
const lcrRow={...unknown,taskResults:[{benchmarkTaskName:'(Overall)',taskVersion:1,displayType:'PERCENTAGES',result:{numericResult:{value:.856},evaluationDate:capturedAt}},
  ...Array.from({length:100},(_,i)=>({benchmarkTaskName:'aa-lcr/task-'+String(i+1).padStart(3,'0'),taskVersion:7,displayType:'PERCENTAGES',result:{numericResult:{value:i===0?0:1}}}))]};
const lcrBoard=parseKaggleLcr({rows:[lcrRow]},capturedAt);
assert.equal(selectKaggleLcr(routed,lcrBoard,routeId).rawValue,.856);
const lcrOverallScoreRow={...lcrRow,taskResults:lcrRow.taskResults.map(t=>t.benchmarkTaskName==='(Overall)'?{...t,benchmarkTaskName:'Overall Score'}:t)};
assert.deepEqual(parseKaggleLcr({rows:[lcrOverallScoreRow]},capturedAt),lcrBoard);
const partialRow={...lcrRow,modelVersionName:'Partial',modelVersionSlug:'partial',taskResults:lcrRow.taskResults.slice(0,-1)};
assert.deepEqual(parseKaggleLcr({rows:[partialRow,lcrRow]},capturedAt),lcrBoard,'An incomplete third-party run cannot hide a valid measurement');
const configured={...lcrRow,candidateClass:'BENCHMARK_CANDIDATE_CLASS_MODEL_VERSION_CONFIG',modelVersionConfigName:routed.name+' High Reasoning',modelVersionConfigSlug:routeId+'-high-reasoning'};
assert.equal(selectKaggleLcr(routed,parseKaggleLcr({rows:[configured]},capturedAt),routeId),null);
routeData.kaggleLcr=lcrBoard;
source.lcr=0;
assert.equal(build(routeData).models.find(m=>m.name===routed.name).benchmarks.lcr,0);
source.lcr=null;
const supplemented=build(routeData), scored=supplemented.models.find(m=>m.name===routed.name);
assert.equal(scored.benchmarks.scicode,58);
assert.equal(scored.benchmarks.lcr,85.6);
assert.equal(scored.roleScores.synthesizer.status,'valid');
assert.equal(scored.benchmarkProvenance.scicode.primaryObservation.rawValue,null);
validateRoleSnapshot(supplemented,config);
const tampered=structuredClone(supplemented);
tampered.models.find(m=>m.name===routed.name).benchmarkProvenance.scicode.effortBasis='declared';
assert.throws(()=>validateRoleSnapshot(tampered,config),/Kaggle/);
const external=routeData.offers.find(o=>o.name==='Fugu Ultra');
external.routeCapabilities={id:'fugu-ultra',efforts:[],reasoning:true};
routeData.providerModels[external.name]='sakana/fugu-ultra';
routeData.kaggleSciCode=board(unknown,kaggleRow('fugu-ultra',external.name,.42));
const mixed=build(routeData), mixedTarget=mixed.models.find(m=>m.name===external.name);
assert.equal(mixedTarget.aaModel,null);
assert.equal(mixedTarget.benchmarks.scicode,42);
const sciConfig=structuredClone(config);
const crRole=sciConfig.roles.find(r=>r.id==='code-reviewer');
delete sciConfig.benchmarks.codeReview;
delete crRole.externalBenchmark;
crRole.weights={terminalBench40:0.35,scicode:0.3,lcr:0.2,omniscience:0.15};
const mixedSci=build(routeData,sciConfig), mixedSciTarget=mixedSci.models.find(m=>m.name===external.name);
assert.ok(mixedSciTarget.roleScores['code-reviewer'].provenance.observedComponents.includes('scicode'));
validateRoleSnapshot(mixed,config);
}

import {applyModelProfiles} from './lib/model-profile.mjs';
import {applyRoleRanking} from './lib/role-approximations.mjs';
// Raising the weakest donor must move the lower bound without moving the median.
{
  const roles=[{id:'sample',weights:{briefcase:.25,lcr:.25,hleDiamond:.5}}];
  const sample={roles,benchmarks:{briefcase:{},lcr:{},hleDiamond:{}},
    profileCompletion:{...config.profileCompletion,margin:25,medianBenchmarks:['hleDiamond']}};
  function estimate(values){
    const target={aaModel:{slug:'target'},mapping:{},benchmarks:{briefcase:40,lcr:60,hle:99},roleScores:{}};
    const donors=values.map((hleDiamond,i)=>({
      aaModel:{slug:'peer-'+i},mapping:{},benchmarkProvenance:{briefcase:{sourceUrl:'https://example.org/'+i}},
      benchmarks:{briefcase:40,lcr:60,hleDiamond},roleScores:{sample:{status:'valid',rankingQuality:25+.5*hleDiamond,score:25+.5*hleDiamond}}
    }));
    applyModelProfiles([target,...donors],sample,'2026-12-14T00:00:00Z');
    applyRoleRanking([target],{roleRanking:'point-estimate'},roles,donors,true);
    return target.roleScores.sample;
  }
  const low=estimate([90,30,60]),higher=estimate([90,50,60]);
  assert.equal(low.rankingQuality,55);
  assert.equal(higher.rankingQuality,55);
  assert.deepEqual(low.uncertainty,{estimatedWeight:.5,downsidePoints:27.5,appliedPenalty:0});
  assert.equal(higher.uncertainty.downsidePoints,17.5);
  assert.equal(estimate([90,30]).rankingQuality,40);
}
