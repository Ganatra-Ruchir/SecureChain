import {test} from "node:test";
import assert from "node:assert/strict";
import {scaleProbability,calibrationMetrics,fitTemperature,assessCalibration} from "../ml/calibration.mjs";
test("perfectly calibrated constant scores reconcile reliability and Brier",()=>{
 const m=calibrationMetrics([0,1,0,1],[.5,.5,.5,.5]);
 assert.equal(m.expectedCalibrationError,0);assert.equal(m.brier,.25);
 assert.equal(m.reliability.reduce((s,x)=>s+x.count,0),4);
 assert.equal(m.reliability.filter(x=>x.count===0).every(x=>x.meanPrediction===null&&x.observedRate===null),true);
});
test("validation-only temperature softens an overconfident model",()=>{
 const y=[0,1,0,1],p=[.01,.99,.99,.01];
 const fit=fitTemperature(y,p);assert.ok(fit.temperature>1);
 assert.ok(fit.validationAfter.negativeLogLikelihood<fit.validationBefore.negativeLogLikelihood);
 const a=assessCalibration(y,p,[0,1],[.1,.9]),b=assessCalibration(y,p,[1,0],[.1,.9]);
 assert.equal(a.temperature,b.temperature);assert.deepEqual(a.validationAfter,b.validationAfter);
 assert.notEqual(a.testAfter.brier,b.testAfter.brier);
});
test("scaling preserves ordering and handles endpoints",()=>{
 const scores=[0,.1,.5,.9,1].map(p=>scaleProbability(p,2));
 assert.ok(scores.every((p,i)=>i===0||p>scores[i-1]));
 assert.ok(scores.every(Number.isFinite));assert.equal(scores[2],.5);
});
test("rejects malformed scores and one-class calibration",()=>{
 for(const p of [[NaN,.2],[-.1,.5],[1.1,0],[.2]])assert.throws(()=>calibrationMetrics([0,1],p));
 assert.throws(()=>fitTemperature([1,1],[.1,.9]),/both labels/);
 assert.throws(()=>scaleProbability(.5,0));
});
