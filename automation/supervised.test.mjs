import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {trainSupervised,inspectModel,researchPredict,evaluateExternal,FEATURES,LABELS} from "../ml/supervised.mjs";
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

function externalFixture(){
 const d=fixture();d.provenance={source:"simulated second source",version:"1",license:"original",originalSha256:h("external"),kind:"authorized_local"};
 d.rows=d.rows.slice(0,120).map((r,i)=>({...r,id:h("external-id"+i),family:h("external-family"+i),
  observedAt:new Date(Date.UTC(2022,0,i+1)).toISOString().slice(0,10),
  features:{...r.features,bytecode_bytes:101+i}}));
 return d;
}
test("external evaluator freezes the development model and reports coverage",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const model=trainSupervised(d);
 const future=externalFixture(),r=evaluateExternal(model,d,future);
 assert.equal(r.totalRows,120);assert.equal(r.eligibleRows,120);assert.equal(r.coverage,1);
 assert.ok(r.heads.every(x=>x.status==="candidate_gate_passed"));
 assert.ok(r.heads.every(x=>x.metrics.tp+x.metrics.fp+x.metrics.tn+x.metrics.fn===120));
 assert.equal(r.modelIntegrity,model.integrity);
 future.rows[0].features.bytecode_bytes=999999;
 const o=evaluateExternal(model,d,future);assert.equal(o.abstainedRows,1);
 assert.equal(o.eligibleRows,119);assert.equal(o.heads[0].eligibleSupport.positive+o.heads[0].eligibleSupport.negative,119);
});
test("external evaluator rejects temporal, family, identifier, feature and source overlap",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const m=trainSupervised(d);
 const change=(fn,re)=>{const x=externalFixture();fn(x);assert.throws(()=>evaluateExternal(m,d,x),re);};
 change(x=>x.rows[0].observedAt=d.rows.at(-1).observedAt,/follow all/);
 change(x=>x.rows[0].family=d.rows[0].family,/overlaps/);
 change(x=>x.rows[0].id=d.rows[0].id,/overlaps/);
 change(x=>x.rows[0].features={...d.rows[0].features},/overlaps/);
 change(x=>x.provenance.originalSha256=d.provenance.originalSha256,/different source/);
 change(x=>x.provenance.source=d.provenance.source,/different source/);
 change(x=>x.provenance.kind="synthetic",/nonsynthetic/);
 const changed=structuredClone(d);changed.provenance.version="2";
 assert.throws(()=>evaluateExternal(m,changed,externalFixture()),/does not reproduce/);
});
test("external evaluator abstains for inadequate coverage or support",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const m=trainSupervised(d),x=externalFixture();
 for(let i=0;i<30;i++)x.rows[i].features.bytecode_bytes=100000+i;
 const r=evaluateExternal(m,d,x);
 assert.equal(r.coverage,.75);assert.ok(r.heads.every(h=>h.status==="candidate_gate_failed"));
 for(const row of x.rows)row.labels.reentrancy=0;
 assert.equal(evaluateExternal(m,d,x).heads[2].status,"abstained");
});

test("aggregate coverage cannot conceal disproportionate positive-case abstention",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const model=trainSupervised(d),x=externalFixture();
 const positive=x.rows.filter(r=>r.labels.access_control===1);
 for(let i=0;i<15;i++)positive[i].features.bytecode_bytes=100000+i;
 const report=evaluateExternal(model,d,x),head=report.heads[0];
 assert.equal(report.version,3);assert.equal(report.coverage,.875);
 assert.equal(head.classCoverage.positive,.75);assert.equal(head.classCoverage.negative,1);
 assert.equal(head.abstainedSupport.positive,15);assert.equal(head.gates.overallCoverage,true);
 assert.equal(head.gates.positiveCoverage,false);assert.equal(head.status,"candidate_gate_failed");
 assert.equal(head.fullCohortRecall,head.metrics.tp/head.fullSupport.positive);
 assert.ok(head.fullCohortRecall<head.metrics.recall);
 assert.equal(report.externalFamilies,120);assert.equal(report.eligibleFamilies,105);
 assert.equal(head.probabilityDiagnostics.rows,105);
 assert.equal(head.probabilityDiagnostics.reliability.reduce((n,b)=>n+b.count,0),105);
});
test("empty positive class has explicit null coverage, never a passing head",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const model=trainSupervised(d),x=externalFixture();
 for(const r of x.rows)r.labels.access_control=0;
 const head=evaluateExternal(model,d,x).heads[0];
 assert.equal(head.classCoverage.positive,null);assert.equal(head.status,"abstained");
});

test("large related families cannot mask low coverage across other families",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const model=trainSupervised(d),x=externalFixture();
 const pos=x.rows.filter(r=>r.labels.access_control===1);
 for(const r of pos.slice(0,50))r.family=h("one large external family");
 for(const [i,r] of pos.slice(50).entries())r.features.bytecode_bytes=100000+i;
 const report=evaluateExternal(model,d,x),head=report.heads[0];
 assert.equal(head.gates.overallCoverage,true);
 assert.equal(head.gates.positiveCoverage,true);
 assert.equal(head.family.positiveFamilies,11);
 assert.ok(Math.abs(head.family.positiveCoverage-1/11)<1e-12);
 assert.equal(head.gates.familyPositiveCoverage,false);
 assert.equal(head.status,"candidate_gate_failed");
});
test("many records from a single family cannot meet independent family support gate",()=>{
 const d=fixture();d.provenance.kind="authorized_local";const model=trainSupervised(d),x=externalFixture();
 for(const r of x.rows)r.family=h("single external family");
 const result=evaluateExternal(model,d,x);
 assert.equal(result.coverage,1);assert.equal(result.externalFamilies,1);
 assert.ok(result.heads.every(h=>h.gates.familySupport===false&&h.status==="candidate_gate_failed"));
 assert.ok(result.heads.every(h=>h.family.largestFamilyFraction===1));
});
