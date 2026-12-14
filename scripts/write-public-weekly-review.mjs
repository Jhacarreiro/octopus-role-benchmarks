import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=(rel)=>JSON.parse(fs.readFileSync(path.join(root,rel),"utf8"));
const show=(rel)=>{try{return JSON.parse(execFileSync("git",["show",`HEAD:${rel}`],{cwd:root,encoding:"utf8",maxBuffer:16*1024*1024}))}catch{return null}};
const money=v=>v==null?"—":v===0?"$0":`$${Number(v).toFixed(Number(v)<0.1?4:2)}`;
const pct=(a,b)=>a==null||b==null||a===0?null:(b-a)/a;
const clip=(xs,n=10)=>({shown:xs.slice(0,n),more:Math.max(0,xs.length-n)});
const mapModels=d=>new Map((d?.models||[]).map(m=>[m.name,m]));
const selections=l=>{const out=new Map();for(const [mode,x] of Object.entries(l?.modes||{}))for(const [role,p] of Object.entries(x.selections||{}))out.set(`${mode}|${role}`,p.model);return out};

const oldD=show("data/latest.json"),newD=read("data/latest.json");
const oldL=show("site/data/lineups.json"),newL=read("site/data/lineups.json");
const oldR=show("data/refresh-status.json"),newR=read("data/refresh-status.json");
const a=mapModels(oldD),b=mapModels(newD);
const added=[...b.keys()].filter(n=>!a.has(n)).sort();
const removed=[...a.keys()].filter(n=>!b.has(n)).sort();
const considered=m=>!!m?.modelEligibility?.eligible;
const coverageChanges=[];
for(const name of new Set([...a.keys(),...b.keys()])){
  const old=a.get(name),current=b.get(name);
  if(!old||!current||considered(old)!==considered(current)){
    const status=!current?'removed':!old?'new':considered(current)?'recovered':'lost';
    const reason=!current?'Removed from the verified provider catalog':current.modelEligibility?.reason??'Complete eight-role profile';
    coverageChanges.push({name,status,considered:considered(current),reason});
  }
}
const priceChanges=[];
for(const name of [...a.keys()].filter(n=>b.has(n)).sort()){
  const x=a.get(name),y=b.get(name),parts=[];
  const oldRaw=x.taskEfficiency?.commandCodeCostPerTaskUsd,newRaw=y.taskEfficiency?.commandCodeCostPerTaskUsd;
  const oldAdj=x.taskEfficiency?.planAdjustedCostPerTaskUsd,newAdj=y.taskEfficiency?.planAdjustedCostPerTaskUsd;
  const rawPc=pct(oldRaw,newRaw),adjPc=pct(oldAdj,newAdj);
  if(rawPc!=null&&Math.abs(rawPc)>=0.05)parts.push(`créditos/task ${money(oldRaw)}→${money(newRaw)} (${rawPc>0?"+":""}${(rawPc*100).toFixed(0)}%)`);
  if(adjPc!=null&&Math.abs(adjPc)>=0.05)parts.push(`custo ajustado ${money(oldAdj)}→${money(newAdj)} (${adjPc>0?"+":""}${(adjPc*100).toFixed(0)}%)`);
  if(x.billingCategory!==y.billingCategory)parts.push(`billing ${x.billingCategory??"—"}→${y.billingCategory??"—"}`);
  if(x.discountPercent!==y.discountPercent)parts.push(`desconto ${x.discountPercent??0}%→${y.discountPercent??0}%`);
  if(x.free!==y.free)parts.push(`free ${x.free?"sim":"não"}→${y.free?"sim":"não"}`);
  if(parts.length)priceChanges.push(`• ${name}: ${parts.join("; ")}`);
}
const oldS=selections(oldL),newS=selections(newL),roleChanges=[];
for(const [key,model] of newS){const before=oldS.get(key);if(before&&before!==model){const [mode,role]=key.split("|");roleChanges.push(`• ${mode}/${role}: ${before} → ${model}`)}}
// Several commercial routes can share one measured release.
const releases=new Set();
for(const [name,current] of b){
  if(!current.mapping?.latestCatalogResolved)continue;
  const measured=current.aaModel?.release,previous=a.get(name)?.aaModel?.release;
  if(!/^deepseek-v4-1-flash-\d{4}$/.test(measured))continue;
  const pending=current.mapping.pendingRelease;
  if(previous&&previous!==measured)
    releases.add('• DeepSeek V4.1 Flash — benchmarks atualizados de '+previous.slice(-4)+' para '+measured.slice(-4)+'.');
  if(pending)
    releases.add('• DeepSeek V4.1 Flash — saiu a '+pending.slug.slice(-4)+'. O ranking ainda usa a '+measured.slice(-4)+' enquanto aguardamos resultados comparáveis.');
}
const refreshChanged=JSON.stringify(oldR)!==JSON.stringify(newR);
const material=newR.status==="error"||coverageChanges.length||added.length||removed.length||priceChanges.length||roleChanges.length||releases.size||refreshChanged;
let message="NO_REPLY";
if(newR.status==='error'){
  const lastDate=newR.lastValidatedBenchmark?.date??newR.lastSuccessfulSnapshot?.date??oldD?.benchmarkDate??oldD?.date;
  message=[
    "🧭 Octopus benchmark — revisão semanal",
    "❌ A atualização falhou.",
    newR.errorSummary||"Causa desconhecida.",
    "",
    "Lineups não reavaliadas. Mantêm-se as anteriores.",
    lastDate?"Última atualização válida: "+lastDate:"Data da última atualização válida indisponível."
  ].join("\n");
}else if(material){
  const mode=newR?.mode?` · ${newR.mode}`:"";
  const icon=newR?.status==="success"?"✅":newR?.status==="partial"?"⚠️":"❌";
  const lines=["🧭 Octopus benchmark — revisão semanal",`Snapshot: ${oldD?.date??"—"} → ${newD?.date??"—"}`,`${icon} Refresh: ${newR?.status??"unknown"}${mode}${newR?.message?` — ${newR.message}`:""}`,""];
  if(releases.size)lines.push(...releases,'');
  if(coverageChanges.length){
    const admitted=coverageChanges.filter(x=>x.considered).map(x=>x.name);
    const excluded=coverageChanges.filter(x=>!x.considered).map(x=>x.name);
    if(admitted.length)lines.push('Entraram na comparação: '+admitted.join(', '));
    if(excluded.length)lines.push('Fora da comparação: '+excluded.join(', '));
    lines.push('https://benchmark.gallivanter.biz/data/weekly-review.json','');
  }
  if(added.length||removed.length){lines.push("MODELOS");if(added.length){const {shown,more}=clip(added);lines.push("Entraram:",...shown.map(x=>`+ ${x}`));if(more)lines.push(`… +${more} adicionais`)}if(removed.length){const {shown,more}=clip(removed);lines.push("Saíram:",...shown.map(x=>`- ${x}`));if(more)lines.push(`… +${more} adicionais`)}lines.push("")}
  if(priceChanges.length){const {shown,more}=clip(priceChanges,12);lines.push("PREÇOS / CRÉDITOS",...shown);if(more)lines.push(`… +${more} alterações adicionais`);lines.push("")}
  lines.push("LINEUPS");
  if(roleChanges.length)lines.push(...roleChanges);else lines.push("• Nenhuma alteração efectiva nas lineups.");
  message=lines.join("\n").slice(0,3900);
}
const payload={schemaVersion:1,generatedAt:new Date().toISOString(),snapshotDate:newD.date??null,refresh:newR??null,materialChanges:Boolean(material),coverageChanges,message};
const json=JSON.stringify(payload,null,2)+"\n";
for(const rel of ["data/weekly-review.json","site/data/weekly-review.json"]){const out=path.join(root,rel);fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,json)}
console.log(message);
