import fs from 'node:fs';
const lineups=JSON.parse(fs.readFileSync(new URL('../site/data/lineups.json',import.meta.url),'utf8'));
const snapshot=JSON.parse(fs.readFileSync(new URL('../site/data/latest.json',import.meta.url),'utf8'));
const vendors=new Map(snapshot.models.map(m=>[m.name,m.routeCapabilities?.vendor]));
for(const [mode,payload] of Object.entries(lineups.modes||{})){
  const s=payload.selections||{};
  const countVendors=selections=>{
    const counts=new Map();
    for(const pick of Object.values(selections)){
      const vendor=vendors.get(pick.model);
      if(!vendor||pick.vendor&&pick.vendor!==vendor)throw Error(mode+': missing or conflicting vendor for '+pick.model);
      const key=vendor.trim().toLowerCase();
      counts.set(key,(counts.get(key)??0)+1);
      if(counts.get(key)>lineups.policy.maxSeatsPerVendor)throw Error(mode+': vendor exceeds seat limit: '+vendor);
    }
  };
  if(!Number.isInteger(lineups.policy.maxSeatsPerVendor))throw Error('Missing published vendor limit');
  for(const pick of Object.values(s))if(!pick.vendor)throw Error(mode+': missing published vendor for '+pick.model);
  countVendors(s);
  if(payload.postSelectionOptimization)countVendors(payload.postSelectionOptimization.initialSelections);
  const reviewer=s['code-reviewer'];
  const implementer=s['implementer'];
  const heavy=s['implementer-heavy'];
  if(!reviewer||!implementer||!heavy) throw new Error(`${mode}: missing coding selections`);
  if(reviewer.family===implementer.family) throw new Error(`${mode}: Code Reviewer family ${reviewer.family} matches Implementer family`);
  if(reviewer.family===heavy.family) throw new Error(`${mode}: Code Reviewer family ${reviewer.family} matches Implementer Heavy family`);
}
console.log('ok: Code Reviewer family is independent from both implementation families');
