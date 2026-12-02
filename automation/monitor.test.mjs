import {test} from "node:test";
import assert from "node:assert/strict";
import {runMonitor} from "./monitor.mjs";
import {FinalityPending} from "./finality.mjs";
const config={checkpoint:"state.json",policy:{},startHeight:0,primary:"https://a.example.org",witness:"https://b.example.org",cycles:3,intervalMs:1000};
test("bounded serial cycles and delays",async()=>{
  let n=0,d=0;const results=[];
  assert.deepEqual(await runMonitor(config,{scan:async()=>({height:++n}),delay:async()=>{d++},onResult:r=>results.push(r.height)}),{completed:3,waiting:0});
  assert.deepEqual(results,[1,2,3]);assert.equal(d,2);
});
test("stops on failed scan or cancellation without skipping",async()=>{
  let n=0;
  await assert.rejects(runMonitor(config,{scan:async()=>{n++;throw Error("disagreement")},delay:async()=>assert.fail()}),/disagreement/);
  assert.equal(n,1);
  const c=new AbortController();c.abort();
  await assert.rejects(runMonitor(config,{signal:c.signal,scan:async()=>assert.fail()}));
});
test("invalid cadence rejected",async()=>{
  for(const x of [{cycles:101},{intervalMs:0},{checkpoint:""}])await assert.rejects(runMonitor({...config,...x}),/Invalid monitor/);
});

test("waits on genuine no-work finality condition without reporting advance",async()=>{
  let n=0;const results=[];
  const result=await runMonitor(config,{scan:async()=>{n++;if(n<3)throw new FinalityPending(9);return {height:9};},delay:async()=>{},onResult:r=>results.push(r)});
  assert.deepEqual(result,{completed:1,waiting:2});
  assert.deepEqual(results,[{status:"waiting_for_finality",nextHeight:9},{status:"waiting_for_finality",nextHeight:9},{height:9,status:"checkpoint_advanced"}]);
});

test("waiting telemetry reports observed minimum but never reports advancement or live health",async()=>{
  const results=[];
  const summary=await runMonitor({...config,cycles:1},{scan:async()=>{throw new FinalityPending(9,7);},onResult:r=>results.push(r)});
  assert.deepEqual(summary,{completed:0,waiting:1});
  assert.equal(results[0].status,"waiting_for_finality");
  assert.equal(results[0].finalizedThrough,7);
  assert.equal(results[0].nextHeight,9);
  assert.equal(Object.hasOwn(results[0],"checkpointIntegrity"),false);
  assert.match(results[0].coverageLimitation,/no checkpoint advance/);
});
test("monitor config rejects special files without blocking or contacting providers",async()=>{
  const {mkdtemp,rm,writeFile,symlink,mkdir}=await import("node:fs/promises");
  const {tmpdir}=await import("node:os"),{join}=await import("node:path"),{fileURLToPath}=await import("node:url");
  const {execFile}=await import("node:child_process"),{promisify}=await import("node:util");
  const run=promisify(execFile),dir=await mkdtemp(join(tmpdir(),"securechain-monitor-input-"));
  try{
    const path=join(dir,"config.json"),alias=join(dir,"alias"),pipe=join(dir,"fifo"),subdir=join(dir,"directory");
    await writeFile(path,JSON.stringify(config));await symlink(path,alias);await mkdir(subdir);await run("mkfifo",[pipe]);
    for(const p of [alias,pipe,subdir])await assert.rejects(run(process.execPath,[fileURLToPath(new URL("./monitor.mjs",import.meta.url)),p],{timeout:3000}),
      e=>e.code===1&&!e.killed&&/Monitoring stopped/.test(e.stderr));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("cancellation reaches active scan and prevents further cycles",async()=>{
  const c=new AbortController();let calls=0;
  await assert.rejects(runMonitor(config,{signal:c.signal,scan:async(...args)=>{
    calls++;assert.equal(args.at(-1).signal,c.signal);
    c.abort();args.at(-1).signal.throwIfAborted();
  },delay:async()=>assert.fail("unexpected delay"),onResult:()=>assert.fail("unexpected result")}),{name:"AbortError"});
  assert.equal(calls,1);
});
test("a completed publication is reported before stopping on cancellation",async()=>{
  const c=new AbortController(),results=[];
  await assert.rejects(runMonitor({...config,cycles:1},{signal:c.signal,
    scan:async()=>{c.abort();return {height:8};},onResult:r=>results.push(r)}),{name:"AbortError"});
  assert.deepEqual(results,[{height:8,status:"checkpoint_advanced"}]);
});
