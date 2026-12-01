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
  const ids=new Set(), positions=new Set(), blockHashes=new Map([[state.height,state.blockHash]]), blockHeights=new Map([[state.blockHash,state.height]]), transactions=new Map();
  let chain=null;
  for(const e of state.events){
    if(!e||!Number.isSafeInteger(e.chainId)||e.chainId<1||!address.test(e.contract)||
       !hash.test(e.txHash)||!hash.test(e.blockHash)||!Number.isSafeInteger(e.logIndex)||e.logIndex<0||
       !Number.isSafeInteger(e.blockNumber)||e.blockNumber<0||e.blockNumber>state.height||
       (e.blockNumber===state.height&&e.blockHash!==state.blockHash)||!kinds.has(e.kind)||e.finalized!==true||
       !Array.isArray(e.topics)||e.topics.length<1||e.topics.length>4||!e.topics.every(t=>typeof t==="string"&&hash.test(t))||
       typeof e.data!=="string"||!/^0x(?:[a-f0-9]{2}){0,4096}$/.test(e.data)||
       ids.has(evidenceId(e)))throw Error("Malformed or duplicate evidence");
    const position=e.blockNumber+":"+e.logIndex;
    if((chain!==null&&chain!==e.chainId)||positions.has(position)||
       (blockHashes.has(e.blockNumber)&&blockHashes.get(e.blockNumber)!==e.blockHash)||
       (blockHeights.has(e.blockHash)&&blockHeights.get(e.blockHash)!==e.blockNumber)||
       (transactions.has(e.txHash)&&transactions.get(e.txHash)!==e.blockNumber))
      throw Error("Contradictory checkpoint evidence");
    chain=e.chainId;positions.add(position);blockHashes.set(e.blockNumber,e.blockHash);
    blockHeights.set(e.blockHash,e.blockNumber);transactions.set(e.txHash,e.blockNumber);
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
  if(!Number.isSafeInteger(n)||n<1||!list.length||list.length>100||!list.every(x=>address.test(x)))
    throw Error("Enter a positive chain ID and valid authorized contract addresses");
  const input=Array.isArray(topic)?topic:[{topic,kind}];
  if(input.length<1||input.length>3)throw Error("Choose one to three event topics");
  const seen=new Set(),events=input.map(row=>{
    const value=typeof row?.topic==="string"?row.topic.trim().toLowerCase():"";
    if(!hash.test(value)||!kinds.has(row?.kind)||seen.has(value))
      throw Error("Enter unique 32-byte event topics and valid event types");
    seen.add(value);return {topic:value,kind:row.kind};
  });
  return {chainId:n,contracts:list,events};
}

const MAX_HISTORY=10000;
const timestamp=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function replayHistory(state,history){
  if(!Array.isArray(history)||history.length>MAX_HISTORY)throw Error("Invalid review history size");
  const allowed=new Set(state.events.map(evidenceId)),reviews=new Map();
  for(let i=0;i<history.length;i++){
    const row=history[i];
    if(!row||row.sequence!==i+1||!allowed.has(row.id)||!timestamp(row.reviewedAt)||
       row.from!==(reviews.get(row.id)?.status??"review_required"))
      throw Error("Invalid review history sequence or evidence binding");
    const change=reviewTransition(row.from,row.to,row.note);
    if(change.note!==row.note)throw Error("Noncanonical review note");
    reviews.set(row.id,{...change,reviewedAt:row.reviewedAt});
  }
  return reviews;
}
export function appendReview(state,history,id,to,note,reviewedAt=new Date().toISOString()){
  const reviews=replayHistory(state,history);
  const from=reviews.get(id)?.status??"review_required";
  const change=reviewTransition(from,to,note);
  const next=[...history,{sequence:history.length+1,id,from,to:change.status,note:change.note,reviewedAt}];
  replayHistory(state,next);
  return next;
}
async function checksum(value){
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
}
export async function exportReview(state,history){
  const reviews=replayHistory(state,history);
  const payload={version:2,source:"local_operator_review_not_ai",checkpointIntegrity:state.integrity,
    checkpointHeight:state.height,scope:state.scope,history};
  return {...payload,summary:evidenceSummary(state.events,reviews),integrity:await checksum(payload)};
}
export async function restoreReview(state,record){
  if(record?.version!==2||record.source!=="local_operator_review_not_ai"||
     record.checkpointIntegrity!==state.integrity||record.checkpointHeight!==state.height||record.scope!==state.scope)
    throw Error("Review archive belongs to a different checkpoint or format");
  const reviews=replayHistory(state,record.history);
  const payload={version:2,source:record.source,checkpointIntegrity:record.checkpointIntegrity,
    checkpointHeight:record.checkpointHeight,scope:record.scope,history:record.history};
  if(record.integrity!==await checksum(payload))throw Error("Review archive checksum mismatch");
  if(JSON.stringify(record.summary)!==JSON.stringify(evidenceSummary(state.events,reviews)))throw Error("Review archive summary mismatch");
  return {history:record.history,reviews};
}

 // Inputs have already passed inspectCheckpoint. Matching event prefixes are not
 // proof of block ancestry, especially across blocks without matching events.
export function carryReview(previous,next,history){
  if(previous.scope!==next.scope||next.height<previous.height||
     (next.height===previous.height&&next.integrity!==previous.integrity)||
     next.events.length<previous.events.length||
     previous.events.some((event,i)=>JSON.stringify(event)!==JSON.stringify(next.events[i]))||
     next.events.slice(previous.events.length).some(event=>event.blockNumber<=previous.height))
    throw Error("Checkpoint is not a compatible evidence extension; export review and reload to switch workspaces");
  const priorAtHeight=next.events.find(event=>event.blockNumber===previous.height);
  if(priorAtHeight&&priorAtHeight.blockHash!==previous.blockHash)
    throw Error("Previous checkpoint block hash conflicts with imported evidence");
  replayHistory(previous,history);
  return {history:[...history],reviews:replayHistory(next,history)};
}
