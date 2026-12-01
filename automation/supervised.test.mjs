import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {trainSupervised,inspectModel,researchPredict,FEATURES,LABELS} from "../ml/supervised.mjs";
const h=x=>createHash("sha256").update(String(x)).digest("hex");
function fixture(){
 return {version:1,provenance:{source:"generated fixture",version:"1",license:"original",originalSha256:h("fixture"),kind:"synthetic"},
 rows:Array.from({length:300},(_,i)=>{
  const n=i%8,base=[n&1?1000:10,n&2?1000:10,n&4?1000:10,10+i%3,10+i%5,100+i];
  return {id:h("id"+i),family:h("family"+i),observedAt:new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10),
    features:Object.fromEntries(FEATURES.map((k,j)=>[k,base[j]])),labels:Object.fromEntries(LABELS.map((k,j)=>[k,(n>>j)&1]))};
 })};
}
test("fits deterministic multi-label models with disjoint chronological holdout and metrics",()=>{
 const d=fixture(),m=trainSupervised(d);
 assert.deepEqual(m,trainSupervised(d));assert.equal(m.split.train,180);assert.equal(m.split.validation,60);assert.equal(m.split.test,60);
 assert.equal(m.heads.length,3);assert.ok(m.heads.every(h=>h.status==="holdout_passed"&&h.test.averagePrecision>.9));
 assert.equal(m.deploymentStatus,"research_only_not_externally_validated");
 assert.equal(researchPredict(m,d.rows[1].features).status,"abstained");
});
test("rejects duplicate rows, extra identifier features and invalid labels",()=>{
 const d=fixture();d.rows[1].id=d.rows[0].id;assert.throws(()=>trainSupervised(d),/duplicate/);
 const e=fixture();e.rows[1].features.address=1;assert.throws(()=>trainSupervised(e),/feature schema/);
 const f=fixture();f.rows[1].labels.reentrancy=2;assert.throws(()=>trainSupervised(f),/dataset row/);
});
test("purges groups spanning time boundaries; abstains on rare classes",()=>{
 const d=fixture();d.rows[299].family=d.rows[0].family;
 for(const r of d.rows)r.labels.reentrancy=0;
 const m=trainSupervised(d);assert.equal(m.split.discarded,2);assert.equal(m.heads[2].status,"abstained");
});
test("checks manifest checksum and rejects extrapolation",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const m=trainSupervised(d);
 assert.equal(inspectModel(m).version,1);
 assert.throws(()=>inspectModel({...m,algorithm:"other"}),/integrity/);
 const result=researchPredict(m,d.rows[1].features);assert.equal(result.status,"research_only");
 assert.equal(result.labels[0].contributions.length,6);
 assert.equal(researchPredict(m,{...d.rows[1].features,source_lines:1000000}).status,"abstained");
});
