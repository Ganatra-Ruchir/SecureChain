// Single-writer local POSIX workspace; never expose this CLI as an HTTP API.
import {open,rename,unlink,link} from "node:fs/promises";
import {constants} from "node:fs";
import {dirname} from "node:path";
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
import {emptyWorkspace,appendOperation,workspaceSummary,replayWorkspace} from "./workspace.mjs";
const LIMIT=32*1024*1024;
async function readBounded(path){
  // POSIX local inputs: do not follow terminal symlinks or wait on named pipes.
  const f=await open(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
  try{
    const s=await f.stat();
    if(!s.isFile()||s.size<1||s.size>LIMIT)throw Error("Invalid local input size");
    const buf=Buffer.alloc(s.size+1);let n=0;
    while(n<buf.length){const {bytesRead}=await f.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    const after=await f.stat();
    if(n!==s.size||after.size!==s.size||after.mtimeMs!==s.mtimeMs||after.ctimeMs!==s.ctimeMs)throw Error("Input changed during read");
    return JSON.parse(buf.subarray(0,n).toString("utf8"));
  }finally{await f.close();}
}
async function writeAtomic(path,value,{exclusive=false}={}){
  const data=JSON.stringify(value);
  if(Buffer.byteLength(data)>LIMIT)throw Error("Workspace capacity reached");
  const temp=path+"."+randomUUID()+".tmp";
  let created=false;
  try{
    const f=await open(temp,"wx",0o600);created=true;
    try{await f.writeFile(data);await f.sync();}finally{await f.close();}
    // Recovery must never overwrite an existing destination, even on a race.
    if(exclusive)await link(temp,path);else await rename(temp,path);
    const dir=await open(dirname(path),"r");
    try{await dir.sync();}finally{await dir.close();}
  }finally{if(created)await unlink(temp).catch(e=>{if(e.code!=="ENOENT")throw e;});}
}
export async function inspectWorkspaceFile(path){
  return workspaceSummary(await readBounded(path));
}
async function withWriterLock(path,fn){
  const lockPath=path+".lock",lock=await open(lockPath,"wx",0o600);
  try{return await fn();}
  finally{try{await lock.close();}finally{await unlink(lockPath);}}
}
export async function initializeWorkspaceFile(path,command,at){
  // Explicit bootstrap only: never interpret a disappeared ledger as empty.
  return withWriterLock(path,async()=>{
    const next=await appendOperation(emptyWorkspace(),command,at);
    const summary=await workspaceSummary(next);
    await writeAtomic(path,next,{exclusive:true});
    return summary;
  });
}
export async function executeWorkspaceFile(path,command,at,anchorPath){
  return withWriterLock(path,async()=>{
    if(typeof anchorPath!=="string"||!anchorPath.trim())
      throw Error("A retained current-head anchor is required for workspace writes");
    const current=await readBounded(path);
    const verification=await verifyWorkspaceAnchor(current,await readBounded(anchorPath));
    if(verification.anchorRevision!==verification.currentRevision)
      throw Error("Retained anchor is not at the current head; review and retain the latest verified head before writing");
    const next=await appendOperation(current,command,at);
    const summary=await workspaceSummary(next);
    await writeAtomic(path,next);
    return summary;
  });
}
// An anchor is useful only when retained outside the mutable ledger's trust boundary.
const hash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
export async function workspaceAnchor(ledger){
  const state=await replayWorkspace(ledger);
  if(!state.checkpoint||!state.revision)throw Error("Cannot anchor an empty workspace");
  return {version:1,scope:state.checkpoint.scope,revision:state.revision,head:state.head};
}
export async function verifyWorkspaceAnchor(ledger,anchor){
  if(!anchor||typeof anchor!=="object"||Array.isArray(anchor)||Object.keys(anchor).length!==4||
     !["version","scope","revision","head"].every(k=>Object.hasOwn(anchor,k))||
     anchor.version!==1||!hash(anchor.scope)||!hash(anchor.head)||
     !Number.isSafeInteger(anchor.revision)||anchor.revision<1||anchor.revision>2000)
    throw Error("Invalid independently retained workspace anchor");
  const current=await workspaceAnchor(ledger);
  if(current.scope!==anchor.scope||current.revision<anchor.revision||
     ledger.records[anchor.revision-1]?.hash!==anchor.head)
    throw Error("Workspace rollback, divergence or scope mismatch against retained anchor");
  return {status:"matches_retained_prefix",anchorRevision:anchor.revision,currentRevision:current.revision,
    scope:current.scope,head:current.head,
    limitation:"Retained prefix match only; anchor provenance and later history are not independently authenticated."};
}
export async function anchorWorkspaceFile(path){
  return workspaceAnchor(await readBounded(path));
}
export async function verifyWorkspaceFile(path,anchorPath){
  return verifyWorkspaceAnchor(await readBounded(path),await readBounded(anchorPath));
}
export async function recoverWorkspaceFile(destination,backupPath,anchorPath){
  // Restore to a NEW file, preserving the damaged original and any live workspace.
  // The same writer lock convention prevents cooperating writers racing recovery.
  const lockPath=destination+".lock",lock=await open(lockPath,"wx",0o600);
  try{
    const backup=await readBounded(backupPath),anchor=await readBounded(anchorPath);
    const verification=await verifyWorkspaceAnchor(backup,anchor);
    const summary=await workspaceSummary(backup);
    await writeAtomic(destination,backup,{exclusive:true});
    return {verification,summary};
  }finally{try{await lock.close();}finally{await unlink(lockPath);}}
}
// Private evidence report: exact retained head required, never export raw log data
// or operator free text by default. This is not an anonymized/public report.
export async function buildCaseReport(ledger,anchor,version=2){
  if(version!==1&&version!==2)throw Error("Unsupported case report version");
  const verification=await verifyWorkspaceAnchor(ledger,anchor);
  if(verification.anchorRevision!==verification.currentRevision)
    throw Error("Case report requires an exact current-head anchor");
  const state=await replayWorkspace(ledger),summary=await workspaceSummary(ledger);
  const payload={version,source:"local_verified_case_report_not_ai",head:state.head,revision:state.revision,
    checkpoint:summary.checkpoint,counts:summary.counts,totalEvidence:summary.totalEvidence,
    unlinkedEvidence:summary.unlinkedEvidence,correlationGroupCount:summary.correlation.totalGroups,
    cases:[...state.cases.values()].sort((a,b)=>a.id.localeCompare(b.id)).map(c=>({
      id:c.id,status:c.status,priority:c.severity,ownerAssigned:c.owner!==null,historyCount:c.history.length,
      evidence:c.evidence.map(id=>{const e=state.evidence.get(id);return {id,chainId:e.chainId,contract:e.contract,
        txHash:e.txHash,logIndex:e.logIndex,blockNumber:e.blockNumber,blockHash:e.blockHash,kind:e.kind};})
    })),
    limitations:["Private report: contract and transaction identifiers remain linkable.",
      "Operator-assigned priority and case status are not confirmed threats.",
      "Anchor match is not authenticated identity, independent finality or authorization.",
      "Free text, actor names, owner names, topics and raw log data intentionally omitted."]};
  // Preserve the exact v1 representation for historical report verification.
  if(version===2){
    payload.operations={
      source:"deterministic_work_queue_not_ai",
      checkpointHeight:summary.health.checkpointHeight,
      localIngestAt:summary.health.lastLocalIngestAt,
      liveProviderStatus:summary.health.liveProviderStatus,
      changeCounts:{...summary.changes.counts},
      expectationCounts:{...summary.changes.planCounts},
      unlinkedReviewCount:summary.triage.unlinkedReviewCount,
      unlinkedAmbiguousCount:summary.triage.unlinkedAmbiguousCount,
      activeUnassigned:summary.triage.activeUnassigned,
      activeHighPriority:summary.triage.activeHighPriority
    };
    payload.limitations.push("Workload counts are not threat scores; linked evidence may still require investigation.",
      "Local ingest time is not chain freshness. Offline provider status is unknown.",
      "Expectation matches are not authenticated approvals. Expectation identifiers and details are omitted.");
  }
  const integrity=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(payload)))),v=>v.toString(16).padStart(2,"0")).join("");
  return {...payload,integrity};
}
export async function reportWorkspaceFile(path,anchorPath,destination){
  const report=await buildCaseReport(await readBounded(path),await readBounded(anchorPath));
  await writeAtomic(destination,report,{exclusive:true});
  return {status:"private_report_created",revision:report.revision,integrity:report.integrity};
}
export async function verifyCaseReport(report,ledger,anchor){
  if(!report||![1,2].includes(report.version))throw Error("Unsupported case report version");
  const expected=await buildCaseReport(ledger,anchor,report.version);
  if(JSON.stringify(report)!==JSON.stringify(expected))throw Error("Case report differs from anchored workspace");
  return {status:"matches_anchored_workspace",revision:expected.revision,integrity:expected.integrity};
}
async function main(){
  const [action,path,input,anchor,...extra]=process.argv.slice(2);
  if(!path||extra.length)throw Error("Invalid workspace arguments");
  let result;
  if(action==="inspect"&&!input&&!anchor)result=await inspectWorkspaceFile(path);
  else if(action==="init"&&input&&!anchor)result=await initializeWorkspaceFile(path,await readBounded(input));
  else if(action==="apply"&&input&&anchor)result=await executeWorkspaceFile(path,await readBounded(input),undefined,anchor);
  else if(action==="anchor"&&!input&&!anchor)result=await anchorWorkspaceFile(path);
  else if(action==="verify"&&input&&!anchor)result=await verifyWorkspaceFile(path,input);
  else if(action==="recover"&&input&&anchor)result=await recoverWorkspaceFile(path,input,anchor);
  else if(action==="report"&&input&&anchor)result=await reportWorkspaceFile(path,input,anchor);
  else if(action==="verify-report"&&input&&anchor)result=await verifyCaseReport(await readBounded(anchor),await readBounded(path),await readBounded(input));
  else throw Error("Usage: inspect|anchor workspace.json; init NEW-workspace.json command.json; apply workspace.json command.json anchor.json; verify workspace.json anchor.json; recover NEW-workspace.json backup.json anchor.json; report|verify-report workspace.json anchor.json report.json");
  console.log(JSON.stringify(result,null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error("Workspace operation failed: "+e.message);process.exitCode=1;});
