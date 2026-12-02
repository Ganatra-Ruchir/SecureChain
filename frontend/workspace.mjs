// Local security operations domain. No network access, signing, or remediation.
// Hash chaining detects accidental corruption; it does not authenticate operators.

import {inspectCheckpoint,evidenceId} from "./evidence.mjs";
const MAX_RECORDS=2000,MAX_CASES=1000,MAX_LINKS=100,MAX_PLANS=200;
const changeKinds=new Set(['ownership_changed','contract_paused','contract_upgraded']);
const changeKey=e=>[e.chainId,e.contract,e.kind,e.txHash].join(':');
const hex=/^[a-f0-9]{64}$/;
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)))),v=>v.toString(16).padStart(2,"0")).join("");
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fail=message=>{throw Error(message);};
const safeText=(v,max)=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/u.test(v);
const caseId=v=>typeof v==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(v);
const severity=new Set(["low","medium","high","critical"]);
const time=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const initial=()=>({checkpoint:null,evidence:new Map(),cases:new Map(),head:null,revision:0,lastTime:null,lastIngestAt:null,plans:new Map(),planKeys:new Map(),changeObservations:new Map()});
function links(v,state){
  if(!Array.isArray(v)||!v.length||v.length>MAX_LINKS||new Set(v).size!==v.length||v.some(id=>typeof id!=="string"||!state.evidence.has(id)))
    fail("Case links must reference unique imported evidence");
}
// An operator-declared expectation is not authenticated governance approval.
function classifyChanges(state,events,height){
  const byPlan=new Map();
  for(const e of events){
    const id=evidenceId(e),plan=state.planKeys.get(changeKey(e));
    const eligible=plan?.status==="pending"&&e.blockNumber>=plan.fromHeight&&e.blockNumber<=plan.toHeight;
    const row={id,chainId:e.chainId,contract:e.contract,kind:e.kind,txHash:e.txHash,blockNumber:e.blockNumber,logIndex:e.logIndex,
      classification:"review_required",reason:plan?"outside_active_expectation":"no_prior_expectation",planId:plan?.id??null};
    state.changeObservations.set(id,row);
    if(eligible){const list=byPlan.get(plan.id)??[];list.push(row);byPlan.set(plan.id,list);}
  }
  for(const [id,list] of byPlan){
    const p=state.plans.get(id);
    p.status=list.length===1?"observed_match":"ambiguous";
    p.observedCount=list.length;
    for(const row of list){row.classification=list.length===1?"declared_match":"review_required";row.reason=list.length===1?"exact_prior_expectation":"multiple_matching_logs";}
  }
  for(const p of state.plans.values())if(p.status==="pending"&&height>=p.toHeight)p.status="window_elapsed";
}
function registerChange(state,p,record){
  if(!exact(p,["id","chainId","contract","kind","txHash","fromHeight","toHeight"])||!caseId(p.id)||
    !Number.isSafeInteger(p.chainId)||p.chainId<1||typeof p.contract!=="string"||!/^0x[0-9a-f]{40}$/.test(p.contract)||
    !changeKinds.has(p.kind)||typeof p.txHash!=="string"||!/^0x[0-9a-f]{64}$/.test(p.txHash)||
    !Number.isSafeInteger(p.fromHeight)||!Number.isSafeInteger(p.toHeight)||p.fromHeight<=state.checkpoint.height||
    p.toHeight<p.fromHeight||p.toHeight-p.fromHeight>=256||p.toHeight-state.checkpoint.height>4096||
    state.plans.size>=MAX_PLANS||state.plans.has(p.id)||state.planKeys.has(changeKey(p)))
    fail("Invalid, duplicate, retrospective or excessive change expectation");
  const knownChain=state.checkpoint.events[0]?.chainId;
  if(knownChain!==undefined&&knownChain!==p.chainId)fail("Change expectation chain differs from imported evidence");
  const plan={...p,registeredAt:record.at,registeredHeight:state.checkpoint.height,status:"pending",observedCount:0};
  state.plans.set(p.id,plan);state.planKeys.set(changeKey(p),plan);
}
function changeSummary(state,linked){
  const counts={declared_match:0,review_required:0},planCounts={pending:0,observed_match:0,ambiguous:0,window_elapsed:0,cancelled:0};
  for(const p of state.plans.values())planCounts[p.status]++;
  const queue=[];
  for(const row of state.changeObservations.values()){
    counts[row.classification]++;
    if(row.classification==="review_required")queue.push({...row,linkedToCase:linked.has(row.id)});
  }
  // Ambiguity is a review priority, not an estimate of threat severity.
  queue.sort((a,b)=>Number(a.linkedToCase)-Number(b.linkedToCase)||Number(b.reason==="multiple_matching_logs")-Number(a.reason==="multiple_matching_logs")||b.blockNumber-a.blockNumber||a.logIndex-b.logIndex||a.id.localeCompare(b.id));
  const unlinkedReviewCount=queue.filter(row=>!row.linkedToCase).length;
  const unlinkedAmbiguousCount=queue.filter(row=>!row.linkedToCase&&row.reason==="multiple_matching_logs").length;
  return {source:"local_declared_expectations_not_ai",counts,planCounts,reviewCount:queue.length,unlinkedReviewCount,unlinkedAmbiguousCount,shownReviewCount:Math.min(100,queue.length),
    reviewQueue:queue.slice(0,100),plans:[...state.plans.values()].map(p=>({...p})),
    limitation:"Matches are local operator expectations, not authenticated approval, safe transactions or confirmed threats. Ordering is relative to ledger ingestion, not real-world time. Unmatched evidence requires review."};
}
async function apply(state,record){
  const {type,payload:p,at,actor}=record;
  if(type==="ingest"){
    if(!exact(p,["version","scope","height","blockHash","integrity","events"]))fail("Invalid checkpoint payload");
    const previous=state.checkpoint;
    if(previous&&(p.scope!==previous.scope||p.height<=previous.height||p.events.some(e=>e?.blockNumber<=previous.height)))
      fail("Checkpoint must strictly extend the same evidence scope");
    const next={...p,events:[...(previous?.events??[]),...p.events]};
    await inspectCheckpoint(next);
    classifyChanges(state,p.events,p.height);
    state.checkpoint=next;state.lastIngestAt=at;
    for(const e of p.events)state.evidence.set(evidenceId(e),e);
    return;
  }
  if(!state.checkpoint)fail("Import checkpoint evidence before creating cases");
  if(type==="register_change"){registerChange(state,p,record);return;}
  if(type==="cancel_change"){
    if(!exact(p,["id"])||state.plans.get(p.id)?.status!=="pending")fail("Only pending expectations can be cancelled");
    state.plans.get(p.id).status="cancelled";return;
  }
  if(!caseId(p?.id))fail("Invalid case identifier");
  const prior=state.cases.get(p.id);
  if(type==="create"){
    if(!exact(p,["id","title","severity","evidence"])||prior||state.cases.size>=MAX_CASES||!safeText(p.title,160)||!severity.has(p.severity))
      fail("Invalid or duplicate case");
    links(p.evidence,state);
    state.cases.set(p.id,{id:p.id,title:p.title,severity:p.severity,status:"open",owner:null,evidence:[...p.evidence],createdAt:at,updatedAt:at,history:[{type,actor,at}]});
    return;
  }
  if(!prior)fail("Unknown case");
  if(type==="assign"){
    if(!exact(p,["id","owner"])||!safeText(p.owner,100)||prior.status==="resolved"||prior.owner===p.owner)fail("Invalid assignment");
    prior.owner=p.owner;
  }else if(type==="link"){
    if(!exact(p,["id","evidence"])||prior.status==="resolved")fail("Invalid evidence attachment");
    links(p.evidence,state);
    if(p.evidence.some(id=>prior.evidence.includes(id))||prior.evidence.length+p.evidence.length>MAX_LINKS)fail("Duplicate or excessive case links");
    prior.evidence.push(...p.evidence);
  }else if(type==="transition"){
    if(!exact(p,["id","to","reason"])||!safeText(p.reason,500))fail("Transition requires a bounded reason");
    const allowed={open:"investigating",investigating:"resolved",resolved:"investigating"};
    if(p.to!==allowed[prior.status]||!prior.owner)fail("Invalid transition or missing owner");
    prior.status=p.to;
  }else if(type==="note"){
    if(!exact(p,["id","note"])||!safeText(p.note,500))fail("Invalid case note");
  }else fail("Unknown case operation");
  prior.updatedAt=at;
  prior.history.push({type,actor,at,detail:structuredClone(p)});
}
export async function replayWorkspace(ledger){
  if(!exact(ledger,["version","head","records"])||ledger.version!==1||
     !Array.isArray(ledger.records)||ledger.records.length>MAX_RECORDS||
     !(ledger.head===null||typeof ledger.head==="string"&&hex.test(ledger.head)))fail("Invalid workspace ledger");
  const state=initial();
  for(const r of ledger.records){
    if(!exact(r,["sequence","previous","type","actor","at","payload","hash"])||
       r.sequence!==state.revision+1||r.previous!==state.head||!safeText(r.actor,100)||!time(r.at)||
       (state.lastTime!==null&&r.at<state.lastTime)||typeof r.hash!=="string"||!hex.test(r.hash))
      fail("Invalid ledger sequence, actor or timestamp");
    const {hash,...body}=r;
    if(hash!==await digest(body))fail("Ledger record checksum mismatch");
    await apply(state,r);
    state.head=hash;state.revision=r.sequence;state.lastTime=r.at;
  }
  if(ledger.head!==state.head)fail("Ledger head mismatch");
  return state;
}
export const emptyWorkspace=()=>({version:1,head:null,records:[]});
export async function appendOperation(ledger,command,at=new Date().toISOString()){
  const state=await replayWorkspace(ledger);
  if(!exact(command,["expectedHead","type","actor","payload"])||command.expectedHead!==state.head)
    fail("Workspace revision conflict or invalid command");
  if(!safeText(command.actor,100)||!time(at)||(state.lastTime!==null&&at<state.lastTime)||ledger.records.length>=MAX_RECORDS)
    fail("Invalid actor, time or workspace capacity reached");
  let p=structuredClone(command.payload);
  if(command.type==="ingest"){
    if(!exact(p,["version","scope","height","blockHash","integrity","events"]))fail("Invalid checkpoint payload");
    await inspectCheckpoint(p);
    const prior=state.checkpoint;
    if(prior&&(p.scope!==prior.scope||p.height<=prior.height||p.events.length<prior.events.length||
      prior.events.some((e,i)=>JSON.stringify(e)!==JSON.stringify(p.events[i]))))
      fail("Checkpoint must strictly extend the same evidence scope and prefix");
    p={...p,events:p.events.slice(prior?.events.length??0)};
  }
  const body={sequence:state.revision+1,previous:state.head,type:command.type,actor:command.actor,at,payload:p};
  const record={...body,hash:await digest(body)};
  await apply(state,record);
  return {version:1,head:record.hash,records:[...ledger.records,record]};
}
// Only same-chain, same-transaction co-occurrence is grouped. No inferred
// wallet ownership, attacker identity, causation or threat likelihood.
function correlationSummary(state){
  const groups=new Map(),caseLinks=new Map();
  for(const c of state.cases.values())for(const id of c.evidence){
    const list=caseLinks.get(id)??[];list.push(c.id);caseLinks.set(id,list);
  }
  for(const e of state.evidence.values()){
    const key=e.chainId+":"+e.txHash;
    let g=groups.get(key);
    if(!g){g={key,chainId:e.chainId,txHash:e.txHash,blockNumber:e.blockNumber,contracts:new Set(),kinds:new Set(),events:[],count:0,unlinked:0,cases:new Set()};groups.set(key,g);}
    g.count++;g.contracts.add(e.contract);g.kinds.add(e.kind);
    const id=evidenceId(e),linked=caseLinks.get(id)??[];
    if(!linked.length)g.unlinked++;
    for(const c of linked)g.cases.add(c);
    if(g.events.length<MAX_LINKS)g.events.push({id,contract:e.contract,kind:e.kind,logIndex:e.logIndex});
  }
  const candidates=[...groups.values()].filter(g=>g.contracts.size>1);
  // Work queue ordering, not a severity score: surface unreviewed evidence first.
  candidates.sort((a,b)=>Number(b.unlinked>0)-Number(a.unlinked>0)||b.blockNumber-a.blockNumber||a.key.localeCompare(b.key));
  const limit=100;
  return {method:"same_chain_same_transaction_cross_contract",source:"deterministic_not_ai",
    totalGroups:candidates.length,shownGroups:Math.min(limit,candidates.length),
    groups:candidates.slice(0,limit).map(g=>({key:g.key,chainId:g.chainId,txHash:g.txHash,blockNumber:g.blockNumber,
      contractCount:g.contracts.size,kinds:[...g.kinds].sort(),eventCount:g.count,unlinkedEvidence:g.unlinked,
      caseCount:g.cases.size,caseIds:[...g.cases].sort().slice(0,100),complete:g.count<=MAX_LINKS,
      evidence:g.events.sort((a,b)=>a.logIndex-b.logIndex)})),
    limitation:"Co-occurrence is not proof of a threat or causation. Imported checkpoint checksums do not authenticate authorization or independent finality. Only imported evidence is considered; at most 100 groups and 100 evidence links per group are shown."};
}
export async function workspaceSummary(ledger){
  const s=await replayWorkspace(ledger);
  const counts={open:0,investigating:0,resolved:0};
  for(const c of s.cases.values())counts[c.status]++;
  const linked=new Set([...s.cases.values()].flatMap(c=>c.evidence));
  const changes=changeSummary(s,linked),active=[...s.cases.values()].filter(c=>c.status!=="resolved");
  const triage={source:"deterministic_work_queue_not_ai",unlinkedReviewCount:changes.unlinkedReviewCount,
    unlinkedAmbiguousCount:changes.unlinkedAmbiguousCount,activeUnassigned:active.filter(c=>!c.owner).length,
    activeHighPriority:active.filter(c=>c.severity==="high"||c.severity==="critical").length,
    limitation:"Workload indicators, not threat probabilities. Priority is operator assigned; linked does not mean resolved."};
  return {version:1,head:s.head,revision:s.revision,checkpoint:s.checkpoint?{scope:s.checkpoint.scope,height:s.checkpoint.height,integrity:s.checkpoint.integrity}:null,
    totalEvidence:s.evidence.size,unlinkedEvidence:s.evidence.size-linked.size,counts,
    correlation:correlationSummary(s),changes,triage,
    health:{lastLocalIngestAt:s.lastIngestAt,checkpointHeight:s.checkpoint?.height??null,checkpointIntegrity:s.checkpoint?.integrity??null,
      liveProviderStatus:"unknown_offline",limitation:"Local ingest time is an operator-side ledger timestamp, not chain observation time or proof of freshness."},
    cases:[...s.cases.values()].map(c=>structuredClone(c)),
    limitation:"Local operator assertions; not authenticated identity, independently verified ancestry or confirmed security incidents."};
}

// Case-focused pivot across observed transactions and contract history.
// Only explicit relationships in the verified local ledger are exposed.
export async function caseInvestigation(ledger,id,windowBlocks=64){
  if(!Number.isSafeInteger(windowBlocks)||windowBlocks<0||windowBlocks>256)fail("Invalid investigation block window");
  const s=await replayWorkspace(ledger),c=s.cases.get(id);
  if(!c)fail("Unknown case");
  const linked=new Set(c.evidence),txs=new Set(),contracts=new Map(),caseLinks=new Map();
  const describe=e=>({id:evidenceId(e),chainId:e.chainId,contract:e.contract,txHash:e.txHash,
    blockNumber:e.blockNumber,blockHash:e.blockHash,logIndex:e.logIndex,kind:e.kind});
  const timeline=c.evidence.map(x=>describe(s.evidence.get(x))).sort((a,b)=>a.blockNumber-b.blockNumber||a.logIndex-b.logIndex);
  for(const e of timeline){
    txs.add(e.chainId+":"+e.txHash);
    const key=e.chainId+":"+e.contract,heights=contracts.get(key)??[];
    heights.push(e.blockNumber);contracts.set(key,heights);
  }
  for(const heights of contracts.values())heights.sort((a,b)=>a-b);
  for(const other of s.cases.values())if(other.id!==id)for(const key of other.evidence){
    const ids=caseLinks.get(key)??[];ids.push(other.id);caseLinks.set(key,ids);
  }
  function nearest(heights,n){
    if(!heights)return Infinity;
    let lo=0,hi=heights.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(heights[mid]<n)lo=mid+1;else hi=mid;}
    return Math.min(lo<heights.length?Math.abs(heights[lo]-n):Infinity,lo>0?Math.abs(heights[lo-1]-n):Infinity);
  }
  const candidates=[],related=new Set();
  for(const key of linked)for(const other of caseLinks.get(key)??[])related.add(other);
  for(const e of s.evidence.values()){
    const key=evidenceId(e);if(linked.has(key))continue;
    const sameTx=txs.has(e.chainId+":"+e.txHash),distance=nearest(contracts.get(e.chainId+":"+e.contract),e.blockNumber);
    if(!sameTx&&distance>windowBlocks)continue;
    const otherCases=caseLinks.get(key)??[];
    for(const other of otherCases)related.add(other);
    candidates.push({...describe(e),relation:sameTx?"same_transaction":"same_contract_nearby_block",
      distanceBlocks:Number.isFinite(distance)?distance:null,otherCaseCount:otherCases.length,
      otherCaseIds:otherCases.slice().sort().slice(0,20)});
  }
  candidates.sort((a,b)=>Number(b.relation==="same_transaction")-Number(a.relation==="same_transaction")||
    (a.distanceBlocks??Infinity)-(b.distanceBlocks??Infinity)||b.blockNumber-a.blockNumber||a.logIndex-b.logIndex||a.id.localeCompare(b.id));
  return {source:"deterministic_case_investigation_not_ai",head:s.head,caseId:id,scope:s.checkpoint.scope,
    checkpointHeight:s.checkpoint.height,windowBlocks,timeline,remainingCapacity:MAX_LINKS-linked.size,
    candidateCount:candidates.length,candidates:candidates.slice(0,50),relatedCaseCount:related.size,
    relatedCaseIds:[...related].sort().slice(0,50),
    limitation:"Observed same-transaction or nearby same-contract logs are review leads, not causation or threat scores. No live lookup or authenticated provenance. At most 50 leads and related cases displayed."};
}
