import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const report=JSON.parse(await readFile(new URL("../ml/real-benchmark-results.json",import.meta.url),"utf8"));
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,`Metric mismatch: ${a} != ${b}`);
test("published dataset counts reconcile and all splits contain both classes",()=>{
  assert.equal(report.rawRows,4681);
  assert.equal(report.rawRows-report.malformed-report.duplicateRows-report.conflictingIds-report.ambiguousRows,report.split.reduce((s,p)=>s+p.rows,0));
  assert.equal(report.split.length,3);
  for(const p of report.split){assert.equal(p.positive+p.negative,p.rows);assert.ok(p.positive>0&&p.negative>0);}
  assert.equal(report.split[2].rows,818);
  assert.match(report.source.gitBlob,/^[0-9a-f]{40}$/);
});
test("each published confusion matrix matches split support and derived metrics",()=>{
  for(const row of report.results){
    for(const [key,index] of [["validation",1],["test",2]]){
      const m=row[key],p=report.split[index];
      for(const n of ["tp","fp","tn","fn"])assert.ok(Number.isSafeInteger(m[n])&&m[n]>=0);
      assert.equal(m.tp+m.fn,p.positive);assert.equal(m.tn+m.fp,p.negative);
      close(m.accuracy,(m.tp+m.tn)/p.rows);
      close(m.precision,m.tp/(m.tp+m.fp||1));close(m.recall,m.tp/(m.tp+m.fn||1));
      close(m.specificity,m.tn/(m.tn+m.fp||1));
      close(m.f1,2*m.precision*m.recall/(m.precision+m.recall||1));
      close(m.prevalence,p.positive/p.rows);
      for(const k of ["averagePrecision","rocAuc","brier","threshold"])assert.ok(Number.isFinite(m[k])&&m[k]>=0&&m[k]<=1);
    }
    assert.equal(row.validation.threshold,row.test.threshold);
    assert.ok(row.epochs>=1&&row.epochs<=60);
  }
  for(const name of ["logistic","neural_network"])assert.deepEqual(report.results.filter(r=>r.model===name).map(r=>r.seed),[17,43,89]);
  assert.equal(report.results.length,6);
  assert.deepEqual(report.architecture,[8,16,8,1]);
});
test("runner rejects wrong source blob and does not create output",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"securechain-benchmark-"));
  try{
    const input=join(dir,"wrong.csv"),output=join(dir,"report.json");
    await writeFile(input,"not the pinned dataset");
    const runner=fileURLToPath(new URL("../ml/real-benchmark.mjs",import.meta.url));
    const proc=spawnSync(process.execPath,[runner,input,output],{encoding:"utf8",timeout:5000});
    assert.notEqual(proc.status,0);assert.match(proc.stderr,/Unexpected source blob/);
    await assert.rejects(readFile(output),{code:"ENOENT"});
  }finally{await rm(dir,{recursive:true,force:true});}
});
