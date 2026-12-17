export const providerCatalogueUrl = 'https://api.commandcode.ai/provider/v1/models';

// The directory's vendor identifies the model maker across product families and route aliases.
export function vendorKey(model){
  const vendor=model.routeCapabilities?.vendor;
  return typeof vendor==='string'?vendor.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' '):'';
}

export function withinVendorLimit(assign,limit){
  if(limit==null)return true;
  const counts=new Map();
  for(const model of assign.values()){
    const vendor=vendorKey(model);
    if(!vendor)throw Error('Missing Command Code vendor for '+model.name);
    const count=(counts.get(vendor)??0)+1;
    if(count>limit)return false;
    counts.set(vendor,count);
  }
  return true;
}

// Resolve exact display names only. A second ID makes the name ambiguous even
// when only one of those IDs advertises a supported inference endpoint.
export function matchProviderModels(rows, offers) {
  const names = new Set(offers.map(offer => offer.name));
  const matches = new Map();
  for (const row of rows) {
    if (!names.has(row.name)) continue;
    const valid = typeof row.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(row.id) &&
      Array.isArray(row.supported_endpoints) && row.supported_endpoints.some(endpoint =>
        ['/chat/completions', '/responses', '/messages'].includes(endpoint));
    const id = valid ? row.id : null;
    matches.set(row.name, matches.has(row.name) && matches.get(row.name) !== id ? null : id);
  }
  return Object.fromEntries([...matches].filter(([, id]) => id !== null));
}

// Validate every advertised ID, including paid routes superseded in the ranking.
export function bindProviderModels(rows,offers){
  const selected=new Map(), discrepancies=[];
  const byName=Map.groupBy(rows,row=>row.name);
  const groups=Map.groupBy(offers,offer=>offer.name);
  for(const name of byName.keys())if(!groups.has(name))discrepancies.push(name+' absent from Max');
  for(const [name,group] of groups){
    if(group.every(o=>o.mapping?.identityStatus==='external_verified_noncomparable'))continue;
    const available=byName.get(name)??[];
    const matched=new Set();
    if(available.length===0){
      for(const offer of group){
        const route=offer.routeCapabilities;
        const candidates=rows.filter(row=>row.id===route.id&&groups.get(row.name)?.some(o=>o.routeCapabilities?.id===route.id));
        if(candidates.length!==1)continue;
        const [row]=candidates;
        const id=matchProviderModels([row],[{...offer,name:row.name}])[row.name];
        if(typeof id!=='string')continue;
        route.endpoints=row.supported_endpoints;
        matched.add(id);
        if(!selected.has(name)||offer.free)selected.set(name,id);
      }
    }else{
      for(const offer of group){
        const route=offer.routeCapabilities;
        const candidates=available.filter(row=>row.id===route.id||
          (typeof row.id==='string'&&/-\d{8}$/.test(row.id)&&row.id.slice(0,-9)===route.id));
        const id=matchProviderModels(candidates,[offer])[name];
        if(typeof id!=='string')continue;
        route.endpoints=candidates[0].supported_endpoints;
        matched.add(id);
        if(!selected.has(name)||offer.free)selected.set(name,id);
      }
    }
    if(matched.size!==new Set(group.map(o=>o.routeCapabilities.id)).size||available.some(row=>!matched.has(row.id))){
      discrepancies.push(name+' missing or ambiguous in API');
    }
  }
  if(discrepancies.length)throw Error(discrepancies.join(', '));
  return Object.fromEntries(selected);
}
