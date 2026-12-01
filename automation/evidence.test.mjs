import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {inspectCheckpoint,evidenceId,reviewTransition,evidenceSummary,filterEvidence,makePolicy} from "../frontend/evidence.mjs";
const h="0x"+"a".repeat(64),c="0x"+"b".repeat(40);
const e={chainId:1,contract:c,txHash:h,logIndex:0,kind:"contract_paused",blockNumber:8,blockHash:h,topics:[h],data:"0x",finalized:true};
function state(events=[e]){
  const s={version:1,scope:"a".repeat(64),height:8,blockHash:h,events};
  s.integrity=createHash("sha256").update(JSON.stringify([s.scope,s.height,s.blockHash,s.events])).digest("hex");return s;
}
test("valid checkpoint checksum and evidence; reject tampering and duplicates",async()=>{
  assert.equal((await inspectCheckpoint(state())).events.length,1);
  await assert.rejects(inspectCheckpoint({...state(),integrity:"wrong"}),/checksum/);
  await assert.rejects(inspectCheckpoint(state([e,e])),/duplicate/);
  await assert.rejects(inspectCheckpoint(state([{...e,finalized:false}])),/Malformed/);
});
test("review lifecycle requires investigation and resolution note",()=>{
  assert.throws(()=>reviewTransition("review_required","resolved","note"));
  assert.throws(()=>reviewTransition("investigating","resolved",""));
  const r=reviewTransition("investigating","resolved","Expected administration");
  assert.equal(r.status,"resolved");
  const reviews=new Map([[evidenceId(e),r]]);
  assert.equal(evidenceSummary([e],reviews).resolved,1);
  assert.equal(evidenceSummary([e],reviews).confirmedIncidents,null);
  assert.equal(filterEvidence([e],{query:c,status:"resolved",reviews}).length,1);
  assert.equal(filterEvidence([e],{kind:"contract_upgraded"}).length,0);
});
test("policy export validates and deduplicates authorized addresses",()=>{
  assert.deepEqual(makePolicy("1",c+" "+c,h,"contract_paused").contracts,[c]);
  assert.throws(()=>makePolicy("0",c,h,"contract_paused"));
  assert.throws(()=>makePolicy("1","bad",h,"contract_paused"));
});
test("checksum-valid contradictory evidence is rejected before analysis",async()=>{
  const other="0x"+"c".repeat(64),third="0x"+"d".repeat(64);
  const earlier={...e,blockNumber:7,blockHash:other,txHash:third};
  for(const events of [
    [e,{...earlier,chainId:2}],
    [e,{...e,txHash:other}],
    [earlier,{...earlier,blockHash:third,logIndex:1}],
    [e,{...earlier,blockHash:h}],
    [e,{...earlier,txHash:h,logIndex:1}]
  ])await assert.rejects(inspectCheckpoint(state(events)),/Contradictory/);
});
test("valid repeated log positions across blocks and multiple logs per transaction are allowed",async()=>{
  const earlier={...e,blockNumber:7,blockHash:"0x"+"c".repeat(64),txHash:"0x"+"d".repeat(64)};
  const valid=state([earlier,e,{...e,logIndex:1}]);
  assert.deepEqual(await inspectCheckpoint(valid),valid);
  assert.deepEqual(await inspectCheckpoint(state([])),state([]));
});

test("multi-event policy matches monitor bounds and rejects ambiguous topics",()=>{
  const other="0x"+"c".repeat(64),third="0x"+"d".repeat(64);
  const entries=[{topic:h,kind:"contract_paused"},{topic:other,kind:"ownership_changed"},{topic:third,kind:"contract_upgraded"}];
  assert.deepEqual(makePolicy("1",c,entries).events,entries);
  assert.throws(()=>makePolicy("1",c,[]),/one to three/);
  assert.throws(()=>makePolicy("1",c,[...entries,entries[0]]),/one to three/);
  assert.throws(()=>makePolicy("1",c,[entries[0],{...entries[1],topic:h.toUpperCase()}]),/unique/);
  assert.throws(()=>makePolicy("1",c,[{topic:other,kind:"unknown"}]),/valid event/);
});
