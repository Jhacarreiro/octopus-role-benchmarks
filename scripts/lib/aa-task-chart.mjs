import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';

export const chartUrl='https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index';

function executable(){
  if(process.env.AA_CHROMIUM_PATH)return process.env.AA_CHROMIUM_PATH;
  const candidates=[chromium.executablePath(),'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome'];
  const root=process.env.PLAYWRIGHT_BROWSERS_PATH;
  if(root&&fs.existsSync(root)){
    const builds=fs.readdirSync(root).filter(name=>/^chromium-\d+$/.test(name)).sort((a,b)=>Number(b.slice(9))-Number(a.slice(9)));
    for(const build of builds)for(const dir of ['chrome-linux64','chrome-linux'])candidates.push(path.join(root,build,dir,'chrome'));
  }
  const found=candidates.find(file=>fs.existsSync(file));
  if(!found)throw Error('AA task chart requires Chromium. Set AA_CHROMIUM_PATH to an installed browser.');
  return found;
}

// Read only the public evaluation chart's loaded model directory in a fresh browser.
function publicDirectory(keys){
  const node=document.querySelector('main')??document.body;
  const fiber=node&&Object.keys(node).find(k=>k.startsWith('__reactFiber$'));
  if(!fiber)return false;
  let root=node[fiber];
  while(root.return)root=root.return;
  let rows=[];
  const visited=new Set();
  function inspect(value){
    if(!value||typeof value!=='object'||visited.has(value))return;
    visited.add(value);
    if(Array.isArray(value)){
      if(value.length>rows.length&&value[0]&&Object.hasOwn(value[0],'canonicalEvalTokenCounts'))rows=value;
      else if(value.length<100)for(const item of value)inspect(item);
      return;
    }
    if(value.$$typeof||value.nodeType||('tag' in value&&'return' in value))return;
    for(const [key,item] of Object.entries(value)){
      if(!['stateNode','children','_owner','alternate','return','child','sibling','deps','_debugOwner'].includes(key))inspect(item);
    }
  }
  const queue=[root];
  while(queue.length){
    const fiber=queue.pop();
    if(fiber.child)queue.push(fiber.child);
    if(fiber.sibling)queue.push(fiber.sibling);
    if(fiber.memoizedProps?.initialModels||fiber.memoizedProps?.value?.allModels){
      inspect(fiber.memoizedProps);inspect(fiber.memoizedState);inspect(fiber.alternate?.memoizedState);
    }
  }
  if(rows.length<100)return false; // The initial chart preview contains only a few selected models.
  return rows.map(v=>({id:v.id,slug:v.slug,name:v.name,release:v.release?.slug??null,effort:v.effort?.slug??null,
    reasoning:typeof v.isReasoning==='boolean'?v.isReasoning:null,cacheHitRate:v.cacheHitRate??null,
    counts:Object.fromEntries(keys.filter(k=>v.canonicalEvalTokenCounts?.[k]).map(k=>{
      const b=v.canonicalEvalTokenCounts[k];
      return [k,Object.fromEntries(['input','answer','reasoning','cacheableInput'].filter(f=>Object.hasOwn(b,f)).map(f=>[f,b[f]]))];
    }))}));
}

export async function collectTaskChart(keys){
  const browser=await chromium.launch({executablePath:executable(),headless:true,timeout:20000});
  try{
    const page=await browser.newPage();
    await page.goto(chartUrl,{waitUntil:'domcontentloaded',timeout:45000});
    const result=await page.waitForFunction(publicDirectory,keys,{polling:600,timeout:45000});
    const rows=await result.jsonValue();
    if(rows.some(r=>!r.id||!r.slug)||new Set(rows.map(r=>r.id)).size!==rows.length||new Set(rows.map(r=>r.slug)).size!==rows.length)throw Error('Invalid AA task chart identities');
    return {version:2,capturedAt:new Date().toISOString(),sourceUrl:chartUrl,rows};
  }finally{await browser.close();}
}
