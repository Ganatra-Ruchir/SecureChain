// Offline, numeric-only research baseline. No code execution, contract calls, or transaction capability.
import {createHash} from "node:crypto";
import {calibrationMetrics} from "./calibration.mjs";
export const FEATURES=Object.freeze(["source_lines","function_count","state_variable_count","external_call_count","branch_count","bytecode_bytes"]);
export const LABELS=Object.freeze(["access_control","arithmetic","reentrancy"]);
const MAX_ROWS=30000,MIN_PER_CLASS=5;
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const validHash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function featureVector(obj){
  if(!exact(obj,FEATURES)||FEATURES.some(k=>!Number.isSafeInteger(obj[k])||obj[k]<0||obj[k]>10000000))throw Error("Invalid numeric feature schema");
  return FEATURES.map(k=>Math.log1p(obj[k]));
}
function rows(dataset){
  if(!dataset||!exact(dataset,["version","provenance","rows"])||dataset.version!==1||
      !exact(dataset.provenance,["source","version","license","originalSha256","kind"])||
      !["synthetic","public_research","authorized_local"].includes(dataset.provenance.kind)||
      !validHash(dataset.provenance.originalSha256)||
      ["source","version","license"].some(k=>typeof dataset.provenance[k]!=="string"||!dataset.provenance[k].trim()||dataset.provenance[k].length>400)||
      !Array.isArray(dataset.rows)||dataset.rows.length<90||dataset.rows.length>MAX_ROWS)throw Error("Invalid dataset or provenance");
  const seen=new Set(),vectors=new Map();
  return dataset.rows.map(r=>{
    if(!exact(r,["id","family","observedAt","features","labels"])||!validHash(r.id)||!validHash(r.family)||seen.has(r.id)||
       typeof r.observedAt!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(r.observedAt)||
       !Number.isFinite(Date.parse(r.observedAt))||new Date(r.observedAt).toISOString().slice(0,10)!==r.observedAt||
       !exact(r.labels,LABELS)||LABELS.some(k=>r.labels[k]!==0&&r.labels[k]!==1))throw Error("Invalid or duplicate dataset row");
    seen.add(r.id);
    const x=featureVector(r.features),key=JSON.stringify(x);
    // Conservatively reject identical feature vectors assigned to different families.
    // This is not a substitute for upstream bytecode-family grouping.
    if(vectors.has(key)&&vectors.get(key)!==r.family)throw Error("Identical numeric features cross family boundaries");
    vectors.set(key,r.family);
    return {id:r.id,family:r.family,time:r.observedAt,x,y:LABELS.map(k=>r.labels[k])};
  });
}
export function chronologicalSplit(input){
  const sorted=[...input].sort((a,b)=>a.time.localeCompare(b.time)||a.id.localeCompare(b.id));
  const a=sorted[Math.floor(sorted.length*.60)].time,b=sorted[Math.floor(sorted.length*.80)].time;
  if(a===b)throw Error("Insufficient date separation");
  const families=new Map();
  for(const row of sorted){const partition=row.time<a?0:row.time<b?1:2;const set=families.get(row.family)??new Set();set.add(partition);families.set(row.family,set);}
  const parts=[[],[],[]];let discarded=0;
  for(const row of sorted){if(families.get(row.family).size!==1){discarded++;continue;}parts[row.time<a?0:row.time<b?1:2].push(row);}
  if(parts.some(x=>x.length<20))throw Error("Insufficient family-disjoint chronological partitions");
  return {train:parts[0],validation:parts[1],test:parts[2],discarded,cutoffs:[a,b]};
}
const sigmoid=x=>1/(1+Math.exp(-Math.max(-40,Math.min(40,x))));
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
function scale(train){
  const mean=FEATURES.map((_,i)=>train.reduce((s,r)=>s+r.x[i],0)/train.length);
  const std=mean.map((m,i)=>Math.sqrt(train.reduce((s,r)=>s+(r.x[i]-m)**2,0)/train.length)||1);
  const min=mean.map((_,i)=>train.reduce((v,r)=>Math.min(v,r.x[i]),Infinity));
  const max=mean.map((_,i)=>train.reduce((v,r)=>Math.max(v,r.x[i]),-Infinity));
  return {mean,std,min,max};
}
const standardize=(x,s)=>x.map((v,i)=>(v-s.mean[i])/s.std[i]);
function fit(train,scaler,index){
  const data=train.map(r=>({x:[1,...standardize(r.x,scaler)],y:r.y[index]}));
  const w=Array(FEATURES.length+1).fill(0);
  for(let epoch=0;epoch<250;epoch++){
    const gradient=w.map(()=>0);
    for(const row of data){const error=sigmoid(dot(w,row.x))-row.y;for(let j=0;j<w.length;j++)gradient[j]+=error*row.x[j];}
    for(let j=0;j<w.length;j++)w[j]-=.12*(gradient[j]/data.length+(j?.01*w[j]:0));
  }
  return w;
}
const score=(r,s,w)=>sigmoid(dot(w,[1,...standardize(r.x,s)]));
function metrics(y,p,t){
  let tp=0,fp=0,tn=0,fn=0,brier=0;
  for(let i=0;i<y.length;i++){
    const guess=p[i]>=t;brier+=(p[i]-y[i])**2;
    if(y[i]){if(guess)tp++;else fn++;}else{if(guess)fp++;else tn++;}
  }
  const precision=tp/(tp+fp||1),recall=tp/(tp+fn||1);
  const ranked=y.map((v,i)=>({v,p:p[i]})).sort((a,b)=>b.p-a.p);
  // Group tied scores before integrating precision-recall.
  let positives=0,seen=0,ap=0;
  for(let i=0;i<ranked.length;){let j=i,n=0;while(j<ranked.length&&ranked[j].p===ranked[i].p){n+=ranked[j].v;j++;}positives+=n;seen=j;ap+=n/(tp+fn||1)*positives/seen;i=j;}
  return {tp,fp,tn,fn,precision,recall,f1:2*precision*recall/(precision+recall||1),averagePrecision:ap,brier:brier/y.length,prevalence:(tp+fn)/y.length};
}
function support(part,index){const pos=part.reduce((s,r)=>s+r.y[index],0);return pos>=MIN_PER_CLASS&&part.length-pos>=MIN_PER_CLASS;}
function threshold(y,p){let best={f1:-1,t:.5};for(let i=10;i<=90;i+=5){const t=i/100,m=metrics(y,p,t);if(m.f1>best.f1)best={f1:m.f1,t};}return best.t;}
export function trainSupervised(dataset){
  const data=rows(dataset),split=chronologicalSplit(data),s=scale(split.train);
  const heads=LABELS.map((label,i)=>{
    if(![split.train,split.validation,split.test].every(p=>support(p,i)))return {label,status:"abstained",reason:"Insufficient positive/negative support in each split"};
    const weights=fit(split.train,s,i),v=split.validation.map(r=>score(r,s,weights));
    const t=threshold(split.validation.map(r=>r.y[i]),v);
    const validation=metrics(split.validation.map(r=>r.y[i]),v,t);
    const test=metrics(split.test.map(r=>r.y[i]),split.test.map(r=>score(r,s,weights)),t);
    const prior=split.train.reduce((sum,r)=>sum+r.y[i],0)/split.train.length;
    const baselineBrier=split.test.reduce((sum,r)=>sum+(prior-r.y[i])**2,0)/split.test.length;
    const passes=validation.f1>=.5&&test.precision>=.65&&test.recall>=.5&&test.averagePrecision>=test.prevalence+.10&&test.brier<baselineBrier;
    return {label,status:passes?"holdout_passed":"abstained",reason:passes?"Internal holdout only":"Holdout quality gates failed",weights,threshold:t,validation,test,baselineBrier};
  });
  const payload={version:1,algorithm:"regularized_multilabel_logistic",featureNames:[...FEATURES],labelNames:[...LABELS],
    provenance:dataset.provenance,datasetSha256:digest(dataset),split:{train:split.train.length,validation:split.validation.length,test:split.test.length,
    discarded:split.discarded,cutoffs:split.cutoffs,familyCounts:[split.train,split.validation,split.test].map(p=>new Set(p.map(r=>r.family)).size)},scaler:s,heads,
    deploymentStatus:"research_only_not_externally_validated"};
  return {...payload,integrity:digest(payload)};
}
export function inspectModel(model){
  if(!model||!validHash(model.integrity))throw Error("Invalid model manifest");
  const {integrity,...payload}=model;
  if(digest(payload)!==integrity||payload.version!==1||payload.algorithm!=="regularized_multilabel_logistic"||
      JSON.stringify(payload.featureNames)!==JSON.stringify(FEATURES)||JSON.stringify(payload.labelNames)!==JSON.stringify(LABELS)||
      payload.deploymentStatus!=="research_only_not_externally_validated")throw Error("Model manifest integrity or schema mismatch");
  const s=payload.scaler;
  for(const key of ["mean","std","min","max"])if(!Array.isArray(s?.[key])||s[key].length!==FEATURES.length||!s[key].every(Number.isFinite))throw Error("Invalid scaler");
  if(s.std.some(v=>v<=0)||s.min.some((v,i)=>v>s.max[i]))throw Error("Invalid scaler bounds");
  if(!Array.isArray(payload.heads)||payload.heads.length!==LABELS.length||payload.heads.some((h,i)=>h?.label!==LABELS[i]||!["holdout_passed","abstained"].includes(h.status)||
    (h.status==="holdout_passed"&&(!Array.isArray(h.weights)||h.weights.length!==FEATURES.length+1||!h.weights.every(Number.isFinite)||!Number.isFinite(h.threshold)||h.threshold<0||h.threshold>1))))throw Error("Invalid model heads");
  return payload;
}
export function researchPredict(model,features){
  const m=inspectModel(model),x=featureVector(features),s=m.scaler;
  if(m.provenance?.kind==="synthetic")return {status:"abstained",reason:"Synthetic fixture models are not usable on real contracts"};
  if(x.some((v,i)=>v<s.min[i]||v>s.max[i]))return {status:"abstained",reason:"Outside observed training feature range"};
  const z=standardize(x,s);
  return {status:"research_only",warning:"Not an audit, exploit prediction, or calibrated vulnerability probability. Independent validation required.",
    labels:m.heads.map(h=>h.status!=="holdout_passed"?{label:h.label,status:"abstained",reason:h.reason}:{
      label:h.label,status:"research_score",score:sigmoid(dot(h.weights,[1,...z])),threshold:h.threshold,
      contributions:FEATURES.map((name,i)=>({name,logitContribution:z[i]*h.weights[i+1]}))})};
}

// Family-macro diagnostics: each supplied family receives equal weight per
// applicable class, including abstentions. These are descriptive, not confidence intervals.
function familyDiagnostics(future,eligible,scores,index,threshold){
  const groups=new Map(),accepted=new Map(eligible.map((r,i)=>[r.id,scores[i]]));
  for(const row of future){
    const g=groups.get(row.family)??{positive:0,negative:0,acceptedPositive:0,acceptedNegative:0,tp:0,fp:0};
    const positive=row.y[index]===1,p=accepted.get(row.id);
    g[positive?"positive":"negative"]++;
    if(p!==undefined){g[positive?"acceptedPositive":"acceptedNegative"]++;if(p>=threshold)g[positive?"tp":"fp"]++;}
    groups.set(row.family,g);
  }
  const all=[...groups.values()],pos=all.filter(g=>g.positive),neg=all.filter(g=>g.negative),alerts=all.filter(g=>g.tp+g.fp);
  const mean=(list,fn)=>list.length?list.reduce((n,g)=>n+fn(g),0)/list.length:null;
  return {families:all.length,positiveFamilies:pos.length,negativeFamilies:neg.length,alertFamilies:alerts.length,
    largestFamilyFraction:all.reduce((n,g)=>Math.max(n,g.positive+g.negative),0)/future.length,
    positiveCoverage:mean(pos,g=>g.acceptedPositive/g.positive),
    negativeCoverage:mean(neg,g=>g.acceptedNegative/g.negative),
    fullCohortRecall:mean(pos,g=>g.tp/g.positive),
    precision:mean(alerts,g=>g.tp/(g.tp+g.fp)),
    falsePositiveRate:mean(neg,g=>g.acceptedNegative?g.fp/g.acceptedNegative:0),
    falsePositiveRateNote:"Family mean over negative-bearing families; zero accepted negatives contribute zero; interpret with negative coverage."};
}
// Independent candidate evaluation. All original rows (including discarded
// families and internal holdout) are excluded from the external cohort.
export function evaluateExternal(model,development,external){
  const m=inspectModel(model);
  const original=rows(development),future=rows(external);
  if(development.provenance.kind==="synthetic"||external.provenance.kind==="synthetic")
    throw Error("External validation requires nonsynthetic authorized datasets");
  if(m.datasetSha256!==digest(development)||model.integrity!==trainSupervised(development).integrity)
    throw Error("Model does not reproduce from supplied development dataset");
  if(external.provenance.originalSha256===development.provenance.originalSha256||
     external.provenance.source.trim().toLowerCase()===development.provenance.source.trim().toLowerCase())
    throw Error("External candidate requires a different source and original digest");
  const ids=new Set(original.map(r=>r.id)),families=new Set(original.map(r=>r.family)),
    vectors=new Set(original.map(r=>JSON.stringify(r.x)));
  const end=original.reduce((last,r)=>r.time>last?r.time:last,"");
  if(future.some(r=>r.time<=end))throw Error("External observations must follow all development observations");
  if(future.some(r=>ids.has(r.id)||families.has(r.family)||vectors.has(JSON.stringify(r.x))))
    throw Error("External candidate overlaps development identifiers, families or numeric vectors");
  const s=m.scaler;
  const eligible=future.filter(r=>r.x.every((v,i)=>v>=s.min[i]&&v<=s.max[i]));
  const coverage=eligible.length/future.length;
  const split=chronologicalSplit(original);
  const heads=m.heads.map((h,i)=>{
    const fullSupport={positive:future.reduce((n,r)=>n+r.y[i],0),negative:future.reduce((n,r)=>n+1-r.y[i],0)};
    const eligibleSupport={positive:eligible.reduce((n,r)=>n+r.y[i],0),negative:eligible.reduce((n,r)=>n+1-r.y[i],0)};
    const abstainedSupport={positive:fullSupport.positive-eligibleSupport.positive,negative:fullSupport.negative-eligibleSupport.negative};
    const classCoverage={positive:fullSupport.positive?eligibleSupport.positive/fullSupport.positive:null,
      negative:fullSupport.negative?eligibleSupport.negative/fullSupport.negative:null};
    const base={label:h.label,fullSupport,eligibleSupport,abstainedSupport,coverage,classCoverage};
    if(h.status!=="holdout_passed"||!support(eligible,i))
      return {...base,status:"abstained",reason:"Internal head unavailable or insufficient external support"};
    const y=eligible.map(r=>r.y[i]),p=eligible.map(r=>score(r,s,h.weights));
    const prior=split.train.reduce((n,r)=>n+r.y[i],0)/split.train.length;
    const baselineBrier=y.reduce((n,v)=>n+(prior-v)**2,0)/y.length;
    const measured=metrics(y,p,h.threshold);
    const falsePositiveRate=measured.fp/(measured.fp+measured.tn);
    const fullCohortRecall=measured.tp/fullSupport.positive;
    const probabilityDiagnostics=calibrationMetrics(y,p);
    const family=familyDiagnostics(future,eligible,p,i,h.threshold);
    const gates={overallCoverage:coverage>=.8,positiveCoverage:classCoverage.positive>=.8,
      negativeCoverage:classCoverage.negative>=.8,precision:measured.precision>=.65,
      fullCohortRecall:fullCohortRecall>=.5,averagePrecision:measured.averagePrecision>=measured.prevalence+.1,
      brier:measured.brier<baselineBrier,familySupport:family.positiveFamilies>=10&&family.negativeFamilies>=10,
      familyPositiveCoverage:family.positiveCoverage>=.8,familyNegativeCoverage:family.negativeCoverage>=.8,
      familyRecall:family.fullCohortRecall>=.5,familyPrecision:family.precision!==null&&family.precision>=.65};
    const passes=Object.values(gates).every(Boolean);
    return {...base,status:passes?"candidate_gate_passed":"candidate_gate_failed",threshold:h.threshold,
      metrics:measured,falsePositiveRate,fullCohortRecall,baselineBrier,probabilityDiagnostics,family,gates};
  });
  const payload={version:3,method:"frozen_model_external_candidate_evaluation",
    modelIntegrity:model.integrity,developmentDigest:m.datasetSha256,externalDigest:digest(external),
    developmentEnd:end,externalStart:future.reduce((min,r)=>r.time<min?r.time:min,"9999-12-31"),
    totalRows:future.length,eligibleRows:eligible.length,abstainedRows:future.length-eligible.length,
    coverage,externalFamilies:new Set(future.map(r=>r.family)).size,eligibleFamilies:new Set(eligible.map(r=>r.family)).size,heads,provenance:external.provenance,
    limitation:"Source independence, family assignments, dates, labels and licensing require independent verification; a passing numeric gate is not certification."};
  return {...payload,integrity:digest(payload)};
}
