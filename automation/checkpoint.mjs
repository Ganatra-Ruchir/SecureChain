import {open, rename, unlink} from "node:fs/promises";
import {dirname} from "node:path";
import {createHash, randomUUID} from "node:crypto";
import {verifyBlock,FinalityPending} from "./finality.mjs";
import {inspectCheckpoint} from "../frontend/evidence.mjs";
const MAX_BYTES=32*1024*1024, MAX_EVENTS=50000;
const hash=/^0x[0-9a-f]{64}$/;
const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const id=e=>[e.chainId,e.txHash,e.logIndex].join(":");
function fingerprint(policy,startHeight){
  return digest([startHeight,policy.chainId,[...new Set(policy.contracts.map(c=>c.toLowerCase()))].sort(),
    policy.events.map(e=>[e.topic.toLowerCase(),e.kind]).sort((a,b)=>a[0].localeCompare(b[0]))]);
}
async function load(path){
  let f;
  try{f=await open(path,"r");}catch(e){if(e.code==="ENOENT")return null;throw e;}
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size>MAX_BYTES)throw new Error("Invalid checkpoint size");
    const buf=Buffer.alloc(stat.size+1);
    let n=0;
    while(n<buf.length){const {bytesRead}=await f.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    if(n!==stat.size)throw new Error("Checkpoint changed during read");
    return JSON.parse(buf.subarray(0,n).toString("utf8"));
  }finally{await f.close();}
}
async function save(path,state){
  const data=JSON.stringify(state);
  if(Buffer.byteLength(data)>MAX_BYTES)throw new Error("Checkpoint capacity reached");
  const tmp=path+"."+randomUUID()+".tmp";
  try{
    const f=await open(tmp,"wx",0o600);
    try{await f.writeFile(data);await f.sync();}finally{await f.close();}
    await rename(tmp,path);
    const dir=await open(dirname(path),"r");
    try{await dir.sync();}finally{await dir.close();}
  }finally{await unlink(tmp).catch(e=>{if(e.code!=="ENOENT")throw e;});}
}
async function validate(state,fp,startHeight,policy){
  if(state?.version!==1||state.scope!==fp||!Number.isSafeInteger(state.height)||
     state.height<startHeight||!hash.test(state.blockHash)||!Array.isArray(state.events)||
     state.events.length>MAX_EVENTS||state.integrity!==digest([state.scope,state.height,state.blockHash,state.events]))
    throw new Error("Invalid checkpoint or changed authorization policy");
  await inspectCheckpoint(state);
  const ids=new Set(), topics=new Map(policy.events.map(e=>[e.topic.toLowerCase(),e.kind]));
  for(const e of state.events){
    if(!e||e.chainId!==policy.chainId||!hash.test(e.txHash)||!hash.test(e.blockHash)||
       !Number.isSafeInteger(e.logIndex)||e.logIndex<0||!Number.isSafeInteger(e.blockNumber)||
       e.blockNumber<startHeight||e.blockNumber>state.height||e.finalized!==true||
       !policy.contracts.some(c=>c.toLowerCase()===e.contract)||topics.get(e.topics[0])!==e.kind||ids.has(id(e)))
      throw new Error("Invalid checkpoint evidence");
    ids.add(id(e));
  }
  return ids;
}
// One block per invocation. Trusted local directory and POSIX filesystem required.
// Exclusive lock fails closed; a crash may leave a lock requiring manual recovery.
export async function scanOnce(path,policy,startHeight,primary,witness){
  if(!Number.isSafeInteger(startHeight)||startHeight<0)throw new Error("Invalid starting height");
  const fp=fingerprint(policy,startHeight);
  const lockPath=path+".lock";
  const lock=await open(lockPath,"wx",0o600);
  try{
    const prior=await load(path);
    let ids=new Set(),height=startHeight;
    if(prior!==null){
      ids=await validate(prior,fp,startHeight,policy);
      let last;
      try{last=await verifyBlock(policy,prior.height,primary,witness);}
      catch(e){if(e instanceof FinalityPending)throw Error("Finality regressed below persisted checkpoint; manual review required");throw e;}
      if(last.blockHash!==prior.blockHash||
         digest(last.events)!==digest(prior.events.filter(e=>e.blockNumber===prior.height)))
        throw new Error("Checkpoint evidence disagreement; manual review required");
      height=prior.height+1;
    }
    const next=await verifyBlock(policy,height,primary,witness);
    if(prior!==null&&next.parentHash!==prior.blockHash)throw new Error("Checkpoint parent hash disagreement; manual review required");
    if(next.events.some(e=>ids.has(id(e))))throw new Error("Repeated event across blocks");
    const events=[...(prior?.events??[]),...next.events];
    if(events.length>MAX_EVENTS)throw new Error("Checkpoint capacity reached");
    const state={version:1,scope:fp,height,blockHash:next.blockHash,events};
    state.integrity=digest([fp,height,state.blockHash,events]);
    await validate(state,fp,startHeight,policy);
    await save(path,state);
    return {height,blockHash:state.blockHash,newEvents:next.events.length,totalEvents:events.length,
      source:next.source};
  }finally{try{await lock.close();}finally{await unlink(lockPath);}}
}
