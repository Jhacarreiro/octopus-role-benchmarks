// Compare published outcomes only. Keep the score of the held-out release
// and remove every one of its settings from both reference distributions.
import fs from 'node:fs';
import {prepareReview,reviewPercentile} from './lib/security-review.mjs';
const data=JSON.parse(fs.readFileSync(process.argv[2]??'data/latest.json'));
const {panels,pairs,select}=prepareReview(data.securityReviewSources);
const mean=a=>a.reduce((s,n)=>s+n,0)/a.length;
const ranks=a=>a.map(v=>mean(a.map(w=>w===v?0.5:Number(w<v))));
const sd=a=>Math.sqrt(mean(a.map(v=>(v-mean(a))**2)));
function spearman(xs,ys){
  const x=ranks(xs),y=ranks(ys);
  return mean(x.map((v,i)=>(v-mean(x))*(y[i]-mean(y))))/(sd(x)*sd(y));
}
const round=v=>Number(v.toFixed(3));
function heldOut(source,key,points){
  const others=new Map(panels[source]);
  others.delete(key);
  return reviewPercentile(points,others);
}
const groups=Object.groupBy(pairs,p=>p.left+'/'+p.right);
for(const [name,rows] of Object.entries(groups)){
  const gaps=rows.map(({left,id,right,other,x,y})=>heldOut(left,id,x)-heldOut(right,other,y));
  console.log(name,JSON.stringify({settings:rows.length,releases:new Set(rows.map(r=>r.id)).size,
    spearman:round(spearman(rows.map(p=>p.x),rows.map(p=>p.y))),
    meanAbsoluteGap:round(mean(gaps.map(Math.abs))),meanSignedGap:round(mean(gaps))}));
}
const active=data.models.filter(m=>m.modelEligibility?.eligible),used=[],distinct=new Set();
for(const m of active){
  const result=select(m,data.sources.commandCodeMax.providerModels?.[m.name]);
  const role=m.roleScores['security-reviewer'];
  if(Boolean(result)!==(role.status==='valid')||result&&result.score!==role.score)
    throw Error('Review coverage does not match the evidence for '+m.name);
  if(!result)continue;
  const {source,publishedId,effort}=result.record;
  distinct.add([source,publishedId,effort].join('/'));
  used.push(source);
}
const counts=Object.fromEntries(Object.entries(Object.groupBy(used,x=>x)).map(([k,a])=>[k,a.length]));
console.log(JSON.stringify({counts,distinct:distinct.size,measured:used.length,eligible:active.length,
  coverage:round(100*used.length/active.length)}));
