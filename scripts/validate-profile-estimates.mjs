// Mask one measured component at a time. Never use estimated outcomes as labels.
import fs from 'node:fs';
const data=JSON.parse(fs.readFileSync(process.argv[2]??'data/latest.json'));
const active=data.models.filter(m=>m.generationEligibility.eligible&&m.aaModel);
const pool=[...new Map(active.map(m=>[m.aaModel.id,m])).values()];
const anchors=pool.filter(m=>data.roles.every(r=>m.roleScores[r.id].status==='valid'));
const keys=[...new Set(data.roles.flatMap(r=>Object.keys(r.weights??{})))];
const mean=xs=>xs.reduce((s,v)=>s+v,0)/xs.length;
console.log('Complete reference identities',anchors.length);
for(const key of [...keys,"cyberIndex"]){
  const report=[];
  for(const blockVendor of [false,true]){
    const errors=[];
    for(const target of pool){
      const truth=target.benchmarks[key];
      const shared=keys.filter(k=>k!==key&&Number.isFinite(target.benchmarks[k]));
      if(!Number.isFinite(truth)||shared.length<2)continue;
      const candidates=anchors.filter(m=>m.aaModel.id!==target.aaModel.id&&
        (!blockVendor||m.routeCapabilities.vendor!==target.routeCapabilities.vendor));
      const distance=m=>Number(mean(shared.map(k=>Math.abs(target.benchmarks[k]-m.benchmarks[k]))).toFixed(6));
      const near=candidates.sort((a,b)=>distance(a)-distance(b)||a.aaModel.slug.localeCompare(b.aaModel.slug)).slice(0,3);
      if(near.length!==3)continue;
      errors.push(near.map(m=>m.benchmarks[key]).sort((a,b)=>a-b).map(v=>Math.abs(v-truth)));
    }
    report.push([errors.length,...[0,1].map(i=>mean(errors.map(e=>e[i])).toFixed(3))]);
  }
  console.log(key,...report);
}
