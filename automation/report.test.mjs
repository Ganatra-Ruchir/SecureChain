import {test} from "node:test";
import assert from "node:assert/strict";
import {summarize} from "./report.mjs";
test("empty evidence is not proof of safety",()=>{const r=summarize({findings:[]});assert.equal(r.reviewRequired,0);assert.equal(r.confirmedIncidents,null)});
test("aggregates by chain and event",()=>{const f={kind:"contract_paused",chainId:1,status:"review_required"};const r=summarize({findings:[f,{...f,chainId:2}]});assert.equal(r.byKind.contract_paused,2);assert.deepEqual(r.byChain,[{chainId:1,count:1},{chainId:2,count:1}])});
test("rejects unexpected finding types",()=>assert.throws(()=>summarize({findings:[{kind:"__proto__",chainId:1,status:"review_required"}]})));
