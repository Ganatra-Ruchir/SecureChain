import {test} from "node:test";
import assert from "node:assert/strict";
import {learnAnomaly} from "../frontend/anomaly.mjs";
function history({burst=0,constant=false,windows=48}={}){
  const events=[];
  for(let i=0;i<windows;i++){
    const n=i===windows-1&&burst?burst:constant?2:1+i%5;
    for(let j=0;j<n;j++)events.push({chainId:1,blockNumber:i*16+j%16,kind:constant?"contract_paused":["ownership_changed","contract_paused","contract_upgraded"][j%3],contract:constant?"a":String(j%4),finalized:true});
  }
  return {height:windows*16-1,events};
}
test("real forest fits historical windows deterministically without target leakage",()=>{
  const normal=learnAnomaly(history()),burst=learnAnomaly(history({burst:100}));
  assert.equal(burst.status,"trained");assert.equal(burst.trees,64);
  assert.deepEqual(learnAnomaly(history({burst:100})),burst);
  assert.deepEqual(normal.trainingRange,burst.trainingRange);
  assert.deepEqual(normal.calibrationRange,burst.calibrationRange);
  assert.ok(burst.trainingRange[1]<burst.calibrationRange[0]);
  assert.ok(burst.calibrationRange[1]<burst.targetRange[0]);
  assert.ok(burst.anomalyScore>normal.anomalyScore);
  assert.equal(burst.comparisons[0].observed,100);
  assert.equal(burst.comparisons[0].trainingMax,5);
  assert.ok(burst.empiricalTailFraction>0&&burst.empiricalTailFraction<=1);
});
test("abstains on missing, insufficient, or constant training history",()=>{
  assert.equal(learnAnomaly({height:0,events:[]}).status,"abstained");
  assert.equal(learnAnomaly(history({windows:10})).status,"abstained");
  assert.equal(learnAnomaly(history({constant:true})).status,"abstained");
});
test("rejects mixed chains and nonfinalized or malformed evidence",()=>{
  const s=history();s.events[1].chainId=2;assert.throws(()=>learnAnomaly(s),/Mixed chain/);
  s.events[1].chainId=1;s.events[1].finalized=false;assert.throws(()=>learnAnomaly(s),/Invalid learning/);
});
test("bounds history and excludes incomplete terminal windows",()=>{
  const s=history({windows:600});s.height+=5;
  const result=learnAnomaly(s);assert.equal(result.status,"trained");
  assert.ok(result.trainingWindows+result.calibrationWindows+1<=512);
  assert.equal(result.targetRange[1],9599);
});
