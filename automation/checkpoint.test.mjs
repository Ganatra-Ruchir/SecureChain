import {test} from "node:test";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {scanOnce,auditCheckpointHistory} from "./checkpoint.mjs";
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

test("historical audit reverifies empty blocks, scope and interval without modifying checkpoint",()=>fixture(async p=>{
  const emptyAtNine=()=>{const base=provider();return async(method,params)=>method==="eth_getLogs"&&params[0].blockHash===hash(9)?[]:base(method,params);};
  for(let i=0;i<3;i++)await scanOnce(p,policy,8,emptyAtNine(),emptyAtNine());
  const before=await readFile(p,"utf8");
  const result=await auditCheckpointHistory(p,policy,8,8,10,emptyAtNine(),emptyAtNine());
  assert.equal(result.verifiedBlocks,3);assert.equal(result.verifiedEvents,2);assert.equal(result.emptyBlocks,1);
  assert.equal(result.reachesCheckpoint,true);assert.equal(result.checkpointIntegrity,JSON.parse(before).integrity);
  assert.equal((await auditCheckpointHistory(p,policy,8,8,9,emptyAtNine(),emptyAtNine())).reachesCheckpoint,false);
  assert.equal(await readFile(p,"utf8"),before);
  for(const [a,b] of [[7,8],[10,9],[8,108],[8,11]])await assert.rejects(auditCheckpointHistory(p,policy,8,a,b,provider(),provider()),/range/i);
  await assert.rejects(auditCheckpointHistory(p,{...policy,chainId:2},8,8,9,provider(),provider()),/authorization/);
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,10,provider(),provider()),/Historical evidence disagreement at block 9/);
  assert.equal(await readFile(p,"utf8"),before);
}));
test("historical audit detects removed historical evidence with recomputed checksum",()=>fixture(async p=>{
  for(let i=0;i<3;i++)await scanOnce(p,policy,8,provider(),provider());
  const state=JSON.parse(await readFile(p,"utf8"));state.events.shift();
  state.integrity=createHash("sha256").update(JSON.stringify([state.scope,state.height,state.blockHash,state.events])).digest("hex");
  await writeFile(p,JSON.stringify(state));
  const before=await readFile(p,"utf8");
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,10,provider(),provider()),/Historical evidence disagreement at block 8/);
  assert.equal(await readFile(p,"utf8"),before);
}));
test("historical audit fails on parent divergence, provider mismatch, missing and changed snapshot",()=>fixture(async p=>{
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,9,provider(),provider()),/missing/);
  for(let i=0;i<2;i++)await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8");
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,9,provider({wrongParent:true}),provider({wrongParent:true})),/Historical parent hash disagreement/);
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,9,provider({changed:true}),provider()),/Canonical block disagreement/);
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,9,provider({tip:7}),provider({tip:7})),/Finality/);
  assert.equal(await readFile(p,"utf8"),before);
  let changed=false;const base=provider();
  const concurrent=async(method,params)=>{if(!changed){changed=true;await scanOnce(p,policy,8,provider(),provider());}return base(method,params);};
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,9,concurrent,provider()),/changed during historical audit/);
  assert.equal(JSON.parse(await readFile(p,"utf8")).height,10);
}));

test("coverage telemetry binds persisted checkpoint and reports only the minimum observed finalized height",()=>fixture(async p=>{
  const result=await scanOnce(p,policy,8,provider({tip:10}),provider({tip:12}));
  const persisted=JSON.parse(await readFile(p,"utf8"));
  assert.equal(result.scope,persisted.scope);
  assert.equal(result.checkpointIntegrity,persisted.integrity);
  assert.equal(result.finalizedThrough,10);
  assert.equal(result.remainingReportedFinalizedBlocks,2);
  assert.match(result.coverageLimitation,/not consensus proof/);
  const before=await readFile(p,"utf8");
  await assert.rejects(scanOnce(p,policy,8,provider({tip:8}),provider({tip:8})),e=>e.finalizedThrough===8);
  assert.equal(await readFile(p,"utf8"),before);
}));
test("checkpoint rejects terminal symlinks, directories and FIFOs before contacting providers",()=>fixture(async p=>{
  const {symlink,mkdir}=await import("node:fs/promises");
  const {execFile}=await import("node:child_process"),{promisify}=await import("node:util");
  const run=promisify(execFile);
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8");
  const alias=p+".alias",directory=p+".dir",pipe=p+".pipe";
  await symlink(p,alias);await mkdir(directory);await run("mkfifo",[pipe]);
  let calls=0;const never=async()=>{calls++;throw Error("unexpected RPC");};
  for(const input of [alias,directory,pipe]){
    await assert.rejects(scanOnce(input,policy,8,never,provider()));
    await assert.rejects(auditCheckpointHistory(input,policy,8,8,8,never,provider()));
    await assert.rejects(readFile(input+".lock"),{code:"ENOENT"});
  }
  assert.equal(calls,0);assert.equal(await readFile(p,"utf8"),before);
}));

test("cancelled scan preserves prior checkpoint and releases its lock",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8"),c=new AbortController();
  let ready;const started=new Promise(resolve=>{ready=resolve;});
  const base=provider();const blocked=async(method,params)=>{
    if(method==="eth_getLogs"&&params[0].blockHash===hash(9)){
      ready();return new Promise(()=>{});
    }
    return base(method,params);
  };
  const result=scanOnce(p,policy,8,blocked,provider(),{signal:c.signal});
  await started;c.abort();
  await assert.rejects(result,{name:"AbortError"});
  assert.equal(await readFile(p,"utf8"),before);
  assert.equal((await scanOnce(p,policy,8,provider(),provider())).height,9);
}));
test("cancelled historical audit leaves checkpoint unchanged",()=>fixture(async p=>{
  await scanOnce(p,policy,8,provider(),provider());
  const before=await readFile(p,"utf8"),c=new AbortController();
  const base=provider(),cancel=async(method,params)=>{c.abort();return base(method,params);};
  await assert.rejects(auditCheckpointHistory(p,policy,8,8,8,cancel,provider(),{signal:c.signal}),{name:"AbortError"});
  assert.equal(await readFile(p,"utf8"),before);
}));
