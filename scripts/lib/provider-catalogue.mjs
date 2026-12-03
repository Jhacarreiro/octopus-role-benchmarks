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
