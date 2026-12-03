import {collectKaggleSciCode,collectKaggleLcr} from './lib/kaggle-scicode.mjs';
import {generationWindows,generationEligibility} from './lib/generation-window.mjs';
import {collectDiagnostics} from './lib/own-evaluation.mjs';
import {collectRouteDirectory,selectRouteObservation,maximumEffort,effortReference} from './lib/route-evidence.mjs';
import {reviewSources,routeRecipes} from './lib/recipe-review.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {releaseObservations} from './lib/aa-observations.mjs';
import {buildRoleSnapshot,validateRoleSnapshot,selectiveMapping,latestCatalogMapping} from './lib/role-scoring.mjs';
import {fetchArtificialAnalysisCyberIndex} from './aa-cyber-index.mjs';
import {caiIndexPercent,detectCodingAgentVersionFromRows} from './lib/cai-version-fallback.mjs';

import {matchProviderModels,providerCatalogueUrl} from './lib/provider-catalogue.mjs';

export function isolatedOutput(root,output){
  if(!output)throw new Error('v10 requires --output-dir; published artifacts must not be overwritten');
  const resolved=path.resolve(output);
  for(const protectedDir of ['data','site','config','.git']){
    const relative=path.relative(path.join(root,protectedDir),resolved);
    if(relative===''||!relative.startsWith('..')&&!path.isAbsolute(relative))throw new Error('v10 output must be outside published/configuration directories');
  }
  return resolved;
}
async function collect(root,config){
  const home=path.join(root,'.opencli-home');
  const bin=path.join(root,'node_modules/@jackwener/opencli/dist/src/main.js');
  const environment={...process.env,HOME:home,...(process.platform==='win32'?{USERPROFILE:home}:{})};
  const run=(args)=>{const r=spawnSync(process.execPath,[bin,...args],{cwd:root,encoding:'utf8',env:environment,maxBuffer:40*1024*1024,timeout:45000});if(r.status!==0)throw new Error(`Source extraction failed: ${args[0]}/${args[1]}`);return JSON.parse(r.stdout);};
  const install=spawnSync(process.execPath,[path.join(root,'scripts/install-opencli-adapters.mjs')],{cwd:root,encoding:'utf8',env:{...environment,OPENCLI_HOME:home}});
  if(install.status!==0)throw new Error('Adapter installation failed');
  const maxRows=run(['commandcode','max','-f','json']),catalog=run(['artificial-analysis','catalog','-f','json']);
  const aliases=JSON.parse(fs.readFileSync(path.join(root,'config/model-aliases.json'))).aliases;
  const norm=x=>String(x).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/\s+\((latest|exp)\)$/,'').replace(/\s+(contributor|highspeed|fast)$/,'').replace(/[^a-z0-9]+/g,'');
  const byNorm=new Map();for(const row of catalog){const k=norm(row.slug);byNorm.set(k,[...(byNorm.get(k)??[]),row.slug]);}
  const offers=maxRows.map(offer=>{
    const current=latestCatalogMapping(offer,catalog,config);
    if(current)return {...offer,mapping:current};
    const verified=selectiveMapping(offer,config);
    if(verified.verifiedModelUuid)return {...offer,mapping:verified};
    const override=aliases[offer.name];
    if(override)return {...offer,mapping:override.slug?override:{...override,status:override.status==='outdated_unscored'?'outdated_unscored':'unscored'}};
    const candidates=byNorm.get(norm(offer.name.replace(/\s+preview$/i,'')))??[];
    return {...offer,mapping:candidates.length===1?{slug:candidates[0],status:'exact'}:{status:'unscored',reason:'No unambiguous verified AA identity'}};
  });
  const slugs=[...new Set(offers.map(o=>o.mapping.slug).filter(Boolean))],observations=[];
  const routes=await collectRouteDirectory();
  const byPage=new Map();
  let next=0;
  await Promise.all(Array.from({length:Math.min(6,slugs.length)},async()=>{
    while(next<slugs.length){const slug=slugs[next++];
      try{const r=await fetch(`https://artificialanalysis.ai/models/${slug}`,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error(`HTTP ${r.status}`);byPage.set(slug,releaseObservations(await r.text(),slug));}
      catch(e){byPage.set(slug,[{slug,sourceUnavailableReason:String(e.message)}]);}
    }
  }));
  const chosen=new Map();
  for(const offer of offers){
    const route=routes.get(offer.name);
    if(!route)throw Error('Missing advertised route for '+offer.name);
    offer.routeCapabilities=route;
    offer.targetReasoningEffort=maximumEffort(route);
    const slug=offer.mapping.slug;
    if(!slug)continue;
    const variants=byPage.get(slug),base=variants[0];
    if(offer.mapping.verifiedModelUuid&&base.id&&base.id!==offer.mapping.verifiedModelUuid)throw Error('Release identity changed for '+offer.name);
    const selected=selectRouteObservation(base,variants,route);
    if(!selected){
      const reference=effortReference(base,variants,route);
      if(reference){
        chosen.set(reference.slug,reference);
        offer.effortReference={slug:reference.slug,id:reference.id,release:base.release,effort:reference.effort};
      }
      offer.mapping={status:'unscored',reason:'No observation at the maximum advertised reasoning effort',incompatibleSource:slug};
    }else{
      chosen.set(selected.slug,selected);
      if(selected.slug!==slug)offer.mapping={...offer.mapping,slug:selected.slug,verifiedModelUuid:selected.id,releaseSlug:base.release,originalSlug:slug};
    }
  }
  observations.push(...chosen.values());
  const generatedAt=new Date().toISOString();
  const generations=config.generationPolicy;
  const windows=generationWindows(offers,generations);
  const recentOffers=offers.filter(o=>generationEligibility(o,windows,generations).eligible);
  const recipeReviews=await reviewSources(routeRecipes(config.approximations),recentOffers,generatedAt);
  // Optional diagnostics accept only an exact, verified host identity. No fuzzy
  // provider-name stripping or inferred host alias participates in scoring.
  try{
    const coding=run(['artificial-analysis','coding-agents','-f','json']);
    const version=detectCodingAgentVersionFromRows(coding);
    for(const source of observations){const rows=coding.filter(r=>r.hostModelSlug===source.slug);if(rows.length===1&&Number.isFinite(rows[0].indexScore))source.codingAgentObserved={status:'observed',value:caiIndexPercent(rows[0].indexScore),scale:'0-100',version,sourceUrl:'https://artificialanalysis.ai/agents/coding-agents',capturedAt:new Date().toISOString()};}
  }catch{ /* CAI is optional diagnostic evidence, with no estimator or weight. */ }
  // A specialist source failure leaves only that role unavailable.
  let cyberSourceIssue=null;
  try{const cyber=await fetchArtificialAnalysisCyberIndex();for(const r of observations)r.cyberIndex=cyber.bySlug.get(r.slug)?.value??null;}
  catch(e){cyberSourceIssue=String(e.message);}
  let providerModels={};
  try{
    const response=await fetch(providerCatalogueUrl,{signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error('HTTP '+response.status);
    const rows=(await response.json()).data;
    providerModels=matchProviderModels(rows,offers);
    for(const offer of offers){
      const row=rows.find(row=>row.id===providerModels[offer.name]);
      if(row)offer.routeCapabilities.endpoints=row.supported_endpoints;
    }
    const discrepancies=[...rows.filter(row=>!offers.some(o=>o.name===row.name)).map(row=>row.name+' absent from Max'),...offers.filter(o=>o.mapping.identityStatus!=='external_verified_noncomparable'&&!(providerModels[o.name]===o.routeCapabilities.id||providerModels[o.name]?.slice(0,-9)===o.routeCapabilities.id&&/-\d{8}$/.test(providerModels[o.name]))).map(o=>o.name+' missing or ambiguous in API')];
    if(discrepancies.length)throw Error(discrepancies.join(', '));
  }catch(error){throw Error('Provider/catalogue discrepancy: '+error.message);}
  const [kaggleSciCode,kaggleLcr]=await Promise.all([collectKaggleSciCode(generatedAt),collectKaggleLcr(generatedAt)]);
  const taskReferences=new Map();
  for(const rows of byPage.values())for(const row of rows){
    if(row.taskTelemetry&&row.id&&!chosen.has(row.slug))taskReferences.set(row.id,{slug:row.slug,id:row.id,release:row.release,effort:row.effort,sourceUrl:row.sourceUrl,taskTelemetry:row.taskTelemetry});
  }
  const taskUsage={version:1,capturedAt:generatedAt,references:[...taskReferences.values()].sort((a,b)=>a.slug.localeCompare(b.slug))};
  return {offers,observations,taskUsage,providerModels,kaggleSciCode,kaggleLcr,rawOfferCount:maxRows.length,generatedAt,recipeReviews,routeCoverageVersion:2,cyberSourceIssue};
}
export async function runSelectiveUpdate(root,args){
  const arg=name=>{const index=args.indexOf(name);return index<0?null:args[index+1];};
  const output=isolatedOutput(root,arg('--output-dir'));
  const config=JSON.parse(fs.readFileSync(path.join(root,'config/roles-v10.json')));
  const inputs=arg('--inputs')?JSON.parse(fs.readFileSync(path.resolve(arg('--inputs')))):await collect(root,config);
  const policy=JSON.parse(fs.readFileSync(path.join(root,'config/lineup-policy.json')));
  let snapshot=buildRoleSnapshot({...inputs,config,policy});
  if(inputs.routeCoverageVersion&&!arg('--inputs')){
    inputs.ownEvaluation=await collectDiagnostics(snapshot);
    if(inputs.ownEvaluation)snapshot=buildRoleSnapshot({...inputs,config,policy});
  }
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'inputs.json'),JSON.stringify(inputs,null,2)+'\n');
  validateRoleSnapshot(snapshot,config);
  fs.writeFileSync(path.join(output,'latest.json'),JSON.stringify(snapshot,null,2)+'\n');
  console.log(JSON.stringify({methodologyVersion:10,output,statisticalEstimatorsEnabled:false,roleApproximationsEnabled:snapshot.approximationPolicy.enabled,counts:snapshot.counts,roleCoverage:snapshot.roleCoverage},null,2));
  return {snapshot,output};
}
