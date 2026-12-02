import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,rm,readFile,writeFile,unlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawn,execFile} from "node:child_process";
import {once} from "node:events";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {performance} from "node:perf_hooks";
import {scanOnce} from "./checkpoint.mjs";
import {inspectCheckpoint,evidenceId} from "../frontend/evidence.mjs";
import {emptyWorkspace,appendOperation,workspaceSummary} from "../frontend/workspace.mjs";
import {workspaceAnchor,verifyWorkspaceAnchor,executeWorkspaceFile,anchorWorkspaceFile,recoverWorkspaceFile} from "../operations/local.mjs";
const h=n=>"0x"+n.toString(16).padStart(64,"0"),a=n=>"0x"+n.toString(16).padStart(40,"0");
const contract=a(1),topic=h(42),stamp="2026-12-02T00:00:00.000Z";
const policy={chainId:1,contracts:[contract],events:[{topic,kind:"contract_paused"}]};
const hash=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const event=(block,log=0)=>({chainId:1,contract,txHash:h(block+100000),logIndex:log,kind:"contract_paused",blockNumber:block,blockHash:h(block),topics:[topic],data:"0x",finalized:true});
const cp=(events,height)=>{const p={version:1,scope:"a".repeat(64),height,blockHash:h(height),events};return {...p,integrity:hash([p.scope,height,p.blockHash,events])};};
const command=(l,type,payload)=>({expectedHead:l.head,type,actor:"synthetic operator",payload});
const add=(l,type,payload)=>appendOperation(l,command(l,type,payload),stamp);
const provider=()=>async(method,params)=>{
  if(method==="eth_chainId")return "0x1";
  if(method==="eth_getBlockByNumber"){const n=params[0]==="finalized"?10:Number(params[0]);return {number:"0x"+n.toString(16),hash:h(n),parentHash:h(Math.max(0,n-1))};}
  if(method==="eth_getLogs")return [];
  throw Error("Unexpected RPC");
};
async function fixture(fn){const dir=await mkdtemp(join(tmpdir(),"securechain-recovery-stress-"));try{await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
test("real scanner process killed while holding writer lock preserves checkpoint and requires manual recovery",{timeout:15000},()=>fixture(async dir=>{
  const path=join(dir,"checkpoint.json");
  await scanOnce(path,policy,8,provider(),provider());
  const before=await readFile(path,"utf8");
  const moduleURL=new URL("./checkpoint.mjs",import.meta.url).href;
  const script=`import {scanOnce} from ${JSON.stringify(moduleURL)};
const policy=JSON.parse(process.argv[1]);
const block=()=>async()=>{process.stdout.write("LOCKED\\n");await new Promise(()=>{});};
await scanOnce(process.argv[2],policy,8,block(),block());`;
  const child=spawn(process.execPath,["--input-type=module","-e",script,JSON.stringify(policy),path],{stdio:["ignore","pipe","pipe"]});
  const exited=once(child,"exit");
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Scanner never entered RPC")),5000);
      child.stdout.once("data",b=>{clearTimeout(timer);if(b.toString().includes("LOCKED"))resolve();else reject(Error("Unexpected child output"));});
      child.once("error",e=>{clearTimeout(timer);reject(e);});
      child.once("exit",()=>{clearTimeout(timer);reject(Error("Scanner exited before lock test"));});
    });
    child.kill("SIGKILL");
    const [code,signal]=await exited;assert.equal(code,null);assert.equal(signal,"SIGKILL");
    assert.equal(await readFile(path,"utf8"),before);
    await assert.rejects(scanOnce(path,policy,8,provider(),provider()),{code:"EEXIST"});
    // Test owns the killed process and has confirmed it exited. Never automate this removal in production.
    await unlink(path+".lock");
    assert.equal((await scanOnce(path,policy,8,provider(),provider())).height,9);
  }finally{if(child.exitCode===null&&child.signalCode===null){child.kill("SIGKILL");await exited;}}
}));
test("process exits after durable case write but before anchor retention: old anchor blocks further writes",{timeout:15000},()=>fixture(async dir=>{
  const path=join(dir,"ledger.json"),anchorPath=join(dir,"anchor.json"),commandPath=join(dir,"command.json"),restored=join(dir,"restored.json");
  const first=await add(emptyWorkspace(),"ingest",cp([event(1)],1));
  await writeFile(path,JSON.stringify(first));await writeFile(anchorPath,JSON.stringify(await workspaceAnchor(first)));
  await writeFile(commandPath,JSON.stringify(command(first,"create",{id:"case-1",title:"Synthetic review",severity:"medium",evidence:[evidenceId(event(1))]})));
  const cli=fileURLToPath(new URL("../operations/local.mjs",import.meta.url));
  const run=promisify(execFile);
  await run(process.execPath,[cli,"apply",path,commandPath,anchorPath]);
  const saved=JSON.parse(await readFile(path,"utf8")),anchor=JSON.parse(await readFile(anchorPath,"utf8"));
  assert.equal((await verifyWorkspaceAnchor(saved,anchor)).currentRevision,2);
  const before=await readFile(path,"utf8");
  const assign=command(saved,"assign",{id:"case-1",owner:"synthetic reviewer"});
  await assert.rejects(executeWorkspaceFile(path,assign,undefined,anchorPath),/not at the current head/);
  assert.equal(await readFile(path,"utf8"),before);
  const recovered=await recoverWorkspaceFile(restored,path,anchorPath);
  assert.equal(recovered.verification.anchorRevision,1);assert.equal(recovered.verification.currentRevision,2);
  assert.equal(await readFile(restored,"utf8"),before);
  // Explicit operator review/retention is simulated here, not automated by recovery.
  await writeFile(anchorPath,JSON.stringify(await anchorWorkspaceFile(path)));
  assert.equal((await executeWorkspaceFile(path,assign,undefined,anchorPath)).cases[0].owner,"synthetic reviewer");
}));
test("maximum event count and large review queue preserve exact counts; reject one over capacity",{timeout:30000},async t=>{
  const started=performance.now();
  const events=Array.from({length:50000},(_,i)=>event(i+1)),checkpoint=cp(events,50000);
  await inspectCheckpoint(checkpoint);
  const ledger=await add(emptyWorkspace(),"ingest",checkpoint);
  const summary=await workspaceSummary(ledger);
  assert.equal(summary.totalEvidence,50000);assert.equal(summary.triage.unlinkedReviewCount,50000);
  assert.equal(summary.changes.reviewQueue.length,100);
  await assert.rejects(inspectCheckpoint(cp([...events,event(50001)],50001)),/Unsupported checkpoint format/);
  t.diagnostic("synthetic 50000-event validation and summary elapsed_ms="+Math.round(performance.now()-started));
});
test("2000-record ledger replays at capacity, rejects excess and validates final hash",{timeout:30000},async t=>{
  const started=performance.now();
  let ledger=await add(emptyWorkspace(),"ingest",cp([event(1)],1));
  ledger=await add(ledger,"create",{id:"capacity",title:"Synthetic stress case",severity:"low",evidence:[evidenceId(event(1))]});
  // Construct canonical record hashes directly to avoid quadratic fixture generation.
  for(let i=3;i<=2000;i++){
    const body={sequence:i,previous:ledger.head,type:"note",actor:"synthetic operator",at:stamp,payload:{id:"capacity",note:"Synthetic note "+i}};
    const record={...body,hash:hash(body)};ledger.records.push(record);ledger.head=record.hash;
  }
  const summary=await workspaceSummary(ledger);
  assert.equal(summary.revision,2000);assert.equal(summary.cases[0].history.length,1999);
  await assert.rejects(add(ledger,"note",{id:"capacity",note:"over limit"}),/capacity reached/);
  const tampered=structuredClone(ledger);tampered.records[1999].payload.note="changed";
  await assert.rejects(workspaceSummary(tampered),/checksum mismatch/);
  t.diagnostic("synthetic 2000-record replay and negative checks elapsed_ms="+Math.round(performance.now()-started));
});
