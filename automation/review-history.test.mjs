import {test} from "node:test";
import assert from "node:assert/strict";
import {appendReview,replayHistory,exportReview,restoreReview,evidenceId,carryReview} from "../frontend/evidence.mjs";
const e={chainId:1,txHash:"0x"+"a".repeat(64),logIndex:0};
const state={events:[e],integrity:"a".repeat(64),height:8,scope:"b".repeat(64)};
const id=evidenceId(e),t="2026-01-01T00:00:00.000Z";
const opened=()=>appendReview(state,[],id,"investigating","Review",t);
test("history restores investigate, resolve and reopen in order",async()=>{
 let h=opened();h=appendReview(state,h,id,"resolved","Authorized change",t);
 h=appendReview(state,h,id,"investigating","New context",t);
 const archive=await exportReview(state,h),restored=await restoreReview(state,JSON.parse(JSON.stringify(archive)));
 assert.equal(restored.history.length,3);assert.equal(restored.reviews.get(id).status,"investigating");
 assert.equal(archive.summary.confirmedIncidents,null);
});
test("rejects foreign event, invalid sequence, invalid timestamp and transition",()=>{
 assert.throws(()=>appendReview(state,[],"foreign","investigating","",t));
 assert.throws(()=>appendReview(state,[],id,"resolved","reason",t));
 assert.throws(()=>appendReview(state,[],id,"investigating","","invalid"));
 assert.throws(()=>replayHistory(state,[{...opened()[0],sequence:2}]));
});
test("rejects archives from other checkpoints or tampered history",async()=>{
 const archive=await exportReview(state,opened());
 await assert.rejects(restoreReview({...state,height:9},archive),/different checkpoint/);
 await assert.rejects(restoreReview(state,{...archive,history:[{...archive.history[0],note:"Changed"}]}),/checksum/);
 await assert.rejects(restoreReview(state,{...archive,summary:{}}),/summary/);
});

test("review history carries only to compatible evidence extensions",async()=>{
  const prior={...state,blockHash:"0x"+"c".repeat(64),events:[{...e,blockNumber:8,blockHash:"0x"+"c".repeat(64)}]};
  const added={...e,txHash:"0x"+"d".repeat(64),blockNumber:9,blockHash:"0x"+"d".repeat(64)};
  const next={...prior,height:9,blockHash:added.blockHash,integrity:"d".repeat(64),events:[...prior.events,added]};
  const h=appendReview(prior,[],id,"investigating","Review",t);
  const carried=carryReview(prior,next,h);
  assert.deepEqual(carried.history,h);
  assert.equal(carried.reviews.get(id).status,"investigating");
  assert.equal(carried.reviews.has(evidenceId(added)),false);
  const restored=await restoreReview(next,await exportReview(next,carried.history));
  assert.equal(restored.reviews.get(id).status,"investigating");
  for(const invalid of [
    {...next,scope:"e".repeat(64)},
    {...next,height:7},
    {...prior,integrity:"e".repeat(64)},
    {...next,events:[added]},
    {...next,events:[{...prior.events[0],blockNumber:7},added]},
    {...next,events:[...prior.events,{...added,blockNumber:8}]}
  ])assert.throws(()=>carryReview(prior,invalid,h),/compatible evidence extension/);
  assert.deepEqual(carryReview(prior,prior,h).history,h);
});
