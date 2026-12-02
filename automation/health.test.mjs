import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,readdir,rm,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {runMonitor} from "./monitor.mjs";
import {FinalityPending} from "./finality.mjs";
import {createMonitorHealth,inspectMonitorHealth} from "./health.mjs";
const h=n=>"0x"+n.toString(16).padStart(64,"0");
const cp={version:1,scope:"a".repeat(64),height:8,blockHash:h(8),events:[]};
cp.integrity=createHash("sha256").update(JSON.stringify([cp.scope,cp.height,cp.blockHash,cp.events])).digest("hex");
const result={scope:cp.scope,checkpointIntegrity:cp.integrity,height:8,finalizedThrough:10,remainingReportedFinalizedBlocks:2,newEvents:0,totalEvents:0,privateEndpoint:"PRIVATE_ENDPOINT"};
const config={checkpoint:"state.json",policy:{},startHeight:0,primary:"https://a.example.org",witness:"https://b.example.org",cycles:2,intervalMs:1000};
const read=async p=>JSON.parse(await readFile(p,"utf8"));
async function fixture(fn){const dir=await mkdtemp(join(tmpdir(),"securechain-health-"));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
test("monitor history persists advance and waiting, excludes raw details and binds checkpoint",()=>fixture(async dir=>{
  let calls=0;
  const run=await runMonitor({...config,healthDirectory:dir},{scan:async()=>{if(++calls===1)return result;throw new FinalityPending(9,8);},delay:async()=>{}});
  const history=await read(run.healthPath),s=await inspectMonitorHealth(history,cp);
  assert.equal(s.state,"cycles_recorded");assert.equal(s.advanced,1);assert.equal(s.waiting,1);
  assert.equal(s.checkpointMatch,"matches_recorded_advance");assert.equal(s.liveProviderStatus,"unknown_offline");
  assert.equal(JSON.stringify(history).includes("PRIVATE_ENDPOINT"),false);
  const newer={...cp,height:9,blockHash:h(9)};
  newer.integrity=createHash("sha256").update(JSON.stringify([newer.scope,newer.height,newer.blockHash,newer.events])).digest("hex");
  assert.equal((await inspectMonitorHealth(history,newer)).checkpointMatch,"differs_from_recorded_advance");
  const second=await createMonitorHealth(dir,1);assert.notEqual(second.path,run.healthPath);
  assert.deepEqual(await read(run.healthPath),history);
}));
test("hard stop and incomplete scan remain distinct without leaking error strings",()=>fixture(async dir=>{
  await assert.rejects(runMonitor({...config,healthDirectory:dir},{scan:async()=>{throw Error("PRIVATE_FAILURE")},delay:async()=>assert.fail()}),/PRIVATE_FAILURE/);
  const [name]=await readdir(dir);const history=await read(join(dir,name));
  assert.equal((await inspectMonitorHealth(history)).state,"scan_stopped");assert.equal(JSON.stringify(history).includes("PRIVATE_FAILURE"),false);
  const pending=await createMonitorHealth(dir,2);await pending.record(1,"scan_started");
  assert.equal((await inspectMonitorHealth(await read(pending.path))).state,"scan_result_missing");
  await assert.rejects(pending.record(2,"scan_started"),/Invalid monitor health/);
  assert.equal((await inspectMonitorHealth(await read(pending.path))).state,"scan_result_missing");
}));
test("history rejects corruption, rehashed invalid sequence, unsafe path and invalid metrics",()=>fixture(async dir=>{
  const run=await createMonitorHealth(dir,1);await run.record(1,"scan_started");
  await assert.rejects(run.record(1,"checkpoint_advanced",{...result,remainingReportedFinalizedBlocks:99}),/Invalid monitor health/);
  await run.record(1,"checkpoint_advanced",result);
  const history=await read(run.path),bad=structuredClone(history);bad.records[1].height=99;
  await assert.rejects(inspectMonitorHealth(bad),/Invalid monitor health/);
  const {integrity,...body}=bad;bad.integrity=createHash("sha256").update(JSON.stringify(body)).digest("hex");
  await assert.rejects(inspectMonitorHealth(bad),/Invalid monitor health/);
  const alias=join(dir,"alias");await symlink(dir,alias);
  await assert.rejects(createMonitorHealth(alias,1),/private directory/);
  let called=false;await assert.rejects(runMonitor({...config,healthDirectory:join(dir,"missing")},{scan:async()=>{called=true;}}));
  assert.equal(called,false);
}));

test("shared health validator distinguishes selected checkpoint metadata and missing outcomes",async()=>{
  const {inspectHealthHistory,compareHealthCheckpoint}=await import("../frontend/health.mjs");
  await fixture(async dir=>{
    const run=await createMonitorHealth(dir,2);
    await run.record(1,"scan_started");await run.record(1,"checkpoint_advanced",result);await run.record(2,"scan_started");
    const history=await read(run.path),summary=await inspectHealthHistory(history);
    assert.equal(summary.state,"scan_result_missing");
    assert.equal(compareHealthCheckpoint(summary,null),"no_checkpoint");
    assert.equal(compareHealthCheckpoint(summary,cp),"matches_recorded_advance");
    assert.equal(compareHealthCheckpoint(summary,{...cp,scope:"b".repeat(64)}),"differs_from_recorded_advance");
    summary.latestAdvance.height=999;
    assert.equal(history.records[1].height,8);
  });
});
