import {load} from 'cheerio';
import {intelligenceEvidence} from './aa-index.mjs';

// The public directory embeds a reference-indexed React Router data stream.
export function routeDirectory(html){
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
        const route={id:row.id,reasoning:row.reasoning,efforts:row.reasoningEfforts.map(i=>pool[i]),sourceUrl:'https://commandcode.ai/models/'+row.slug};
        if(Number.isFinite(row.intelligenceIndex)&&revision)route.catalogueIntelligence={value:row.intelligenceIndex,revision,sourceUrl:route.sourceUrl,effort:null,usage:'Historical provider report; never used as a current observation'};
        if(models.has(name)&&JSON.stringify(models.get(name))!==JSON.stringify(route))throw Error('Ambiguous Command Code route: '+name);
        models.set(name,route);
      }
    }
  }
  if(!models.size)throw Error('Command Code route capability directory unavailable');
  return models;
}
export async function collectRouteDirectory(){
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
    try{return routeDirectory(await get(new URL(path,url)));}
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
export function selectRouteObservation(original,variants,route){
  if(!original?.id)return original;
  if(!route.efforts.length&&route.reasoning)return original;
  const allowed=variants.filter(v=>v.release===original.release&&compatibleEffort(v,route));
  if(compatibleEffort(original,route)&&intelligenceEvidence(original))return original;
  const ordered=allowed.sort((a,b)=>effortOrder.indexOf(b.effort)-effortOrder.indexOf(a.effort)||a.slug.localeCompare(b.slug));
  return ordered.find(v=>intelligenceEvidence(v))??(compatibleEffort(original,route)?original:ordered[0])??null;
}
