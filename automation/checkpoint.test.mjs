import {test} from "node:test";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {scanOnce} from "./checkpoint.mjs";
const contract="0x"+"a".repeat(40),topic="0x"+"b".repeat(64);
const policy={chainId:1,contracts:[contract],events:[{topic,kind:"contract_paused"}]};
const hash=n=>"0x"+n.toString(16).padStart(64,"0");
const hex=n=>"0x"+n.toString(16);
function provider({tip=10,changed=false,repeat=false,wrongParent=false}={}){
  return async(method,params)=>{
    if(method==="eth_chainId")return "0x1";
    if(method==="eth_getBlockByNumber"){
      const height=params[0]==="finalized"?tip:Number(params[0]);
      return {number:hex(height),hash:hash(height+(changed&&height===8?100:0)),parentHash:hash(wrongParent&&height===9?99:Math.max(0,height-1))};
    }
    if(method==="eth_getLogs"){
      const h=Number(BigInt(params[0].blockHash));
      const height=h===108?8:h;
      return [{address:contract,blockHash:params[0].blockHash,blockNumber:hex(height),
        transactionHash:hash(repeat?8:height),logIndex:"0x0",topics:[topic],data:"0x",removed:false}];
    }
    throw new Error("Unexpected method");
  };
}
async function fixture(fn){
  const d=await mkdtemp(join(tmpdir(),"securechain-checkpoint-"));
  try{await fn(join(d,"state.json"));}finally{await rm(d,{recursive:true,force:true});}
}
test("restarts from next height and atomically persists evidence",()=>fixture(async p=>{
  const first=await scanOnce(p,policy,8,provider(),provider());
  assert.equal(first.height,8);
  const second=await scanOnce(p,policy,8,provider(),provider());
  assert.equal(second.height,9);
  assert.equal(second.totalEvents,2);
  const state=JSON.parse(await readFile(p,"utf8"));
  assert.deepEqual(state.events.map(e=>e.blockNumber),[8,9]);
}));
test("unfinalized next block leaves existing state unchanged",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8");
  await assert.rejects(scanOnce(p,policy,8,provider({tip:8}),provider({tip:8})),/Finality/);
  assert.equal(await readFile(p,"utf8"),before);
}));
test("rejects changed canonical checkpoint, policy and duplicate event",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8");
  await assert.rejects(scanOnce(p,policy,8,provider({changed:true}),provider({changed:true})),/Checkpoint evidence disagreement/);
  await assert.rejects(scanOnce(p,{...policy,chainId:2},8,provider(),provider()),/changed authorization/);
  await assert.rejects(scanOnce(p,policy,8,provider({repeat:true}),provider({repeat:true})),/Repeated event/);
  assert.equal(await readFile(p,"utf8"),before);
}));
test("corrupt checkpoint fails closed; existing lock blocks second writer",()=>fixture(async p=>{
  await writeFile(p,"broken");
  await assert.rejects(scanOnce(p,policy,8,provider(),provider()));
  assert.equal(await readFile(p,"utf8"),"broken");
  await writeFile(p+".lock","");
  await assert.rejects(scanOnce(p,policy,8,provider(),provider()),{code:"EEXIST"});
}));

test("regressed finality below the durable checkpoint is a hard stop",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8");
  await assert.rejects(scanOnce(p,policy,8,provider({tip:7}),provider({tip:7})),/regressed/);
  assert.equal(await readFile(p,"utf8"),before);
}));

test("both providers agreeing on a disconnected successor cannot advance state",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8");
  await assert.rejects(scanOnce(p,policy,8,provider({wrongParent:true}),provider({wrongParent:true})),/parent hash disagreement/);
  assert.equal(await readFile(p,"utf8"),before);
  assert.equal((await scanOnce(p,policy,8,provider(),provider())).height,9);
}));

test("historical evidence with a recomputed digest still requires authorization and consistency",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  await scanOnce(p,policy,8,provider(),provider());
  const valid=JSON.parse(await readFile(p,"utf8"));
  for(const mutate of [
    s=>{s.events[0].kind="contract_upgraded";},
    s=>{s.events[0].topics=[hash(99)];},
    s=>{s.events[0].data="not hex";},
    s=>{s.events[0].txHash=s.events[1].txHash;s.events[0].logIndex=1;}
  ]){
    const bad=structuredClone(valid);mutate(bad);
    bad.integrity=createHash("sha256").update(JSON.stringify([bad.scope,bad.height,bad.blockHash,bad.events])).digest("hex");
    const before=JSON.stringify(bad);await writeFile(p,before);
    let calls=0;const rpc=async()=>{calls++;throw Error("unexpected RPC");};
    await assert.rejects(scanOnce(p,policy,8,rpc,provider()),/evidence/i);
    assert.equal(calls,0);assert.equal(await readFile(p,"utf8"),before);
  }
}));
test("a repeated transaction in a different block with a different log index fails before persistence",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8");
  const conflicting=()=>{const base=provider();return async(method,params)=>{
    const result=await base(method,params);
    if(method==="eth_getLogs"&&params[0].blockHash===hash(9))return result.map(log=>({...log,transactionHash:hash(8),logIndex:"0x1"}));
    return result;
  };};
  await assert.rejects(scanOnce(p,policy,8,conflicting(),conflicting()),/Contradictory checkpoint evidence/);
  assert.equal(await readFile(p,"utf8"),before);
}));
