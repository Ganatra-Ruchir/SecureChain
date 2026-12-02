// Single-writer local POSIX workspace; never expose this CLI as an HTTP API.
import {open,rename,unlink,link} from "node:fs/promises";
import {dirname} from "node:path";
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
import {emptyWorkspace,appendOperation,workspaceSummary,replayWorkspace} from "./workspace.mjs";
const LIMIT=32*1024*1024;
async function readBounded(path){
  const f=await open(path,"r");
  try{
    const s=await f.stat();
    if(!s.isFile()||s.size<1||s.size>LIMIT)throw Error("Invalid local input size");
    const buf=Buffer.alloc(s.size+1);let n=0;
    while(n<buf.length){const {bytesRead}=await f.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    if(n!==s.size)throw Error("Input changed during read");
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
async function load(path){
  try{return await readBounded(path);}catch(e){if(e.code==="ENOENT")return emptyWorkspace();throw e;}
}
export async function inspectWorkspaceFile(path){
  return workspaceSummary(await load(path));
}
export async function executeWorkspaceFile(path,command,at){
  const lockPath=path+".lock",lock=await open(lockPath,"wx",0o600);
  try{
    const next=await appendOperation(await load(path),command,at);
    const summary=await workspaceSummary(next);
    await writeAtomic(path,next);
    return summary;
  }finally{try{await lock.close();}finally{await unlink(lockPath);}}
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
async function main(){
  const [action,path,input,anchor,...extra]=process.argv.slice(2);
  if(!path||extra.length)throw Error("Invalid workspace arguments");
  let result;
  if(action==="inspect"&&!input&&!anchor)result=await inspectWorkspaceFile(path);
  else if(action==="apply"&&input&&!anchor)result=await executeWorkspaceFile(path,await readBounded(input));
  else if(action==="anchor"&&!input&&!anchor)result=await anchorWorkspaceFile(path);
  else if(action==="verify"&&input&&!anchor)result=await verifyWorkspaceFile(path,input);
  else if(action==="recover"&&input&&anchor)result=await recoverWorkspaceFile(path,input,anchor);
  else throw Error("Usage: inspect|anchor workspace.json; apply|verify workspace.json input.json; recover NEW-workspace.json backup.json anchor.json");
  console.log(JSON.stringify(result,null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error("Workspace operation failed: "+e.message);process.exitCode=1;});
