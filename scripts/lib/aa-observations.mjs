import {readTaskTelemetry} from './model-task-cost.mjs';
import {declaredSuite} from './aa-index.mjs';
export {intelligenceEvidence} from './aa-index.mjs';

// Parse complete source objects, keeping each reasoning effort independent.
function objectAt(text,start){
  let depth=0,string=false,escape=false;
  for(let i=start;i<text.length;i++){
    const c=text[i];
    if(string){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')string=false;continue;}
    if(c==='"')string=true;
    else if(c==='{')depth++;
    else if(c==='}'&&--depth===0)return JSON.parse(text.slice(start,i+1));
  }
  return null;
}
export function flightText(html){
  const parts=[];
  for(const match of html.matchAll(/self\.__next_f\.push\((\[1,.*?\])\)<\/script>/gs)){
    const item=JSON.parse(match[1]);if(typeof item[1]==='string')parts.push(item[1]);
  }
  return parts.join('');
}
const fields=['intelligenceIndex','intelligenceIndexIsEstimated','scicode','hle','gpqa','lcr','gdpval','briefcaseElo','automationBenchPartialScore','gdpPdfAllPass','terminalBench40','terminalBench41','frontierCode20','hleDiamond','terminalBenchScience','critptAgenticHard','omniscience'];
function canonical(value){
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
function resolveMetadata(row,slug,suite){
  const briefcase=[row.briefcaseElo,row.briefcaseBreakdown?.overall?.elo,row.briefcaseBreakdown?.elo].filter(v=>v!=null);
  if(briefcase.some(v=>!Number.isFinite(v))||briefcase.some(v=>Math.abs(v-briefcase[0])>1e-8))throw new Error(`Conflicting Briefcase scales for ${slug}`);
  const evaluations=row.intelligenceIndexEvaluations??suite?.map(([component,field])=>({
    slug:component,sourceField:field,score:(field==='briefcaseElo'?briefcase[0]:row[field])??null
  }))??[];
  if(!Array.isArray(evaluations)||evaluations.some(e=>typeof e?.slug!=='string'))throw new Error(`Invalid Intelligence evaluation metadata for ${slug}`);
  const ordered=evaluations.map(canonical).sort((a,b)=>a.slug.localeCompare(b.slug)||JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const taskTelemetry=readTaskTelemetry(row);
  return {...(taskTelemetry?{taskTelemetry}:{}),briefcaseElo:briefcase[0]??null,intelligenceIndexEvaluations:ordered,release:row.release?.slug??null,releaseDate:row.releaseDate??null,effort:row.effort?.slug??null,deprecated:row.deprecated===true};
}
export function parseModelObservations(html,slug){
  const text=flightText(html);
  const descriptions=[...new Set([...text.matchAll(/"intelligenceIndexDescription"\s*:\s*("(?:\\.|[^"\\])*")/g)].map(m=>JSON.parse(m[1])))];
  if(descriptions.length>1)throw new Error('Conflicting Intelligence descriptions for '+slug);
  const description=descriptions[0]??null;
  const titles=[...text.matchAll(/"(?:name|evaluationName|title)"\s*:\s*"Artificial Analysis Intelligence Index v([0-9][\w.+-]*)"/g)].map(m=>m[1]);
  const described=/^Artificial Analysis Intelligence Index v(\S+)/.exec(description??'')?.[1];
  const revisions=[...new Set(described?[...titles,described]:titles)];
  if(revisions.length>1)throw new Error('Conflicting Intelligence revisions for '+slug);
  const suite=declaredSuite(description,revisions[0]);
  const quoted=JSON.stringify(slug).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const pattern=new RegExp('\\{(?:"id":"[^"]+",)?"slug":'+quoted,'g');
  const found=[];
  for(const match of text.matchAll(pattern)){
    const row=objectAt(text,match.index);
    if(row?.slug===slug&&Object.hasOwn(row,'scicode')&&Object.hasOwn(row,'intelligenceIndex'))found.push(row);
  }
  if(!found.length)return {slug,sourceUrl:`https://artificialanalysis.ai/models/${slug}`,sourceUnavailableReason:'Exact model/effort object unavailable'};
  const row=found[0];
  const metadata=resolveMetadata(row,slug,suite);
  for(const other of found.slice(1)){
    if(other.id!==row.id||fields.filter(k=>k!=='briefcaseElo').some(key=>(other[key]??null)!==(row[key]??null))||JSON.stringify(resolveMetadata(other,slug,suite))!==JSON.stringify(metadata))throw new Error(`Conflicting AA observations for ${slug}`);
  }
  const evaluations=metadata.intelligenceIndexEvaluations;
  const v5=evaluations.some(e=>e.slug==='frontiercode-2-0')&&evaluations.some(e=>e.slug==='hle-diamond');
  return {slug,id:row.id,name:row.name,release:row.release?.slug??null,effort:row.effort?.slug??null,deprecated:row.deprecated===true,
    ...Object.fromEntries(fields.map(k=>[k,row[k]??null])),...metadata,
    intelligenceIndexVersion:revisions[0]??(v5&&row.intelligenceIndexIsEstimated===false?'5.0':null),
    ...(description===null?{}:{intelligenceIndexDescription:description}),
    intelligenceIndexRevisionSource:revisions.length?'explicit-page-title':null,intelligenceIndexEvaluations:evaluations,
    sourceUrl:`https://artificialanalysis.ai/models/${slug}`};
}

// A release may contain several reasoning modes with independent observations.
export function releaseObservations(html,requested){
  const base=parseModelObservations(html,requested);
  if(!base.id||!base.release)return [base];
  const variants=new Map([[requested,base]]);
  const content=flightText(html);
  for(const match of content.matchAll(/\{"id":"[\w-]+","slug":"([^"]+)","name":/g)){
    if(variants.has(match[1]))continue;
    const row=objectAt(content,match.index);
    if(row?.release?.slug!==base.release||!Object.hasOwn(row,'scicode')||!Object.hasOwn(row,'intelligenceIndex'))continue;
    variants.set(row.slug,parseModelObservations(html,row.slug));
  }
  return [...variants.values()];
}
