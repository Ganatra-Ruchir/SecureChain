import {test} from "node:test";
import assert from "node:assert/strict";
import {auditArtifact} from "../contract-checks/audit.mjs";
const abi=[{type:"function",name:"owner",inputs:[],outputs:[{type:"address"}],stateMutability:"view"}];
const artifact={abi,deployedBytecode:{object:"0x6000"}},policy={version:1,allowedSurface:["function:owner():view:(address)"]};
test("audit fingerprints bytecode and matches exact declared ABI",()=>{
 const r=auditArtifact(artifact,policy);assert.equal(r.status,"matches_declared_surface");assert.match(r.runtimeBytecodeSha256,/^[0-9a-f]{64}$/);
});
test("unexpected or changed mutability and missing functions fail closed",()=>{
 const changed=auditArtifact({...artifact,abi:[{...abi[0],stateMutability:"payable"}]},policy);
 assert.equal(changed.status,"review_required");assert.equal(changed.unexpected.length,1);assert.equal(changed.missing.length,1);
 assert.equal(auditArtifact({...artifact,abi:[]},policy).status,"review_required");
});
test("unlinked bytecode, unknown ABI and duplicate policy are rejected",()=>{
 assert.throws(()=>auditArtifact({...artifact,deployedBytecode:{object:"0x__"}},policy));
 assert.throws(()=>auditArtifact({...artifact,abi:[{type:"unknown"}]},policy));
 assert.throws(()=>auditArtifact(artifact,{...policy,allowedSurface:[...policy.allowedSurface,...policy.allowedSurface]}));
});
test("tuple arrays and event indexing are included in exact ABI comparisons",()=>{
 const row={type:"event",name:"Changed",anonymous:false,inputs:[{type:"tuple[]",components:[{type:"address"},{type:"uint256"}],indexed:false}]};
 const p={version:1,allowedSurface:["event:Changed((address,uint256)[]):false:0"]};
 assert.equal(auditArtifact({...artifact,abi:[row]},p).status,"matches_declared_surface");
 assert.equal(auditArtifact({...artifact,abi:[{...row,inputs:[{...row.inputs[0],indexed:true}]}]},p).status,"review_required");
});
