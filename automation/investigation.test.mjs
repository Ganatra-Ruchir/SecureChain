import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {emptyWorkspace,appendOperation,caseInvestigation} from "../frontend/workspace.mjs";
import {evidenceId} from "../frontend/evidence.mjs";
const h=n=>"0x"+n.toString(16).padStart(64,"0"),addr=n=>"0x"+n.toString(16).padStart(40,"0"),at="2026-12-02T00:00:00.000Z";
const event=(block,tx,log,contract)=>({chainId:1,contract:addr(contract),txHash:h(tx),logIndex:log,kind:"contract_paused",blockNumber:block,blockHash:h(block),topics:[h(42)],data:"0x",finalized:true});
const add=(l,type,payload)=>appendOperation(l,{expectedHead:l.head,type,actor:"reviewer",payload},at);
async function setup(events,seed){
  const height=Math.max(...events.map(e=>e.blockNumber)),p={version:1,scope:"a".repeat(64),height,blockHash:h(height),events};
  p.integrity=createHash("sha256").update(JSON.stringify([p.scope,p.height,p.blockHash,p.events])).digest("hex");
  let l=await add(emptyWorkspace(),"ingest",p);
  return add(l,"create",{id:"case-1",title:"Investigate change",severity:"high",evidence:[evidenceId(seed)]});
}
test("investigation links exact transaction or bounded same-contract history, never unrelated block proximity",async()=>{
  const seed=event(100,1000,0,1),same=event(100,1000,1,2),before=event(98,998,0,1),after=event(102,1002,0,1),unrelated=event(100,2000,2,3),far=event(400,1400,0,1);
  let l=await setup([seed,same,before,after,unrelated,far],seed);
  l=await add(l,"create",{id:"case-2",title:"Related review",severity:"medium",evidence:[evidenceId(same)]});
  const result=await caseInvestigation(l,"case-1",2);
  assert.equal(result.head,l.head);assert.equal(result.candidateCount,3);
  assert.deepEqual(result.candidates.map(e=>e.id),[same,after,before].map(evidenceId));
  assert.deepEqual(result.candidates.map(e=>e.relation),["same_transaction","same_contract_nearby_block","same_contract_nearby_block"]);
  assert.deepEqual(result.relatedCaseIds,["case-2"]);assert.equal(result.remainingCapacity,99);
  assert.equal(result.timeline[0].id,evidenceId(seed));assert.equal(result.candidates[0].otherCaseCount,1);
  assert.equal((await caseInvestigation(l,"case-1",0)).candidateCount,1);
  await assert.rejects(caseInvestigation(l,"missing"),/Unknown case/);
  for(const v of [-1,257,1.5,NaN,"64"])await assert.rejects(caseInvestigation(l,"case-1",v),/Invalid investigation/);
  const next=await add(l,"link",{id:"case-1",evidence:[evidenceId(same)]});
  const refreshed=await caseInvestigation(next,"case-1",2);
  assert.notEqual(refreshed.head,result.head);assert.equal(refreshed.timeline.length,2);
  assert.equal(refreshed.candidates.some(e=>e.id===evidenceId(same)),false);
  const bad=structuredClone(next);bad.records[0].payload.events[0].data="0x12";
  await assert.rejects(caseInvestigation(bad,"case-1"),/checksum mismatch/);
});
test("investigation bounds displayed leads and excludes unobserved fields",async()=>{
  const seed=event(100,1000,0,1);
  const events=[seed,...Array.from({length:256},(_,i)=>event(i+101,i+2000,0,1))];
  const result=await caseInvestigation(await setup(events,seed),"case-1",256);
  assert.equal(result.candidateCount,256);assert.equal(result.candidates.length,50);
  assert.equal(result.candidates[0].distanceBlocks,1);
  assert.equal(result.candidates[49].distanceBlocks,50);
  assert.equal(Object.hasOwn(result.candidates[0],"data"),false);
  assert.equal(Object.hasOwn(result.candidates[0],"topics"),false);
  assert.match(result.limitation,/not causation/);
});
