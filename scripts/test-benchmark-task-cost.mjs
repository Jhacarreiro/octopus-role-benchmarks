import assert from 'node:assert/strict';
import {taskQuantities,taskSuite,operationalSuite,taskBasis,applyBenchmarkTaskCosts,validateBenchmarkTaskCost} from './lib/benchmark-task-cost.mjs';

const sample={input:100,answer:15,reasoning:5,cacheableInput:80};
assert.deepEqual(taskQuantities({cacheHitRate:0.75,counts:{test:sample}},'test'),{output:20,nonCacheInput:0,cacheRead:60,cacheWrite:40});
assert.deepEqual(taskQuantities({cacheHitRate:null,counts:{test:sample}},'test'),{output:20,nonCacheInput:0});
assert.deepEqual(taskQuantities({cacheHitRate:null,counts:{test:{...sample,cacheableInput:null}}},'test'),{output:20,nonCacheInput:100,cacheRead:0,cacheWrite:0});
assert.equal(taskQuantities({cacheHitRate:null,counts:{test:{...sample,cacheableInput:0}}},'test').cacheWrite,100);
const counts=Object.fromEntries(taskSuite.map(t=>[t.key,sample]));
const ref=(slug,effort,reasoning,counts)=>({id:slug,slug,name:slug,release:'alpha',effort,reasoning,counts,cacheHitRate:1});
const low=ref('alpha-low','low',true,counts);
const off=ref('alpha-off','off',false,counts);
const high=ref('alpha-max','max',true,{briefcase:{...sample,input:200,answer:35}});
high.cacheHitRate=null;
const chart={rows:[off,low,high],capturedAt:'2026-01-03T00:00:00Z',sourceUrl:'https://artificialanalysis.ai'};
const observedOutput=taskSuite.reduce((n,t)=>n+20*t.percent/100/t.tasks,0);
const sources=new Map([[low.slug,{...low,taskTelemetry:{tokens:{output:observedOutput}}}]]);
const model={name:'Alpha',routeCapabilities:{reasoning:true,efforts:['max','low']},targetReasoningEffort:'max',
  aaModel:high,inputPerM:1,outputPerM:2,cacheReadPerM:0.2,cacheWritePerM:1,billingCategory:'standard',max10MonthlyUsageLimitUsd:100,max20MonthlyUsageLimitUsd:200};
const economics={monthlyPriceUsd:100,standardMonthlyUsageLimitUsd:100,premiumMonthlyUsageLimitUsd:100,max20Scale:2};
const basis=applyBenchmarkTaskCosts([model],sources,chart,{},economics);
const e=model.taskEfficiency.tokenEvidence;
assert.equal(e.tests.briefcase.tokens.output,40);
assert.equal(e.observedPercent.output,18.75);
assert.deepEqual(e.tests.briefcase.parts.find(p=>p.kind==='observed').buckets,['nonCacheInput','output']);
assert.equal(e.tests.briefcase.tokens.cacheRead,80);
assert.deepEqual(e.references.map(r=>r.slug),[low.slug]);
assert.throws(()=>applyBenchmarkTaskCosts([model],new Map([[low.slug,{...low,taskTelemetry:{tokens:{output:observedOutput*2}}}]]),chart,{},economics),/weights disagree/);
assert.ok(operationalSuite.every(t=>t.key!=='terminalBenchScience'));
assert.equal(e.tests.terminalBenchScience,undefined);
assert.equal(Object.keys(model.taskEfficiency.byProfile).length,3);
assert.ok(model.taskEfficiency.byProfile.coding.commandCodeCostPerTaskUsd>0);
validateBenchmarkTaskCost(model,{...basis,id:taskBasis,capturedAt:chart.capturedAt,economics});
e.tests.briefcase.parts.find(p=>p.kind!=='observed').slugs=[off.slug];
assert.throws(()=>validateBenchmarkTaskCost(model,{...basis,id:taskBasis,capturedAt:chart.capturedAt,economics}),/Invalid benchmark task cost/);

import {joinEvaluations} from './lib/aa-task-chart.mjs';
{
  const row={id:'a',slug:'a',tokenCounts:{inputTokens:10,answerTokens:3,reasoningTokens:4,outputTokens:7},
    evalCacheTokens:{nonCacheInput:0,cacheRead:7.25,cacheWrite:2.75}};
  const join=rows=>joinEvaluations([{key:'test',slug:'sample',rows}]);
  const [measured,partial]=join([row,{...row,id:'b',slug:'b',evalCacheTokens:null}]);
  assert.deepEqual(taskQuantities(measured,'test'),{output:7,nonCacheInput:0,cacheRead:7.25,cacheWrite:2.75});
  assert.deepEqual(taskQuantities(partial,'test'),{output:7});
  assert.throws(()=>join([{...row,evalCacheTokens:{...row.evalCacheTokens,cacheWrite:3}}]),/Invalid AA input split/);
  assert.throws(()=>join([row,row]),/identity/);
}
