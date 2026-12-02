// Local per-run health snapshots. No authentication, live availability or consensus claim.
import {open,rename,unlink,link,lstat} from "node:fs/promises";
import {constants} from "node:fs";
import {join,dirname} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {HEALTH_LIMIT as LIMIT,inspectHealthHistory,inspectMonitorHealth} from "../frontend/health.mjs";
export {inspectMonitorHealth};
const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const fail=()=>{throw Error("Invalid monitor health history");};
async function readBounded(path,limit){
  const f=await open(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
  try{
    const s=await f.stat();if(!s.isFile()||s.size<1||s.size>limit)throw Error("Invalid health input file");
    const b=Buffer.alloc(s.size+1);let n=0;
    while(n<b.length){const {bytesRead}=await f.read(b,n,b.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    const after=await f.stat();
    if(n!==s.size||after.size!==s.size||after.mtimeMs!==s.mtimeMs||after.ctimeMs!==s.ctimeMs)throw Error("Health input changed during read");
    return JSON.parse(b.subarray(0,n).toString("utf8"));
  }finally{await f.close();}
}
async function publish(path,report,exclusive){
  const data=JSON.stringify(report);if(Buffer.byteLength(data)>LIMIT)fail();
  const tmp=path+"."+randomUUID()+".tmp";let created=false;
  try{
    const f=await open(tmp,"wx",0o600);created=true;
    try{await f.writeFile(data);await f.sync();}finally{await f.close();}
    if(exclusive)await link(tmp,path);else await rename(tmp,path);
    const d=await open(dirname(path),"r");try{await d.sync();}finally{await d.close();}
  }finally{if(created)await unlink(tmp).catch(e=>{if(e.code!=="ENOENT")throw e;});}
}
export async function createMonitorHealth(directory,cycles){
  if(typeof directory!=="string"||!directory.trim()||!(await lstat(directory)).isDirectory())throw Error("Health directory must be an existing private directory");
  const runId=randomUUID(),path=join(directory,"monitor-"+runId+".local-health.json");
  let body={version:1,runId,cycles,records:[]},writing=false;
  const sealed=b=>({...b,integrity:digest(b)});
  await inspectHealthHistory(sealed(body));await publish(path,sealed(body),true);
  return {path,async record(cycle,status,result={}){
    if(writing)throw Error("Concurrent health write");
    writing=true;
    try{
      const r={cycle,at:new Date().toISOString(),status};
      if(status==="checkpoint_advanced")for(const key of ["scope","checkpointIntegrity","height","finalizedThrough","remainingReportedFinalizedBlocks","newEvents","totalEvents"])r[key]=result[key];
      else if(status==="waiting_for_finality"){r.nextHeight=result.nextHeight;r.finalizedThrough=result.finalizedThrough??null;}
      const next={...body,records:[...body.records,r]},report=sealed(next);
      await inspectHealthHistory(report);await publish(path,report,false);body=next;
    }finally{writing=false;}
  }};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  (async()=>{
    const [path,checkpoint,...extra]=process.argv.slice(2);
    if(!path||extra.length)throw Error("Usage: node automation/health.mjs report.json [checkpoint.json]");
    const report=await readBounded(path,LIMIT);
    console.log(JSON.stringify(await inspectMonitorHealth(report,checkpoint?await readBounded(checkpoint,32*1024*1024):undefined),null,2));
  })().catch(()=>{console.error("Health history rejected; inspect local files.");process.exitCode=1;});
}
