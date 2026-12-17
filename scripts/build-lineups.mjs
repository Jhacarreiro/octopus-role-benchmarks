import {vendorKey,withinVendorLimit} from './lib/provider-catalogue.mjs';
import {executionEffort} from './lib/route-evidence.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {portfolioIntelligence,portfolioRoleQuality,approximationSeats,independentEvidence,workerComparisonQuality,reviewerQualityPasses} from './lib/role-approximations.mjs';
import { isLatestGenerationModel, isLatestGenerationOrBeatsLatest, modelFamily } from './lib/model-family.mjs';
import { planEconomics, billingCategory as validatedBillingCategory, planAdjustedTaskCost, monthlyUtilization as planMonthlyUtilization } from './lib/plan-economics.mjs';
import {filterPortfolioPrices} from './lib/portfolio-price-filter.mjs';
import {optimizePostSelectionCost} from './lib/post-selection-cost.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const check=process.argv.includes('--check');
const option=name=>{const i=process.argv.indexOf(name);return i<0?null:process.argv[i+1]};
const snapshotPath=option('--snapshot');
const outputPath=option('--output');
if(snapshotPath&&!outputPath)throw new Error('--snapshot requires --output for an isolated comparison');
const latest=JSON.parse(fs.readFileSync(snapshotPath??path.join(root,'data','latest.json'),'utf8'));
const policy=JSON.parse(fs.readFileSync(path.join(root,'config','lineup-policy.json'),'utf8'));
const roles=latest.roles.map(r=>r.id);
const EPS=1e-12;

function fail(msg){throw new Error(`lineup policy: ${msg}`)}
function round(n,d=6){const p=10**d;return Math.round((n+Number.EPSILON)*p)/p}
function benchmarkIdentity(m){return m.aaModel?.slug?`aa:${m.aaModel.slug}`:`model:${m.name}`}
const intelligence=portfolioIntelligence;
const preferLatest=policy.preferLatestOnTie===true;
function isLatestOffer(m){return Boolean(m?.mapping?.latestCatalogResolved||/\(latest\)\s*$/i.test(m?.name??''))}
function latestOrder(a,b){return preferLatest?Number(isLatestOffer(b))-Number(isLatestOffer(a)):0}
function roleProfileId(role){return latest.costBasis?.roleProfileByRole?.[role]??null}
function creditBurn(m,role=null){
  const profile=role?roleProfileId(role):null;
  const v=profile?m?.taskEfficiency?.byProfile?.[profile]?.commandCodeCostPerTaskUsd:null;
  return Number.isFinite(v)?v:Number(m?.taskEfficiency?.commandCodeCostPerTaskUsd);
}
const roleQuality=portfolioRoleQuality;
const estimatedLimit=latest.approximationPolicy?.enabled?(latest.approximationPolicy.maxSeatsPerPortfolio??roles.length):0;
if(latest.methodologyVersion>=10&&(!Number.isInteger(estimatedLimit)||estimatedLimit<0||estimatedLimit>roles.length))fail('Invalid approximation seat limit');
const withinSeatLimits=assign=>approximationSeats(assign)<=estimatedLimit&&withinVendorLimit(assign,vendorLimit);
function stateKey(counts,assign){
  const vendors=vendorLimit?[...assign.values()].map(vendorKey).sort():[];
  return JSON.stringify([counts,estimatedLimit?approximationSeats(assign):0,vendors]);
}
const implementerUpper=m=>workerComparisonQuality(m,'implementer');
function roleBalanced(m,role){const n=m.roleScores?.[role]?.rankingValue;return Number.isFinite(n)?n:NaN}
function roleBudget(m,role){const s=m.roleScores?.[role];return Number.isFinite(s?.balancedQualityPercentile)&&Number.isFinite(s?.balancedAffordabilityPercentile)?0.4*s.balancedQualityPercentile+0.6*s.balancedAffordabilityPercentile:NaN}
// All live lineup constraints group models by company. Only archived comparisons can lack vendor data.
function familyOf(m){return archivedWithoutVendors?modelFamily(m,policy):vendorKey(m)}
function minimumFamilies(mode){return Number(mode.minFamilies??policy.minFamilies??1)}
function familyCount(models){return new Set(models.map(familyOf).filter(Boolean)).size}
function signature(assign){return roles.map(r=>`${r}:${assign.get(r)?.name||''}`).join('|')}

const placementPriority=policy.premiumPlacement?.rolePriority??[];
const placementRank=new Map(placementPriority.map((role,index)=>[role,placementPriority.length-index]));
function placementStats(assign){
  let inversionCost=0,inversionCount=0;
  const entries=[...assign.entries()].filter(([role,m])=>placementRank.has(role)&&m&&Number.isFinite(planAdjustedCost(m)));
  for(const [higherRole,higherModel] of entries){
    for(const [lowerRole,lowerModel] of entries){
      if((placementRank.get(higherRole)??0)<=(placementRank.get(lowerRole)??0))continue;
      const higherCost=planAdjustedCost(higherModel,higherRole),lowerCost=planAdjustedCost(lowerModel,lowerRole);
      if(lowerCost>higherCost+EPS){inversionCost+=lowerCost-higherCost;inversionCount++;}
    }
  }
  return {placementInversionCost:inversionCost,placementInversionCount:inversionCount};
}
function betterPlacement(a,b){
  if(!b)return true;
  if(Math.abs(a.placementInversionCost-b.placementInversionCost)>EPS)return a.placementInversionCost<b.placementInversionCost;
  if(a.placementInversionCount!==b.placementInversionCount)return a.placementInversionCount<b.placementInversionCount;
  if(Math.abs(a.totalQuality-b.totalQuality)>EPS)return a.totalQuality>b.totalQuality;
  if(preferLatest&&a.latestSeatCount!==b.latestSeatCount)return a.latestSeatCount>b.latestSeatCount;
  return a.signature<b.signature;
}

const economics=planEconomics(policy);

function billingCategory(m){
  return validatedBillingCategory(m,economics);
}
function planAdjustedCost(m,role=null){
  const adjusted=planAdjustedTaskCost(creditBurn(m,role),m,economics);
  return adjusted==null?NaN:adjusted;
}
function burnVector(m,role=null){
  const raw=creditBurn(m,role);
  if(!Number.isFinite(raw)||raw<0)fail(`${m.name}: invalid CommandCode credit burn`);
  const c=billingCategory(m);
  if(c==='standard')return {standard:raw,premium:0};
  if(c==='premium')return {standard:0,premium:raw};
  return {standard:0,premium:0};
}
function portfolioUtilization(standardBurn,premiumBurn){
  return planMonthlyUtilization(standardBurn,premiumBurn,economics);
}

const allRoleCandidates=policy.roleCandidateScope==='all-active-after-price';
const base=latest.models.filter(m=>
  m.generationEligibility?.eligible!==false &&
  m.modelEligibility?.eligible!==false &&
  m.mapping?.status!=='unscored' &&
  m.mapping?.status!=='source_incomplete' &&
  (allRoleCandidates||Number.isFinite(intelligence(m))) &&
  m.roleScores
);
// Isolated comparisons may replay an archived snapshot recorded before vendor capture.
const archivedWithoutVendors=snapshotPath&&!latest.models.some(m=>m.routeCapabilities?.vendor);
const vendorLimit=archivedWithoutVendors?null:policy.maxSeatsPerVendor;
if(!archivedWithoutVendors){
  if(!Number.isInteger(vendorLimit)||vendorLimit<1)fail('Invalid maximum seats per vendor');
  const missing=base.filter(m=>!vendorKey(m));
  if(missing.length)fail('Missing Command Code vendors: '+missing.map(m=>m.name).join(', '));
}
const referenceBase=base.filter(m=>Number.isFinite(intelligence(m))&&(!m.approximation||Number.isFinite(m.aaModel?.intelligenceIndex)));
const intelligenceReference=policy.latestGenerationOnly
  ? referenceBase.filter(m=>isLatestGenerationModel(m,referenceBase,{scoredOnly:true}))
  : base;

function generationEligibleForRole(model,role){
  if(allRoleCandidates||!policy.latestGenerationOnly)return true;
  return isLatestGenerationOrBeatsLatest(model,referenceBase,m=>roleQuality(m,role),{scoredOnly:true});
}

if(!base.length)fail('no eligible portfolio candidates');
const hasProfileCosts=Boolean(latest.costBasis?.roleProfiles&&Object.keys(latest.costBasis.roleProfiles).length&&roles.every(r=>roleProfileId(r))&&base.every(m=>Object.keys(latest.costBasis.roleProfiles).every(id=>Number.isFinite(m.taskEfficiency?.byProfile?.[id]?.commandCodeCostPerTaskUsd))));
for(const m of base){
  billingCategory(m);
  if(!Number.isFinite(creditBurn(m))||creditBurn(m)<0)fail(`${m.name}: missing task credit burn`);
}
function bestIntelligenceOf(models){
  const values=models.map(intelligence).filter(Number.isFinite);
  return values.length?Math.max(...values):null;
}
const bestIntelligence=bestIntelligenceOf(intelligenceReference);

function prepareModeUniverse(modeId,mode,requested){
  let universe=base.slice();
  let poolByRole=Object.fromEntries(roles.map(r=>[r,universe]));
  let modeBestIntelligence=bestIntelligence;
  let priceFilter=null;
  if(mode.priceRankFilter&&!mode.priceOutlierFilter)fail(`${modeId}: ranked exclusions require the subsequent statistical price filter`);
  if(mode.priceOutlierFilter){
    const metric=mode.priceOutlierFilter.costMetric??'commandCodeCostPerTaskUsd';
    if(mode.priceRankFilter&&(mode.priceRankFilter.method!=='highest-distinct-cost-levels'||mode.priceRankFilter.costMetric!==metric||!Number.isInteger(mode.priceRankFilter.excludeHighestPriceLevels)||mode.priceRankFilter.excludeHighestPriceLevels<1))fail(`${modeId}: ranked price filter requires a positive level count and the same cost metric as the statistical filter`);
    const costFn=metric==='planAdjustedCostPerTaskUsd'?planAdjustedCost:creditBurn;
    const sigma=Number(mode.priceOutlierFilter.standardDeviations);
    const highestPriceLevels=mode.priceRankFilter?.excludeHighestPriceLevels??0;
    const requiredFamilies=minimumFamilies(mode);
    if(hasProfileCosts){
      const profileIds=Object.keys(latest.costBasis.roleProfiles);
      const byProfile={};
      const surviving=new Set();
      for(const profileId of profileIds){
        const sampleRole=roles.find(r=>roleProfileId(r)===profileId);
        const filtered=filterPortfolioPrices(base,{highestPriceLevels,standardDeviations:sigma},m=>costFn(m,sampleRole));
        const {mean,sd,cutoff,referencePool}=filtered;
        for(const m of filtered.models)surviving.add(m.name);
        byProfile[profileId]={
          label:latest.costBasis.roleProfiles[profileId].label,
          roles:roles.filter(r=>roleProfileId(r)===profileId),
          models:filtered.models,
          rankFilter:{
            method:'highest-distinct-cost-levels',
            costMetric:metric,
            requestedPriceLevels:highestPriceLevels,
            tiePrecisionDecimals:6,
            referencePopulation:'portfolio-candidates-before-intelligence-floor',
            referenceModels:base.length,
            referencePriceLevels:filtered.referencePriceLevels,
            excludedPriceLevels:filtered.excludedPriceLevels,
            excluded:filtered.rankedOut.map(m=>m.name)
          },
          referencePopulation:'all-portfolio-candidates-after-ranked-price-exclusions',
          referenceModels:referencePool.length,
          referenceFamilies:familyCount(referencePool),
          meanCostPerTaskUsd:round(mean,6),
          populationStdDevCostPerTaskUsd:round(sd,6),
          cutoffCostPerTaskUsd:round(cutoff,6),
          excluded:[...filtered.rankedOut,...filtered.outliers].map(m=>({
            model:m.name,
            reason:filtered.rankedOut.includes(m)?'highest-price-level':'statistical-outlier',
            family:familyOf(m),
            billingCategory:billingCategory(m),
            creditBurnPerTaskUsd:round(creditBurn(m,sampleRole),6),
            planAdjustedCostPerTaskUsd:round(planAdjustedCost(m,sampleRole),6)
          }))
        };
      }
      universe=base.filter(m=>surviving.has(m.name));
      poolByRole=Object.fromEntries(roles.map(r=>[r,byProfile[roleProfileId(r)].models]));
      for(const r of roles)if(!poolByRole[r].length)fail(`${modeId}/${r}: price filter leaves no candidates`);
      if(familyCount(universe)<requiredFamilies)fail(`${modeId}: price filter leaves only ${familyCount(universe)} families (precheck requires ${requiredFamilies})`);
      modeBestIntelligence=bestIntelligenceOf(universe);
      const excludedEverywhere=base.filter(m=>!surviving.has(m.name));
      priceFilter={
        scope:'per-role-workload-profile',
        method:mode.priceOutlierFilter.method,
        costMetric:metric,
        standardDeviations:sigma,
        filterOrder:['highest-price-levels','mean-plus-population-standard-deviations'],
        preFilterBestEligibleIntelligenceIndex:bestIntelligence==null?null:round(bestIntelligence,4),
        postFilterBestEligibleIntelligenceIndex:modeBestIntelligence==null?null:round(modeBestIntelligence,4),
        byRole:Object.fromEntries(roles.map(r=>[r,roleProfileId(r)])),
        byProfile:Object.fromEntries(Object.entries(byProfile).map(([id,{models,...rest}])=>[id,rest])),
        excluded:excludedEverywhere.map(m=>({
          model:m.name,
          reason:'excluded-in-all-profiles',
          family:familyOf(m),
          billingCategory:billingCategory(m),
          creditBurnPerTaskUsd:round(creditBurn(m),6),
          planAdjustedCostPerTaskUsd:round(planAdjustedCost(m),6)
        }))
      };
    }else{
      const filtered=filterPortfolioPrices(universe,{highestPriceLevels,standardDeviations:sigma},costFn);
      const {mean,sd,cutoff,referencePool}=filtered;
      universe=filtered.models;
      poolByRole=Object.fromEntries(roles.map(r=>[r,universe]));
      if(familyCount(universe)<requiredFamilies)fail(`${modeId}: price filter leaves only ${familyCount(universe)} families (precheck requires ${requiredFamilies})`);
      modeBestIntelligence=bestIntelligenceOf(universe);
      priceFilter={
        method:mode.priceOutlierFilter.method,
        costMetric:metric,
        standardDeviations:sigma,
        filterOrder:['highest-price-levels','mean-plus-population-standard-deviations'],
        rankFilter:{
          method:'highest-distinct-cost-levels',
          costMetric:metric,
          requestedPriceLevels:highestPriceLevels,
          tiePrecisionDecimals:6,
          referencePopulation:'portfolio-candidates-before-intelligence-floor',
          referenceModels:base.length,
          referencePriceLevels:filtered.referencePriceLevels,
          excludedPriceLevels:filtered.excludedPriceLevels,
          excluded:filtered.rankedOut.map(m=>m.name)
        },
        referencePopulation:'all-portfolio-candidates-after-ranked-price-exclusions',
        referenceModels:referencePool.length,
        referenceFamilies:familyCount(referencePool),
        preFilterBestEligibleIntelligenceIndex:bestIntelligence==null?null:round(bestIntelligence,4),
        meanCostPerTaskUsd:round(mean,6),
        populationStdDevCostPerTaskUsd:round(sd,6),
        cutoffCostPerTaskUsd:round(cutoff,6),
        postFilterBestEligibleIntelligenceIndex:modeBestIntelligence==null?null:round(modeBestIntelligence,4),
        excluded:[...filtered.rankedOut,...filtered.outliers].map(m=>({
          model:m.name,
          reason:filtered.rankedOut.includes(m)?'highest-price-level':'statistical-outlier',
          family:familyOf(m),
          billingCategory:billingCategory(m),
          creditBurnPerTaskUsd:round(creditBurn(m),6),
          planAdjustedCostPerTaskUsd:round(planAdjustedCost(m),6)
        }))
      };
    }
  }
  return {universe,poolByRole,bestEligibleIntelligence:modeBestIntelligence,priceFilter};
}

function summarizeAssign(assign){
  let totalQuality=0,totalBalanced=0,totalBudget=0,totalCreditBurn=0,totalPlanAdjustedCost=0,standardBurn=0,premiumBurn=0,latestSeatCount=0;
  for(const [role,m] of assign){
    totalQuality+=roleQuality(m,role);
    const balanced=roleBalanced(m,role);
    if(Number.isFinite(balanced))totalBalanced+=balanced;
    const budget=roleBudget(m,role);
    if(Number.isFinite(budget))totalBudget+=budget;
    totalCreditBurn+=creditBurn(m,role);
    totalPlanAdjustedCost+=planAdjustedCost(m,role);
    const b=burnVector(m,role);
    standardBurn+=b.standard;
    premiumBurn+=b.premium;
    if(isLatestOffer(m))latestSeatCount++;
  }
  const utilization=portfolioUtilization(standardBurn,premiumBurn);
  return {
    totalQuality,
    totalBalanced,
    totalBudget,
    totalCreditBurn,
    totalPlanAdjustedCost,
    standardBurn,
    premiumBurn,
    monthlyUtilization:utilization,
    latestSeatCount,
    ...placementStats(assign),
    signature:[...assign].sort(([a],[b])=>a.localeCompare(b)).map(([r,m])=>`${r}:${m.name}`).join('|')
  };
}

function betterCandidate(modeId,a,b){
  if(!b)return true;
  if(modeId==='budget'){
    if(Math.abs(a.totalBudget-b.totalBudget)>EPS)return a.totalBudget>b.totalBudget;
    if(Math.abs(a.totalPlanAdjustedCost-b.totalPlanAdjustedCost)>EPS)return a.totalPlanAdjustedCost<b.totalPlanAdjustedCost;
    if(Math.abs(a.totalQuality-b.totalQuality)>EPS)return a.totalQuality>b.totalQuality;
    if(Math.abs(a.placementInversionCost-b.placementInversionCost)>EPS)return a.placementInversionCost<b.placementInversionCost;
    if(a.placementInversionCount!==b.placementInversionCount)return a.placementInversionCount<b.placementInversionCount;
    if(Math.abs(a.totalCreditBurn-b.totalCreditBurn)>EPS)return a.totalCreditBurn<b.totalCreditBurn;
  }else if(modeId==='balanced'){
    if(Math.abs(a.totalBalanced-b.totalBalanced)>EPS)return a.totalBalanced>b.totalBalanced;
    if(Math.abs(a.totalQuality-b.totalQuality)>EPS)return a.totalQuality>b.totalQuality;
    if(Math.abs(a.totalPlanAdjustedCost-b.totalPlanAdjustedCost)>EPS)return a.totalPlanAdjustedCost<b.totalPlanAdjustedCost;
  }else{
    if(Math.abs(a.totalQuality-b.totalQuality)>EPS)return a.totalQuality>b.totalQuality;
    if(Math.abs(a.placementInversionCost-b.placementInversionCost)>EPS)return a.placementInversionCost<b.placementInversionCost;
    if(a.placementInversionCount!==b.placementInversionCount)return a.placementInversionCount<b.placementInversionCount;
    if(Math.abs(a.totalPlanAdjustedCost-b.totalPlanAdjustedCost)>EPS)return a.totalPlanAdjustedCost<b.totalPlanAdjustedCost;
  }
  if(preferLatest&&a.latestSeatCount!==b.latestSeatCount)return a.latestSeatCount>b.latestSeatCount;
  return a.signature<b.signature;
}

function budgetDominates(a,b){
  const A=a.partial,B=b.partial;
  if(A.totalBudget>B.totalBudget+EPS)return true;
  if(A.totalBudget<B.totalBudget-EPS)return false;
  if(A.totalPlanAdjustedCost<B.totalPlanAdjustedCost-EPS)return true;
  if(A.totalPlanAdjustedCost>B.totalPlanAdjustedCost+EPS)return false;
  if(A.totalQuality>B.totalQuality+EPS)return true;
  if(A.totalQuality<B.totalQuality-EPS)return false;
  if(A.placementInversionCost<B.placementInversionCost-EPS)return true;
  if(A.placementInversionCost>B.placementInversionCost+EPS)return false;
  if(A.placementInversionCount<B.placementInversionCount)return true;
  if(A.placementInversionCount>B.placementInversionCount)return false;
  if(A.totalCreditBurn<B.totalCreditBurn-EPS)return true;
  if(A.totalCreditBurn>B.totalCreditBurn+EPS)return false;
  if(preferLatest&&A.latestSeatCount!==B.latestSeatCount)return A.latestSeatCount>B.latestSeatCount;
  return A.signature<=B.signature;
}
function insertBudgetState(list,state){
  for(const existing of list)if(budgetDominates(existing,state))return list;
  return [...list.filter(existing=>!budgetDominates(state,existing)),state];
}

// Exact quality-first search. The optimistic remaining-role bound only prunes
// branches that cannot match the best complete portfolio's quality.
function optimizePureQuality(modeId,pool,{allowNoFeasible=false,poolByRole=null}={}){
  const mode=policy.modes[modeId],constraints=policy.codingConstraints;
  const min=minimumFamilies(mode),max=policy.maxFamilies,seats=policy.maxSeatsPerFamily;
  const coding=['code-reviewer','implementer-heavy','implementer'];
  const order=[...coding,...roles.filter(role=>!coding.includes(role))];
  const rolePool=role=>poolByRole?.[role]??pool;
  const choices=Object.fromEntries(order.map(role=>[role,rolePool(role).filter(model=>
    generationEligibleForRole(model,role)&&Number.isFinite(roleQuality(model,role))
  ).sort((a,b)=>roleQuality(b,role)-roleQuality(a,role)||planAdjustedCost(a,role)-planAdjustedCost(b,role)||latestOrder(a,b)||a.name.localeCompare(b.name))]));
  if(allRoleCandidates){
    for(const role of roles){
      const missing=rolePool(role).filter(m=>!choices[role].includes(m));
      if(missing.length)fail(modeId+'/'+role+' missing candidates: '+missing.map(m=>m.name).join(', '));
    }
  }
  const tail=Array.from({length:order.length+1},()=>Array(estimatedLimit+1).fill(0));
  for(let i=order.length-1;i>=0;i--)for(let remaining=0;remaining<=estimatedLimit;remaining++){
    const role=order[i];
    tail[i][remaining]=Math.max(...choices[role].map(model=>{
      const used=approximationSeats(new Map([[role,model]]));
      return used>remaining?-Infinity:roleQuality(model,role)+tail[i+1][remaining-used];
    }));
  }
  const assign=new Map(),counts=new Map();let best=null;
  function validCoding(){
    const reviewer=assign.get('code-reviewer'),heavy=assign.get('implementer-heavy'),impl=assign.get('implementer');
    if(heavy&&impl){
      if(constraints.heavyDifferentFromImplementer!==false&&!independentEvidence(heavy,impl,'implementer-heavy','implementer'))return false;
      if(roleQuality(heavy,'implementer')+EPS<implementerUpper(impl)+constraints.heavyMinimumImplementerQualityDelta)return false;
    }
    for(const [worker,role,flag]of [[impl,'implementer','reviewerDifferentFromImplementer'],[heavy,'implementer-heavy','reviewerDifferentFromHeavy']])if(reviewer&&worker){
      if(!independentEvidence(reviewer,worker,'code-reviewer',role))return false;
      if(constraints[flag]!==false&&familyOf(reviewer)===familyOf(worker))return false;
    }
    return !reviewer||reviewerQualityPasses(reviewer,[impl,heavy],constraints.reviewerMinimumReviewerQualityDelta);
  }
  function search(index,quality){
    if(best&&quality+tail[index][estimatedLimit-approximationSeats(assign)]<best.totalQuality-1e-9||counts.size+order.length-index<min)return;
    if(index===order.length){
      if(counts.size<min)return;
      const candidate={...summarizeAssign(assign),assign:new Map(assign),familyCount:counts.size,signature:signature(assign)};
      if(betterCandidate('quality',candidate,best))best=candidate;
      return;
    }
    const role=order[index];
    for(const model of choices[role]){
      const family=familyOf(model),count=counts.get(family)??0;
      if(count>=seats)continue;
      assign.set(role,model);counts.set(family,count+1);
      if(counts.size<=max&&withinSeatLimits(assign)&&validCoding())search(index+1,quality+roleQuality(model,role));
      assign.delete(role);if(count)counts.set(family,count);else counts.delete(family);
    }
  }
  search(0,0);
  if(best&&allRoleCandidates)best.candidatesByRole=Object.fromEntries(roles.map(role=>[role,choices[role].map(m=>m.name)]));
  if(!best&&!allowNoFeasible)fail('No feasible quality-first portfolio');
  return best;
}

function optimize(modeId,pool,{allowNoFeasible=false,poolByRole=null}={}){
  if(policy.modes[modeId].initialSelection==='quality')return optimizePureQuality(modeId,pool,{allowNoFeasible,poolByRole});
  const minFamilies=minimumFamilies(policy.modes[modeId]);
  const maxFamilies=Number(policy.maxFamilies??roles.length);
  const maxSeats=Number(policy.maxSeatsPerFamily??roles.length);
  const families=[...new Set(pool.map(familyOf).filter(Boolean))].sort();
  const familyIndex=new Map(families.map((f,i)=>[f,i]));
  const roleCandidates={};
  for(const role of roles){
    roleCandidates[role]=(poolByRole?.[role]??pool).filter(m=>
      generationEligibleForRole(m,role) &&
      Number.isFinite(roleQuality(m,role)) &&
      (modeId!=='balanced'||Number.isFinite(roleBalanced(m,role))) &&
      (modeId!=='budget'||Number.isFinite(roleBudget(m,role)))
    );
    if(!roleCandidates[role].length){
      if(allowNoFeasible)return null;
      fail(`${modeId}/${role}: no eligible candidates`);
    }
  }

  const implementers=roleCandidates['implementer'];
  const heavies=roleCandidates['implementer-heavy'];
  const reviewers=roleCandidates['code-reviewer'];
  const standardRoles=roles.filter(r=>!['implementer','implementer-heavy','code-reviewer'].includes(r));
  const heavyDelta=Number(policy.codingConstraints?.heavyMinimumImplementerQualityDelta);
  if(!Number.isFinite(heavyDelta)||heavyDelta<=0)fail("invalid heavyMinimumImplementerQualityDelta");
  let best=null;

  function buildCandidate(assign){
    const selected=roles.map(r=>assign.get(r));
    if(!withinSeatLimits(assign))return null;
    const famCount=familyCount(selected);
    if(famCount<minFamilies||famCount>maxFamilies)return null;
    return {...summarizeAssign(assign),assign,familyCount:famCount,signature:signature(assign)};
  }

  function buildCandidatePartial(assign){return summarizeAssign(assign)}

  function fillStandard(initialCounts,initialAssign){
    if(!withinSeatLimits(initialAssign))return;
    if(modeId==='budget'){
      let states=new Map([[stateKey(initialCounts,initialAssign),[{counts:initialCounts,assign:initialAssign,partial:buildCandidatePartial(initialAssign)}]]]);
      for(const role of standardRoles){
        const next=new Map();
        for(const list of states.values()){
          for(const st of list){
            for(const m of roleCandidates[role]){
              const idx=familyIndex.get(familyOf(m));
              if(idx==null||st.counts[idx]>=maxSeats)continue;
              const counts=st.counts.slice();
              counts[idx]++;
              const assign=new Map(st.assign);
              assign.set(role,m);
              if(!withinSeatLimits(assign))continue;
              const key=stateKey(counts,assign);
              const state={counts,assign,partial:buildCandidatePartial(assign)};
              next.set(key,insertBudgetState(next.get(key)||[],state));
            }
          }
        }
        states=next;
        if(!states.size)return;
      }
      for(const list of states.values()){
        for(const st of list){
          const candidate=buildCandidate(st.assign);
          if(candidate&&betterCandidate(modeId,candidate,best))best=candidate;
        }
      }
      return;
    }

    let states=new Map([[stateKey(initialCounts,initialAssign),{counts:initialCounts,assign:initialAssign,partial:buildCandidatePartial(initialAssign)}]]);
    for(const role of standardRoles){
      const next=new Map();
      for(const st of states.values()){
        for(const m of roleCandidates[role]){
          const idx=familyIndex.get(familyOf(m));
          if(idx==null||st.counts[idx]>=maxSeats)continue;
          const counts=st.counts.slice();
          counts[idx]++;
          const assign=new Map(st.assign);
          assign.set(role,m);
          if(!withinSeatLimits(assign))continue;
          const key=stateKey(counts,assign);
          const candidate=buildCandidatePartial(assign);
          const prev=next.get(key);
          const candidateMetric=modeId==='balanced'?candidate.totalBalanced:candidate.totalQuality;
          const prevMetric=prev?(modeId==='balanced'?prev.partial.totalBalanced:prev.partial.totalQuality):null;
          if(!prev || candidateMetric>prevMetric+EPS || (
            Math.abs(candidateMetric-prevMetric)<=EPS &&
            (
              candidate.totalQuality>prev.partial.totalQuality+EPS ||
              (Math.abs(candidate.totalQuality-prev.partial.totalQuality)<=EPS && (
                candidate.placementInversionCost<prev.partial.placementInversionCost-EPS ||
                (Math.abs(candidate.placementInversionCost-prev.partial.placementInversionCost)<=EPS && (
                  candidate.placementInversionCount<prev.partial.placementInversionCount ||
                  (candidate.placementInversionCount===prev.partial.placementInversionCount && (
                    candidate.totalPlanAdjustedCost<prev.partial.totalPlanAdjustedCost-EPS ||
                    (Math.abs(candidate.totalPlanAdjustedCost-prev.partial.totalPlanAdjustedCost)<=EPS && (
                      (preferLatest&&candidate.latestSeatCount!==prev.partial.latestSeatCount)
                        ? candidate.latestSeatCount>prev.partial.latestSeatCount
                        : candidate.signature<prev.partial.signature
                    ))
                  ))
                ))
              ))
            )
          )){
            next.set(key,{counts,assign,partial:candidate});
          }
        }
      }
      states=next;
      if(!states.size)return;
    }
    for(const st of states.values()){
      const candidate=buildCandidate(st.assign);
      if(candidate&&betterCandidate(modeId,candidate,best))best=candidate;
    }
  }

  for(const impl of implementers){
    for(const heavy of heavies){
      if(policy.codingConstraints?.heavyDifferentFromImplementer!==false && !independentEvidence(heavy,impl,'implementer-heavy','implementer'))continue;
      if(!Number.isFinite(roleQuality(heavy,'implementer'))||roleQuality(heavy,'implementer')+EPS<implementerUpper(impl)+heavyDelta)continue;
      for(const reviewer of reviewers){
        if(!reviewerQualityPasses(reviewer,[impl,heavy],policy.codingConstraints.reviewerMinimumReviewerQualityDelta))continue;
        if(!independentEvidence(reviewer,impl,'code-reviewer','implementer')||!independentEvidence(reviewer,heavy,'code-reviewer','implementer-heavy'))continue;
        if(policy.codingConstraints?.reviewerDifferentFromImplementer!==false && familyOf(reviewer)===familyOf(impl))continue;
        if(policy.codingConstraints?.reviewerDifferentFromHeavy!==false && familyOf(reviewer)===familyOf(heavy))continue;
        const counts=Array(families.length).fill(0);
        let valid=true;
        for(const m of [impl,heavy,reviewer]){
          const idx=familyIndex.get(familyOf(m));
          if(idx==null){valid=false;break}
          counts[idx]++;
          if(counts[idx]>maxSeats){valid=false;break}
        }
        if(!valid)continue;
        fillStandard(counts,new Map([
          ['implementer',impl],
          ['implementer-heavy',heavy],
          ['code-reviewer',reviewer]
        ]));
      }
    }
  }
  if(!best){
    if(allowNoFeasible)return null;
    fail(`${modeId}: no feasible portfolio`);
  }
  if(modeId==='balanced' && policy.premiumPlacement?.balancedMaxObjectiveLossPercent!=null){
    const tolerancePct=Number(policy.premiumPlacement.balancedMaxObjectiveLossPercent);
    if(!Number.isFinite(tolerancePct)||tolerancePct<0||tolerancePct>=100)fail('premiumPlacement.balancedMaxObjectiveLossPercent must be in [0,100)');
    const minimumBalanced=best.totalBalanced*(1-tolerancePct/100);
    const maxRemaining=Object.fromEntries(standardRoles.map(role=>[role,Math.max(...roleCandidates[role].map(m=>roleBalanced(m,role)))]));
    let placementBest=null;
    function recurseStandard(index,counts,assign,partialBalanced){
      if(index===standardRoles.length){
        const candidate=buildCandidate(assign);
        if(candidate&&candidate.totalBalanced+EPS>=minimumBalanced&&betterPlacement(candidate,placementBest))placementBest=candidate;
        return;
      }
      let optimistic=partialBalanced;
      for(let i=index;i<standardRoles.length;i++)optimistic+=maxRemaining[standardRoles[i]];
      if(optimistic+EPS<minimumBalanced)return;
      const role=standardRoles[index];
      for(const m of roleCandidates[role]){
        const idx=familyIndex.get(familyOf(m));
        if(idx==null||counts[idx]>=maxSeats)continue;
        const nextCounts=counts.slice();nextCounts[idx]++;
        const nextAssign=new Map(assign);nextAssign.set(role,m);
        if(!withinSeatLimits(nextAssign))continue;
        recurseStandard(index+1,nextCounts,nextAssign,partialBalanced+roleBalanced(m,role));
      }
    }
    for(const impl of implementers){
      for(const heavy of heavies){
        if(policy.codingConstraints?.heavyDifferentFromImplementer!==false && !independentEvidence(heavy,impl,'implementer-heavy','implementer'))continue;
        if(!Number.isFinite(roleQuality(heavy,'implementer'))||roleQuality(heavy,'implementer')+EPS<implementerUpper(impl)+heavyDelta)continue;
        for(const reviewer of reviewers){
        if(!reviewerQualityPasses(reviewer,[impl,heavy],policy.codingConstraints.reviewerMinimumReviewerQualityDelta))continue;
          if(!independentEvidence(reviewer,impl,'code-reviewer','implementer')||!independentEvidence(reviewer,heavy,'code-reviewer','implementer-heavy'))continue;
          if(policy.codingConstraints?.reviewerDifferentFromImplementer!==false && familyOf(reviewer)===familyOf(impl))continue;
          if(policy.codingConstraints?.reviewerDifferentFromHeavy!==false && familyOf(reviewer)===familyOf(heavy))continue;
          const counts=Array(families.length).fill(0);let valid=true;
          for(const m of [impl,heavy,reviewer]){const idx=familyIndex.get(familyOf(m));if(idx==null){valid=false;break}counts[idx]++;if(counts[idx]>maxSeats){valid=false;break}}
          if(!valid)continue;
          const assign=new Map([['implementer',impl],['implementer-heavy',heavy],['code-reviewer',reviewer]]);
          const partialBalanced=roleBalanced(impl,'implementer')+roleBalanced(heavy,'implementer-heavy')+roleBalanced(reviewer,'code-reviewer');
          recurseStandard(0,counts,assign,partialBalanced);
        }
      }
    }
    if(placementBest){placementBest.pureBalancedOptimum=best.totalBalanced;placementBest.balancedObjectiveLossPercent=100*(best.totalBalanced-placementBest.totalBalanced)/best.totalBalanced;best=placementBest;}
  }
  return best;
}

function solveMode(modeId,mode){
  const requested=Number(mode.requestedIntelligenceFloor);
  if(mode.initialSelection==='quality'&&requested!==0)fail('Quality-first selection requires no relative Intelligence floor');
  const step=Number(policy.poolPrecheck?.floorStep??0.005);
  const requiredFamilies=minimumFamilies(mode);
  if(!Number.isFinite(requested)||requested<0||requested>1||requested===0&&mode.initialSelection!=='quality')fail(`${modeId}: invalid requestedIntelligenceFloor`);
  if(!Number.isFinite(step)||step<=0)fail('invalid poolPrecheck.floorStep');

  const prepared=prepareModeUniverse(modeId,mode,requested);
  if(requested>0&&prepared.bestEligibleIntelligence==null)fail(modeId+': no measured Intelligence for the requested floor');
  let effective=requested;
  while(effective>=0){
    const threshold=prepared.bestEligibleIntelligence*effective;
    const rawPool=allRoleCandidates?prepared.universe:prepared.universe.filter(m=>intelligence(m)+EPS>=threshold);
    if(familyCount(rawPool)>=requiredFamilies){
      const rolePools=Object.fromEntries(roles.map(r=>{
        const rp=prepared.poolByRole[r];
        return [r,allRoleCandidates?rp:rp.filter(m=>intelligence(m)+EPS>=threshold)];
      }));
      const poolInfo={
        requested,
        effective:round(effective,3),
        threshold:round(threshold,6),
        pool:rawPool,
        priceFilter:prepared.priceFilter,
        bestEligibleIntelligence:prepared.bestEligibleIntelligence
      };
      const result=optimize(modeId,poolInfo.pool,{allowNoFeasible:true,poolByRole:rolePools});
      if(result){
        poolInfo.candidatesByRole=result.candidatesByRole;
        if(latest.methodologyVersion>=10&&mode.postSelectionOptimization?.enabled){
          const refined=optimizePostSelectionCost({roles,initial:result,pool:prepared.universe,poolByRole:rolePools,policy,modeId,intelligenceThreshold:poolInfo.threshold,generationEligibleForRole,costOf:planAdjustedCost,familyOf,summarizeAssign,estimatedLimit,vendorLimit});
          return {poolInfo,result:refined.result,postSelectionOptimization:refined.report};
        }
        return {poolInfo,result,postSelectionOptimization:null};
      }
    }
    effective=round(effective-step,3);
  }
  fail(`${modeId}: could not find a feasible portfolio from floor ${requested.toFixed(3)} downward in ${step.toFixed(3)} steps`);
}

const out={
  schemaVersion:policy.schemaVersion,
  snapshotDate:latest.date,
  generatedAt:latest.generatedAt,
  policy:{
    latestGenerationOnly:policy.latestGenerationOnly===true,
    ...(allRoleCandidates?{roleCandidateScope:policy.roleCandidateScope,priceReferenceLatestGenerationOnly:false}:{previousGenerationRoleException:'allow when absolute role quality exceeds the best latest-generation peer in the same series'}),
    familyBasis:archivedWithoutVendors?'legacy-model-family':'command-code-vendor',
    poolPrecheck:policy.poolPrecheck,
    minFamilies:policy.minFamilies,
    modeMinFamilies:Object.fromEntries(Object.entries(policy.modes).map(([id,mode])=>[id,minimumFamilies(mode)])),
    maxFamilies:policy.maxFamilies,
    maxSeatsPerFamily:policy.maxSeatsPerFamily,
    ...(vendorLimit?{maxSeatsPerVendor:vendorLimit}:{}),
    allowRepeatedModel:policy.allowRepeatedModel===true,
    allowRepeatedBenchmarkIdentity:policy.allowRepeatedBenchmarkIdentity===true,
    preferLatestOnTie:preferLatest,
    codingConstraints:policy.codingConstraints,
    planEconomics:policy.planEconomics
  },
  modes:{}
};
if(latest.methodologyVersion>=10){out.methodologyVersion=latest.methodologyVersion;out.snapshotGeneratedAt=latest.generatedAt;if(['per-model-aa-tokens-v1','per-benchmark-aa-tokens-v2','per-benchmark-role-aa-tokens-v3'].includes(latest.costBasis?.id))out.taskUsageCapturedAt=latest.costBasis.capturedAt;out.intelligenceIndexVersion=latest.sources.artificialAnalysis.intelligenceIndexVersion;out.approximationPolicy=latest.approximationPolicy??{enabled:false};}

for(const [modeId,mode] of Object.entries(policy.modes)){
  const {poolInfo,result,postSelectionOptimization}=solveMode(modeId,mode);
  if(!withinVendorLimit(result.assign,vendorLimit))fail(modeId+': final portfolio exceeds the vendor seat limit');
  const selections={};
  for(const role of roles){
    const m=result.assign.get(role);
    const externalMetric=latest.methodologyVersion>=10?latest.roles.find(r=>r.id===role)?.externalBenchmark:(role==='security-reviewer'?'cyberbench':null);
    selections[role]={
      model:m.name,
      family:familyOf(m),
      ...(vendorLimit?{vendor:m.routeCapabilities.vendor}:{}),
      benchmarkIdentity:benchmarkIdentity(m),
      ...(m.routeCapabilities?{benchmarkReasoningEffort:m.aaModel?.effort??null,selectableReasoningEffort:executionEffort(m)}:{}),
      quality:round(roleQuality(m,role),3),
      ...(hasProfileCosts?{costProfile:roleProfileId(role)}:{}),
      costPerTaskUsd:round(creditBurn(m,role),6),
      ...(m.taskEfficiency?.tokenEvidence?{taskTokenBasis:m.taskEfficiency.costBasis}:{}),
      creditBurnPerTaskUsd:round(creditBurn(m,role),6),
      planAdjustedCostPerTaskUsd:round(planAdjustedCost(m,role),6),
      billingCategory:billingCategory(m),
      max10MonthlyUsageLimitUsd:m.max10MonthlyUsageLimitUsd??null,
      max20MonthlyUsageLimitUsd:m.max20MonthlyUsageLimitUsd??null,
      intelligenceIndex:Number.isFinite(intelligence(m))?round(intelligence(m),4):null,
      ...(m.approximation?{measurementKind:m.roleScores[role].status==='estimated'?'estimated':'observed',approximation:m.approximation,roleEstimate:m.roleScores[role]}:{}),
      source:m.roleScores[role]?.status==='estimated'?(m.roleScores[role].rankingBasis==='point-estimate'?'estimated-role-quality':'conservative-role-approximation'):externalMetric??'scored',
      benchmarkProvenance:externalMetric?(m.benchmarkProvenance?.[externalMetric]??null):null,
      free:m.free===true,
      discountPercent:m.discountPercent??null,
      dealDiscountPercent:m.dealDiscountPercent??null,
      dealMultiplier:m.dealMultiplier??1,
      max10EffectiveUsageUsd:m.max10EffectiveUsageUsd??m.max10MonthlyUsageLimitUsd??null,
      max20EffectiveUsageUsd:m.max20EffectiveUsageUsd??m.max20MonthlyUsageLimitUsd??null,
      mappingStatus:m.mapping?.status??null
    };
  }
  const capacity10=result.monthlyUtilization<=EPS?null:round(1/result.monthlyUtilization,3);
  const capacity20=result.monthlyUtilization<=EPS?null:round(economics.max20Scale/result.monthlyUtilization,3);
  out.modes[modeId]={
    label:mode.label??modeId,
    description:mode.description,
    objective:mode.objective,
    initialSelection:mode.initialSelection??(modeId==='quality'?'quality':'weighted'),
    minFamilies:minimumFamilies(mode),
    requestedIntelligenceFloor:poolInfo.requested,
    effectiveIntelligenceFloor:poolInfo.effective,
    bestEligibleIntelligenceIndex:poolInfo.bestEligibleIntelligence==null?null:round(poolInfo.bestEligibleIntelligence,4),
    intelligenceThreshold:poolInfo.threshold,
    candidateModels:poolInfo.pool.length,
    ...(poolInfo.candidatesByRole?{candidatesByRole:poolInfo.candidatesByRole}:{}),
    candidateFamilies:familyCount(poolInfo.pool),
    priceFilter:poolInfo.priceFilter,
    ...(postSelectionOptimization?{postSelectionOptimization}:{}),
    familyCount:result.familyCount,
    totalRoleQuality:round(result.totalQuality,3),
    totalBalanced:round(result.totalBalanced,3),
    placementInversionCost:round(result.placementInversionCost,6),
    placementInversionCount:result.placementInversionCount,
    pureBalancedOptimum:result.pureBalancedOptimum==null?null:round(result.pureBalancedOptimum,3),
    balancedObjectiveLossPercent:result.balancedObjectiveLossPercent==null?null:round(result.balancedObjectiveLossPercent,4),
    totalCostPerTaskUsd:round(result.totalCreditBurn,6),
    totalCreditBurnPerPortfolioUsd:round(result.totalCreditBurn,6),
    totalPlanAdjustedCostPerPortfolioUsd:round(result.totalPlanAdjustedCost,6),
    standardCreditBurnPerPortfolioUsd:round(result.standardBurn,6),
    premiumCreditBurnPerPortfolioUsd:round(result.premiumBurn,6),
    max10MonthlyIncludedUtilization:round(result.monthlyUtilization,6),
    max10EstimatedCompletePortfoliosPerMonth:capacity10,
    max20EstimatedCompletePortfoliosPerMonth:capacity20,
    selections
  };
}

const text=JSON.stringify(out,null,2)+'\n';
const target=outputPath?path.resolve(outputPath):path.join(root,'site','data','lineups.json');
if(outputPath)for(const dir of ['site','data','config','.git']){const relative=path.relative(path.join(root,dir),target);if(relative===''||!relative.startsWith('..')&&!path.isAbsolute(relative))throw new Error('Comparison output cannot overwrite published/configuration files');}
if(check){
  const current=fs.existsSync(target)?fs.readFileSync(target,'utf8'):'';
  if(current!==text)fail('site/data/lineups.json is stale; run node scripts/build-lineups.mjs');
  console.log('ok: generated lineup data matches current policy and snapshot');
}else{
  fs.writeFileSync(target,text);
  console.log(`wrote ${path.relative(root,target)} for snapshot ${latest.date}`);
  for(const [modeId,mode] of Object.entries(out.modes)){
    const capacity=mode.max10EstimatedCompletePortfoliosPerMonth==null?'unlimited':mode.max10EstimatedCompletePortfoliosPerMonth.toFixed(2);
    console.log(`${modeId}: floor=${mode.effectiveIntelligenceFloor.toFixed(3)} families=${mode.familyCount} creditBurn=${mode.totalCreditBurnPerPortfolioUsd.toFixed(6)} max10Capacity=${capacity}`);
    for(const role of roles)console.log(`  ${role}: ${mode.selections[role].model}`);
  }
}
