import {test} from "node:test";
import assert from "node:assert/strict";
import {verifyBlock,FinalityPending} from "./finality.mjs";
const contract="0x"+"a".repeat(40), topic="0x"+"b".repeat(64);
const hash="0x"+"c".repeat(64), txHash="0x"+"d".repeat(64);
const policy={chainId:1,contracts:[contract],events:[{topic,kind:"contract_paused"}]};
const log={address:contract,blockHash:hash,blockNumber:"0x8",transactionHash:txHash,
  logIndex:"0x0",topics:[topic],data:"0x",removed:false};
function provider({chain="0x1",tip="0x9",blockHash=hash,parentHash=txHash,logs=[log],failures=0}={}) {
  const calls=[];
  const rpc=async(method,params)=>{
    calls.push(method);
    if(failures-->0)throw new Error("transient");
    if(method==="eth_chainId")return chain;
    if(method==="eth_getBlockByNumber")return {number:params[0]==="finalized"?tip:"0x8",hash:blockHash,parentHash};
    if(method==="eth_getLogs"){
      assert.deepEqual(params,[{blockHash:hash,address:[contract],topics:[[topic]]}]);
      return logs;
    }
    throw new Error("Unexpected method");
  };
  return {rpc,calls};
}
test("verifies authorized logs with two distinct read-only providers",async()=>{
  const a=provider(),b=provider();
  const result=await verifyBlock(policy,8,a.rpc,b.rpc);
  assert.equal(result.source,"two_provider_agreement_not_consensus_proof");
  assert.equal(result.events.length,1);
  assert.equal(result.events[0].kind,"contract_paused");
  assert.equal(result.events[0].finalized,true);
  assert.deepEqual(a.calls,["eth_chainId","eth_getBlockByNumber","eth_getBlockByNumber","eth_getLogs"]);
});
test("rejects wrong chain and identical provider",async()=>{
  const a=provider();
  await assert.rejects(verifyBlock(policy,8,a.rpc,provider({chain:"0x2"}).rpc),/Chain ID/);
  await assert.rejects(verifyBlock(policy,8,a.rpc,a.rpc),/Invalid verification/);
});
test("rejects insufficient finality and divergent canonical hash",async()=>{
  await assert.rejects(verifyBlock(policy,8,provider().rpc,provider({tip:"0x7"}).rpc),/Finality/);
  await assert.rejects(verifyBlock(policy,8,provider().rpc,provider({tip:"0xa",blockHash:txHash}).rpc),/Canonical/);
});
test("rejects removed, unauthorized, duplicate and divergent logs",async()=>{
  for(const logs of [[{...log,removed:true}],[{...log,address:"0x"+"e".repeat(40)}],[log,log],[{...log,topics:[txHash]}]]){
    await assert.rejects(verifyBlock(policy,8,provider().rpc,provider({logs}).rpc));
  }
  await assert.rejects(verifyBlock(policy,8,provider().rpc,provider({logs:[]}).rpc),/Provider log disagreement/);
  await assert.rejects(verifyBlock(policy,8,provider().rpc,provider({logs:[{...log,data:"0x01"}]}).rpc),/Provider log disagreement/);
});
test("bounds retry attempts and supports one transient failure",async()=>{
  const a=provider({failures:1});
  await verifyBlock(policy,8,a.rpc,provider().rpc);
  assert.equal(a.calls.filter(m=>m==="eth_chainId").length,2);
  const b=provider({failures:3});
  await assert.rejects(verifyBlock(policy,8,b.rpc,provider().rpc),/RPC unavailable/);
  assert.equal(b.calls.length,2);
});
test("rejects invalid or empty chain policy before any RPC",async()=>{
  const a=provider();
  await assert.rejects(verifyBlock({...policy,contracts:[]},8,a.rpc,provider().rpc),/Invalid monitoring scope/);
  assert.equal(a.calls.length,0);
});

test("both finalized tips below target is no-work, disagreement is not",async()=>{
  await assert.rejects(verifyBlock(policy,8,provider({tip:"0x7"}).rpc,provider({tip:"0x7"}).rpc),FinalityPending);
  await assert.rejects(verifyBlock(policy,8,provider({tip:"0x7"}).rpc,provider({tip:"0x7",blockHash:txHash}).rpc),e=>!(e instanceof FinalityPending)&&/disagreement/.test(e.message));
});

test("rejects divergent parent hashes even when the block hash agrees",async()=>{
  await assert.rejects(verifyBlock(policy,8,provider().rpc,provider({parentHash:hash}).rpc),/disagreement/);
  await assert.rejects(verifyBlock(policy,8,provider({parentHash:null}).rpc,provider({parentHash:null}).rpc),/Invalid RPC value/);
  const result=await verifyBlock(policy,8,provider().rpc,provider().rpc);
  assert.equal(result.parentHash,txHash);
});

test("reported finalized horizon is conservative and waiting retains the observed minimum",async()=>{
  const result=await verifyBlock(policy,8,provider({tip:"0xb"}).rpc,provider({tip:"0x9"}).rpc);
  assert.equal(result.finalizedThrough,9);
  await assert.rejects(verifyBlock(policy,8,provider({tip:"0x6"}).rpc,provider({tip:"0x7"}).rpc),
    e=>e instanceof FinalityPending&&e.height===8&&e.finalizedThrough===6);
});

test("operator cancellation aborts both in-flight reads without retry",async()=>{
  const c=new AbortController(),reason=new Error("operator cancelled");
  let calls=0;const signals=[];
  let ready;const started=new Promise(resolve=>{ready=resolve;});
  const make=()=>async(_method,_params,signal)=>{
    calls++;signals.push(signal);if(calls===2)ready();
    return new Promise(()=>{});
  };
  const result=verifyBlock(policy,8,make(),make(),{signal:c.signal});
  await started;c.abort(reason);
  await assert.rejects(result,e=>e===reason);
  assert.equal(calls,2);assert.ok(signals.every(s=>s.aborted));
});
test("pre-aborted verification never contacts either provider",async()=>{
  const c=new AbortController();c.abort();const a=provider(),b=provider();
  await assert.rejects(verifyBlock(policy,8,a.rpc,b.rpc,{signal:c.signal}),{name:"AbortError"});
  assert.equal(a.calls.length+b.calls.length,0);
});
