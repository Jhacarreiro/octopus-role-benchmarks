import {load} from 'cheerio';

// The public directory embeds a reference-indexed React Router data stream.
export function routeDirectory(html,offers){
  const $=load(html), models=new Map();
  const revision=/Benchmarks from Artificial Analysis\s*\(v([\d.]+)\)/i.exec($('body').text())?.[1]??null;
  for(const script of $('script').toArray()){
    const source=$(script).text();
    for(const encoded of source.matchAll(/enqueue\(("(?:\\.|[^"\\])*")\)/g)){
      const chunk=JSON.parse(encoded[1]);
      if(!chunk.includes('reasoningEfforts'))continue;
      const pool=JSON.parse(chunk);
      for(const entry of pool.filter(x=>x&&typeof x==='object'&&!Array.isArray(x))){
        const row=Object.fromEntries(Object.entries(entry).map(([k,v])=>[pool[Number(k.slice(1))],v>=0?pool[v]:null]));
        if(!row.id||!Array.isArray(row.reasoningEfforts)||typeof row.reasoning!=='boolean')continue;
        const name=row.name??row.displayName;
        if(typeof row.vendor!=='string'||!row.vendor.trim())throw Error('Missing Command Code vendor for '+name);
        const route={id:row.id,vendor:row.vendor.trim(),reasoning:row.reasoning,efforts:row.reasoningEfforts.map(i=>pool[i]),sourceUrl:'https://commandcode.ai/models/'+row.slug};
        if(Number.isFinite(row.intelligenceIndex)&&revision)route.catalogueIntelligence={value:row.intelligenceIndex,revision,sourceUrl:route.sourceUrl,effort:null,usage:'Historical provider report; never used as a current observation'};
        const variants=models.get(name)??new Map();
        const variant={route,input:row.inputCost,output:row.outputCost};
        if(variants.has(route.id)&&JSON.stringify(variants.get(route.id))!==JSON.stringify(variant))throw Error('Ambiguous Command Code route: '+name);
        variants.set(route.id,variant);
        models.set(name,variants);
      }
    }
  }
  if(!models.size)throw Error('Command Code route capability directory unavailable');
  return resolveRoutes(models,offers);
}

// Max may sell a single route under two plans, or expose a distinct :free ID.
// Only split a name when both offers and both directory prices agree.
export function resolveRoutes(models,offers){
  const routes=new Map();
  for(const [name,group] of Map.groupBy(offers,o=>o.name)){
    const variants=models.get(name);
    if(!variants)throw Error('Missing advertised route for '+name);
    const free=group.find(o=>o.free),paid=group.find(o=>!o.free);
    const ambiguous=()=>Error('Ambiguous Command Code route: '+name);
    if(group.length>1&&(group.length!==2||!free||!paid))throw ambiguous();
    if(variants.size===1){
      for(const offer of group)routes.set(offer,variants.values().next().value.route);
      continue;
    }
    if(variants.size!==2||!free||!paid)throw ambiguous();
    for(const offer of group){
      const matches=[...variants.values()].filter(v=>Number.isFinite(v.input)&&Number.isFinite(v.output)&&
        v.input===offer.inputPerM&&v.output===offer.outputPerM);
      if(matches.length!==1)throw ambiguous();
      routes.set(offer,matches[0].route);
    }
    if(routes.get(free).id!==routes.get(paid).id+':free'||routes.get(free).vendor!==routes.get(paid).vendor)throw ambiguous();
  }
  return routes;
}
export async function collectRouteDirectory(offers){
  const url='https://commandcode.ai/models';
  async function get(url){
    const response=await fetch(url,{signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error('Command Code directory HTTP '+response.status);
    return response.text();
  }
  const html=await get(url),$=load(html);
  // Individual product pages embed the shared catalog to power comparisons.
  const links=$('a[href^="/models/"]').toArray().map(a=>a.attribs.href);
  const paths=[...new Set(links.filter(p=>/^[a-z0-9-]+$/.test(p.slice(8))))];
  for(const path of paths.slice(0,3)){
    try{return routeDirectory(await get(new URL(path,url)),offers);}
    catch(error){console.warn('Directory at '+path+': '+error.message);}
  }
  throw Error('Command Code detailed route directory unavailable');
}
const effortOrder=['off','minimal','low','medium','high','xhigh','max'];
export function compatibleEffort(row,route){
  if(!row?.id)return false;
  const nonReasoning=/non[- ]reasoning/i.test(row.name);
  if(!route.reasoning)return row.effort==='off'||(!row.effort&&(!/reasoning/i.test(row.name)||nonReasoning));
  if(!row.effort)return true;
  // Fixed-effort reasoning products publish no selectable effort. Only the
  // directory-linked default observation is usable for such a product.
  return route.efforts.includes(row.effort);
}
export function maximumEffort(route){
  if(!Array.isArray(route?.efforts)||route.efforts.some(e=>!effortOrder.includes(e)))throw Error('Unrecognized reasoning efforts for '+route?.id+': '+route?.efforts);
  if(!route.efforts.length)return null;
  return effortOrder.filter(e=>route.efforts.includes(e)).at(-1);
}

// A missing effort label is normally insufficient. For these specific
// releases the publisher documents exactly one enabled reasoning mode.
export const singleSettingSources={
  'tencent-hy4':'https://cloud.tencent.com/document/product/1823/131208',
  'mimo-v2-6-pro':'https://mimo.mi.com/docs/en-US/api/chat/responses-post',
  'mimo-v2-6-flash':'https://mimo.mi.com/docs/en-US/api/chat/responses-post'
};
const nativeRoutes=new Map([
  ['xiaomi/mimo-v2.6-pro','mimo-v2-6-pro'],
  ['xiaomi/mimo-v2.6-pro-ultraspeed','mimo-v2-6-pro'],
  ['xiaomi/mimo-v2.6-flash','mimo-v2-6-flash'],
  ['tencent/hy4','tencent-hy4']
]);

// Keep AA's null effort intact. The token record is independent evidence
// that AA evaluated the reasoning mode on this exact model UUID.
export function singleSettingEvidence(route,providerId,source,usage){
  const release=nativeRoutes.get(route?.id);
  if(!release||providerId!==route.id||!route.reasoning||maximumEffort(route)!=='high'||
     source?.slug!==release||source.release!==release||source.effort!==null||!source.id||
     usage?.id!==source.id||usage.slug!==release||usage.release!==release||
     usage.effort!==null||usage.reasoning!==true)return null;
  const tokens=usage.counts?.omniscience?.reasoning;
  if(!Number.isSafeInteger(tokens)||tokens<=0)return null;
  return {basis:'single-enabled-setting',effort:'high',sourceUrl:singleSettingSources[release],
    evaluation:'omniscience',reasoningTokens:tokens};
}

export function selectRouteObservation(original,variants,route){
  if(!original?.id)return original;
  const target=maximumEffort(route);
  if(target===null){
    if(route.reasoning||compatibleEffort(original,route))return original;
    return variants.find(row=>row.release===original.release&&compatibleEffort(row,route))??null;
  }
  const exact=variants.filter(row=>row.release===original.release&&row.effort===target);
  if(exact.length>1)throw Error('Ambiguous maximum-effort observation for '+route.id);
  return exact[0]??null;
}

// A different or unspecified setting can support a labeled analogy only.
export function effortReference(original,variants,route){
  const target=maximumEffort(route);
  if(!original?.release||!target)return null;
  const rank=effortOrder.indexOf(target);
  const preference=row=>{
    if(row.effort==null)return 10;
    const i=effortOrder.indexOf(row.effort);
    if(i<0)return Infinity;
    return route.efforts.includes(row.effort)?Math.abs(rank-i):20+Math.abs(rank-i);
  };
  return variants.filter(row=>row.id&&row.release===original.release&&row.effort!==target&&Number.isFinite(preference(row))).sort((a,b)=>preference(a)-preference(b)||a.slug.localeCompare(b.slug))[0]??null;
}

export function executionEffort(model){
  if(Object.hasOwn(model,'targetReasoningEffort'))return model.targetReasoningEffort;
  const measured=model.aaModel?.effort;
  return model.routeCapabilities?.efforts.includes(measured)?measured:null;
}
