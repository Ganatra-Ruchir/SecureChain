import {test} from "node:test";
import assert from "node:assert/strict";
import {runMonitor} from "./monitor.mjs";
const config={checkpoint:"state.json",policy:{},startHeight:0,primary:"https://a.example.org",witness:"https://b.example.org",cycles:3,intervalMs:1000};
test("bounded serial cycles and delays",async()=>{
  let n=0,d=0;const results=[];
  assert.deepEqual(await runMonitor(config,{scan:async()=>({height:++n}),delay:async()=>{d++},onResult:r=>results.push(r.height)}),{completed:3});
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
