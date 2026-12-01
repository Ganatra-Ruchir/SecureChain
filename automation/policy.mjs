// Offline normalized event evaluation. No RPC, signing or transaction execution.
const kinds = new Set(["ownership_changed","contract_paused","contract_upgraded"]);
export function evaluate(events, allowedContracts) {
  if (!Array.isArray(events) || events.length > 10000 || !Array.isArray(allowedContracts) || allowedContracts.length > 1000) throw new TypeError("Invalid input or batch limit exceeded");
  const address = /^0x[0-9a-fA-F]{40}$/;
  if (!allowedContracts.every(x => typeof x === "string" && address.test(x))) throw new TypeError("Invalid contract allowlist");
  const allowed = new Set(allowedContracts.map(x => x.toLowerCase()));
  const seen = new Set(), findings = [];
  let rejected = 0, duplicates = 0, ignored = 0;
  for (const e of events) {
    if (!e || !Number.isSafeInteger(e.chainId) || e.chainId < 1 || typeof e.contract !== "string" || !address.test(e.contract) || typeof e.txHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(e.txHash) || !Number.isSafeInteger(e.logIndex) || e.logIndex < 0 || typeof e.kind !== "string" || typeof e.finalized !== "boolean") { rejected++; continue; }
    if (!allowed.has(e.contract.toLowerCase()) || !e.finalized || !kinds.has(e.kind)) { ignored++; continue; }
    const id = [e.chainId,e.txHash.toLowerCase(),e.logIndex].join(":");
    if (seen.has(id)) { duplicates++; continue; }
    seen.add(id);
    findings.push({id,chainId:e.chainId,contract:e.contract.toLowerCase(),kind:e.kind,status:"review_required",message:"Authorized contract administrative event; investigate context before concluding a security incident."});
  }
  return {findings,rejected,duplicates,ignored,source:"caller_supplied_unverified_events"};
}
