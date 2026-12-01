import {test} from "node:test";
import assert from "node:assert/strict";
import {explainEvidence} from "../frontend/explain.mjs";
const h="0x"+"a".repeat(64),e={kind:"ownership_changed",chainId:1,blockNumber:8,logIndex:0,txHash:h,blockHash:h,contract:"0x"+"b".repeat(40),finalized:true};
test("explanations bind observations and review guidance to exact evidence",()=>{
 const x=explainEvidence(e);assert.equal(x.method,"deterministic_non_ai");assert.equal(x.evidence.txHash,h);assert.equal(x.evidence.blockNumber,8);
 assert.match(x.recommendedReview,/approved change/);assert.match(x.limitations,/cannot establish/);
 assert.equal(explainEvidence({...e,kind:"contract_paused"},{source:"synthetic_sample"}).source,"synthetic_sample");
});
test("rejects unsupported or unfinalized evidence",()=>{
 for(const x of [{...e,kind:"other"},{...e,finalized:false},{...e,txHash:"bad"},{...e,chainId:0}])assert.throws(()=>explainEvidence(x));
});
