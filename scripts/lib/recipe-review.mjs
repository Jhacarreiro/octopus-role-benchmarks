import {load} from 'cheerio';
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015]/g,'-').replace(/[^a-z0-9.:%]+/g,'');
export function routeRecipes(policy){
  const recipes=new Map(policy.recipes.map(r=>[r.model,r]));
  for(const updated of policy.routeRecipeOverrides??[])recipes.set(updated.model,updated);
  return [...recipes.values()].map(r=>({...r,sources:r.sources.map(s=>({...s,claims:policy.routeReviewClaims?.[s.url]??s.claims}))}));
}
export async function reviewSources(recipes,offers,generatedAt){
  const offered=new Set(offers.map(o=>o.name));
  const sources=new Map(),reviews={};
  for(const recipe of recipes.filter(r=>offered.has(r.model))){
    if(!recipe.sources.every(s=>s.claims?.length))continue;
    for(const s of recipe.sources)sources.set(s.url,[...new Set([...(sources.get(s.url)??[]),...s.claims])]);
  }
  const queue=[...sources];
  async function worker(){
    while(queue.length){
      const [url,claims]=queue.shift();
      try{
        const response=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(20000)});
        if(!response.ok)throw Error('HTTP '+response.status);
        const $=load(await response.text());
        $('script,style,noscript').remove();
        const body=normalize($('body').text()+' '+$('meta[name=description]').attr('content'));
        const confirmed=claims.filter(c=>body.includes(normalize(c)));
        reviews[url]={checkedAt:generatedAt,confirmed};
        if(confirmed.length!==claims.length)console.warn('Evidence changed at '+url+': '+claims.filter(c=>!confirmed.includes(c)).join(', '));
      }catch(error){reviews[url]={checkedAt:generatedAt,confirmed:[],error:error.message};console.warn('Evidence unavailable at '+url+': '+error.message);}
    }
  }
  await Promise.all(Array.from({length:5},worker));
  return reviews;
}
export function effectiveRecipes(policy,reviews,generatedAt){
  if(!reviews||!policy?.enabled)return policy;
  const day=generatedAt.slice(0,10);
  return {...policy,recipes:routeRecipes(policy).map(recipe=>{
    if(!recipe.sources.every(s=>s.claims?.length))return recipe;
    const verified=recipe.sources.every(s=>reviews[s.url]?.checkedAt===generatedAt&&s.claims.every(claim=>reviews[s.url]?.confirmed?.includes(claim)));
    if(!verified)return {...recipe,reviewAfter:'1970-01-01'};
    return {...recipe,reviewAfter:day,sources:recipe.sources.map(s=>({...s,capturedAt:day}))};
  })};
}
