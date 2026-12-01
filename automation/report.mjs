export function summarize(result) {
 if (!result || !Array.isArray(result.findings) || result.findings.length>10000) throw new TypeError("Invalid findings");
 const counts={ownership_changed:0,contract_paused:0,contract_upgraded:0};
 const chains=new Map();
 for(const f of result.findings){
  if(!f || !Object.hasOwn(counts,f.kind)||!Number.isSafeInteger(f.chainId)||f.chainId<1||f.status!=="review_required")throw new TypeError("Invalid finding");
  counts[f.kind]++;
  chains.set(f.chainId,(chains.get(f.chainId)||0)+1);
 }
 return {schemaVersion:1,source:"caller_supplied_unverified_events",analysis:"deterministic_rules_not_ai",reviewRequired:result.findings.length,confirmedIncidents:null,byKind:counts,byChain:[...chains].sort((a,b)=>a[0]-b[0]).map(([chainId,count])=>({chainId,count})),guidance:"Verify event provenance and authorized administrative intent before classifying incidents."};
}
