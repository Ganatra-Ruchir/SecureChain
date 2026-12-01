const hash=/^0x[0-9a-f]{64}$/;
const address=/^0x[0-9a-f]{40}$/;
const kinds=new Set(["ownership_changed","contract_paused","contract_upgraded"]);
const statuses=new Set(["review_required","investigating","resolved"]);
export const evidenceId=e=>[e.chainId,e.txHash,e.logIndex].join(":");
export async function inspectCheckpoint(state){
  if(state?.version!==1||typeof state.scope!=="string"||!/^[a-f0-9]{64}$/.test(state.scope)||
     !Number.isSafeInteger(state.height)||state.height<0||!hash.test(state.blockHash)||
     !Array.isArray(state.events)||state.events.length>50000||typeof state.integrity!=="string")
    throw Error("Unsupported checkpoint format");
  const ids=new Set();
  for(const e of state.events){
    if(!e||!Number.isSafeInteger(e.chainId)||e.chainId<1||!address.test(e.contract)||
       !hash.test(e.txHash)||!hash.test(e.blockHash)||!Number.isSafeInteger(e.logIndex)||e.logIndex<0||
       !Number.isSafeInteger(e.blockNumber)||e.blockNumber<0||e.blockNumber>state.height||
       (e.blockNumber===state.height&&e.blockHash!==state.blockHash)||!kinds.has(e.kind)||e.finalized!==true||
       !Array.isArray(e.topics)||e.topics.length<1||e.topics.length>4||!e.topics.every(t=>typeof t==="string"&&hash.test(t))||
       typeof e.data!=="string"||!/^0x(?:[a-f0-9]{2}){0,4096}$/.test(e.data)||
       ids.has(evidenceId(e)))throw Error("Malformed or duplicate evidence");
    ids.add(evidenceId(e));
  }
  const bytes=new TextEncoder().encode(JSON.stringify([state.scope,state.height,state.blockHash,state.events]));
  const checksum=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
  if(checksum!==state.integrity)throw Error("Checkpoint checksum mismatch");
  return state;
}
export function reviewTransition(current,next,note){
  if(!statuses.has(current)||!statuses.has(next)||typeof note!=="string"||note.trim().length>500||
      (next==="resolved"&&(!note.trim()||current!=="investigating"))||
      (current==="resolved"&&next!=="investigating")||
      (current==="review_required"&&next!=="investigating")||
      (current==="investigating"&&next!=="resolved"))
    throw Error("Invalid review transition; investigate before resolving and record a reason");
  return {status:next,note:note.trim()};
}
export function evidenceSummary(events,reviews=new Map()){
  const counts={review_required:0,investigating:0,resolved:0};
  for(const e of events)counts[reviews.get(evidenceId(e))?.status??"review_required"]++;
  return {total:events.length,...counts,confirmedIncidents:null};
}
export function filterEvidence(events,{query="",kind="all",status="all",reviews=new Map()}={}){
  const q=query.trim().toLowerCase();
  return events.filter(e=>(kind==="all"||e.kind===kind)&&
    (status==="all"||(reviews.get(evidenceId(e))?.status??"review_required")===status)&&
    (!q||[e.contract,e.txHash,String(e.blockNumber),String(e.chainId)].some(x=>x.toLowerCase().includes(q))));
}
export function makePolicy(chainId,contracts,topic,kind){
  const n=Number(chainId);
  const list=[...new Set(contracts.split(/\s+/).filter(Boolean).map(x=>x.toLowerCase()))];
  topic=topic.trim().toLowerCase();
  if(!Number.isSafeInteger(n)||n<1||!list.length||list.length>100||!list.every(x=>address.test(x))||!hash.test(topic)||!kinds.has(kind))
    throw Error("Enter a positive chain ID, valid contract addresses and a 32-byte event topic");
  return {chainId:n,contracts:list,events:[{topic,kind}]};
}
