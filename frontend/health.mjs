// Shared offline health validator for CLI and browser. No provider connection.
import {inspectCheckpoint} from "./evidence.mjs";
export const HEALTH_LIMIT=256*1024;
const hex=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const hash=v=>typeof v==="string"&&hex.test(v),num=v=>Number.isSafeInteger(v)&&v>=0;
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const time=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(v)))),x=>x.toString(16).padStart(2,"0")).join("");
const fail=()=>{throw Error("Invalid monitor health history");};
export async function inspectHealthHistory(report){
  if(!exact(report,["version","runId","cycles","records","integrity"])||report.version!==1||typeof report.runId!=="string"||!uuid.test(report.runId)||
    !num(report.cycles)||report.cycles<1||report.cycles>100||!Array.isArray(report.records)||report.records.length>2*report.cycles||!hash(report.integrity))fail();
  const {integrity,...body}=report;if(await digest(body)!==integrity)fail();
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
    latestAdvance:latest?{...latest}:null,liveProviderStatus:"unknown_offline",
    limitation:"Local observations and checksum only. Missing results may mean interruption or failed history write; timestamps are local. No authenticated provenance, continuous availability or consensus proof."};
}
export async function inspectMonitorHealth(report,checkpoint){
  const result=await inspectHealthHistory(report);
  if(checkpoint!==undefined){
    await inspectCheckpoint(checkpoint);
    result.checkpointMatch=compareHealthCheckpoint(result,checkpoint);
  }
  return result;
}
// Only pass checkpoint metadata from an already validated checkpoint or ledger.
export function compareHealthCheckpoint(result,checkpoint){
  if(!checkpoint)return "no_checkpoint";
  const a=result.latestAdvance;
  return a===null?"no_recorded_advance":a.scope===checkpoint.scope&&a.checkpointIntegrity===checkpoint.integrity&&a.height===checkpoint.height?"matches_recorded_advance":"differs_from_recorded_advance";
}
