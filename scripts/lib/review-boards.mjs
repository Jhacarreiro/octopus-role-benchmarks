import {load} from 'cheerio';

export const vercelUrl='https://vercel.com/ai-gateway/leaderboards/deepsecbench';
export const cweUrl='https://cwe-bench.com/';
const clean=text=>text.replace(/\s+/g,' ').trim();
const percent=value=>Number.isFinite(value)&&value>=0&&value<=100;
function points(value){
  if(typeof value!=='string'||!/^\d+(?:\.\d+)?$/.test(value)||!percent(+value))
    throw Error('Invalid review leaderboard percentage');
  return +value;
}

export function parseVercel(html){
  const $=load(html);
  const table=$('table').filter((_,t)=>$(t).find('thead th').map((_,th)=>clean($(th).text())).get().join('|')==='#|Model|Score|Recall|Precision|FP|Cost|Total time|Tokens (K)|Harness');
  if(table.length!==1)throw Error('Missing DeepsecBench results table');
  return table.find('tbody tr').toArray().map(tr=>{
    const cells=$(tr).find('td'),link=cells.eq(1).find('a');
    const id=clean(link.children('span').last().text());
    const effort=clean(link.find('span span').text());
    if(!id||link.attr('href')!=='/ai-gateway/models/'+id||!effort)throw Error('Ambiguous DeepsecBench configuration');
    const score=points(clean(cells.eq(2).text()));
    const [recall,precision]=[3,4].map(i=>points(clean(cells.eq(i).text()).replace(/%$/,'')));
    return {id,effort,score,recall,precision,harness:clean(cells.last().text())};
  });
}

export function parseCwe(html){
  const $=load(html);
  $('script,style').remove();
  const description=clean($('body').text()),table=$('#leaderboard table');
  const date=description.match(/Results as of ([A-Za-z]+ \d+, \d{4}), on all 250 tasks, public and held-out/);
  if(!date||!description.includes('four rollouts on each of the 250 tasks, at high reasoning')||
     table.length!==1||!clean(table.find('thead').text()).includes('Pass@1'))
    throw Error('CWE-bench combined v2 protocol not verified');
  const rows=table.find('tbody tr[data-model]').toArray().map(tr=>{
    const item=$(tr),cells=item.find('td');
    const label=clean(cells.eq(1).text());
    const score=points(item.attr('data-p1-all'));
    if(clean(item.find('[data-k=p1]').text())!==score.toFixed(1)+'%')throw Error('Conflicting CWE-bench result for '+label);
    return {id:label,effort:'high',score,harness:clean(cells.eq(2).text())};
  });
  // An individual setting which conflicts with the board-wide one is ambiguous.
  return {asOf:date[1],rows:rows.filter(r=>!(/\((?:low|medium|xhigh|max|default)\)/i.test(r.id)))};
}

export function indexReviewBoard(board,source){
  if(!Number.isFinite(Date.parse(board?.capturedAt))||!Array.isArray(board.rows)||!board.rows.length)
    throw Error('Missing '+source+' review leaderboard');
  if(source==='cwe'&&!Number.isFinite(Date.parse(board.asOf)))throw Error('Missing CWE-bench release date');
  const rows=new Map();
  for(const row of board.rows){
    const {id,score,harness,effort}=row,key=id+'@'+effort;
    if(!id||!harness||!effort||!percent(score)||rows.has(key)||(source==='cwe'&&effort!=='high'))
      throw Error('Invalid or duplicate '+source+' result for '+key);
    if(source==='vercel'){
      const {recall:r,precision:p}=row;
      // The publisher rounds precision and recall to one decimal place.
      const f2=r&&p?5*p*r/(4*p+r):0;
      if(!percent(r)||!percent(p)||Math.abs(score-f2)>.1)throw Error('Inconsistent DeepsecBench F2 for '+key);
    }
    rows.set(key,row);
  }
  return rows;
}

async function readBoard(request,url,parse){
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await request(url,{signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error('HTTP '+response.status);
      const data=parse(await response.text());
      return {...data,capturedAt:new Date().toISOString()};
    }catch(error){
      if(attempt)throw Error('Review leaderboard '+url+' unavailable: '+error.message);
    }
  }
}

export async function collectReviewBoards(request=fetch){
  const [vercel,cwe]=await Promise.all([
    readBoard(request,vercelUrl,html=>({rows:parseVercel(html)})),
    readBoard(request,cweUrl,parseCwe)
  ]);
  indexReviewBoard(vercel,'vercel');
  indexReviewBoard(cwe,'cwe');
  return {vercel,cwe};
}
