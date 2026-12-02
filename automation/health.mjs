// Local per-run health snapshots. No authentication, live availability or consensus claim.
import {open,rename,unlink,link,lstat} from "node:fs/promises";
import {constants} from "node:fs";
import {join,dirname} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {inspectCheckpoint} from "../frontend/evidence.mjs";
const LIMIT=256*1024,hex=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash=v=>typeof v==="string"&&hex.test(v),num=v=>Number.isSafeInteger(v)&&v>=0;
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const time=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const fail=()=>{throw Error("Invalid monitor health history");};
function inspect(report){
  if(!exact(report,["version","runId","cycles","records","integrity"])||report.version!==1||typeof report.runId!=="string"||!uuid.test(report.runId)||
    !num(report.cycles)||report.cycles<1||report.cycles>100||!Array.isArray(report.records)||report.records.length>2*report.cycles||!hash(report.integrity))fail();
  const {integrity,...body}=report;if(digest(body)!==integrity)fail();
  let latest=null,started=0,advanced=0,waiting=0,stopped=false;
  for(let i=0;i<report.records.length;i++){
    const r=report.records[i],cycle=Math.floor(i/2)+1;
    if(!r||r.cycle!==cycle||!time(r.at)||stopped)fail();
    if(i%2===0){if(!exact(r,["cycle","at","status"])||r.status!=="scan_started")fail();started++;continue;}
    if(r.status==="checkpoint_advanced"){
      if(!exact(r,["cycle","at","status","scope","checkpointIntegrity","height","finalizedThrough","remainingReportedFinalizedBlocks","newEvents","totalEvents"])||
        !hash(r.scope)||!hash(r.checkpointIntegrity)||![r.height,r.finalizedThrough,r.remainingReportedFinalizedBlocks,r.newEvents,r.totalEvents].every(num)||
        r.finalizedThrough-r.height!==r.remainingReportedFinalizedBlocks||r.newEvents>r.totalEvents||r.totalEvents>50000||
        (latest&&(r.scope!==latest.scope||r.height<=latest.height||r.totalEvents<latest.totalEvents)))fail();
      latest=r;advanced++;
    }else if(r.status==="waiting_for_finality"){
      if(!exact(r,["cycle","at","status","nextHeight","finalizedThrough"])||!num(r.nextHeight)||
        !(r.finalizedThrough===null||num(r.finalizedThrough)&&r.finalizedThrough<r.nextHeight))fail();
      waiting++;
    }else if(r.status==="scan_stopped"){
      if(!exact(r,["cycle","at","status"]))fail();stopped=true;
    }else fail();
  }
  const incomplete=report.records.length%2===1;
  return {source:"local_monitor_history_not_live_health",runId:report.runId,plannedCycles:report.cycles,started,advanced,waiting,
    state:stopped?"scan_stopped":incomplete?"scan_result_missing":started===report.cycles?"cycles_recorded":"run_ended_or_not_finished",
    latestAdvance:latest,liveProviderStatus:"unknown_offline",
    limitation:"Local observations and checksum only. Missing results may mean interruption or failed history write; timestamps are local. No authenticated provenance, continuous availability or consensus proof."};
}
export async function inspectMonitorHealth(report,checkpoint){
  const result=inspect(report);
  if(checkpoint!==undefined){
    await inspectCheckpoint(checkpoint);
    const a=result.latestAdvance;
    result.checkpointMatch=a===null?"no_recorded_advance":a.scope===checkpoint.scope&&a.checkpointIntegrity===checkpoint.integrity&&a.height===checkpoint.height?"matches_recorded_advance":"differs_from_recorded_advance";
  }
  return result;
}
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
  inspect(sealed(body));await publish(path,sealed(body),true);
  return {path,async record(cycle,status,result={}){
    if(writing)throw Error("Concurrent health write");
    writing=true;
    try{
      const r={cycle,at:new Date().toISOString(),status};
      if(status==="checkpoint_advanced")for(const key of ["scope","checkpointIntegrity","height","finalizedThrough","remainingReportedFinalizedBlocks","newEvents","totalEvents"])r[key]=result[key];
      else if(status==="waiting_for_finality"){r.nextHeight=result.nextHeight;r.finalizedThrough=result.finalizedThrough??null;}
      const next={...body,records:[...body.records,r]},report=sealed(next);
      inspect(report);await publish(path,report,false);body=next;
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
