import {test} from "node:test";
import assert from "node:assert/strict";
import {appendReview,replayHistory,exportReview,restoreReview,evidenceId} from "../frontend/evidence.mjs";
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
