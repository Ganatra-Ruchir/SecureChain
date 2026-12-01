// Research-only training; no network or model deployment. Numeric aggregate inputs only.
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {assessCalibration} from "./calibration.mjs";
function benchmark(csv){
 const features=["Avg_min_between_sent_tnx","Avg_min_between_received_tnx","Time_Diff_between_first_and_last_(Mins)","Sent_tnx","Received_Tnx","Number_of_Created_Contracts","Unique_Received_From_Addresses","Unique_Sent_To_Addresses"];
 const header=csv.split(/\r?\n/)[0].split(",");if(header[1]!=="Address"||header[2]!=="FLAG"||features.some((k,i)=>header[i+3]!==k))throw Error("Unexpected source schema");
 const lines=csv.trimEnd().split(/\r?\n/).slice(1);if(lines.length!==4681)throw Error("Unexpected row count");
 const ids=new Map();let malformed=0;
 for(const line of lines){const f=line.split(","),id=f[1]?.toLowerCase(),y=Number(f[2]),x=f.slice(3,11).map(Number);if(!/^0x[0-9a-f]{40}$/.test(id)||!["0","1"].includes(f[2])||x.length!==8||x.some((v,i)=>!f[i+3]?.trim()||!Number.isFinite(v)||v<0)){malformed++;continue;}const row={id,y,x:x.map(Math.log1p)};const group=ids.get(id)??[];group.push(row);ids.set(id,group);}
 let duplicateRows=0,conflictingIds=0;const rows=[];
 for(const group of ids.values()){if(group.some(v=>v.y!==group[0].y||JSON.stringify(v.x)!==JSON.stringify(group[0].x))){conflictingIds+=group.length;continue;}duplicateRows+=group.length-1;rows.push(group[0]);}
 const groups=new Map();for(const row of rows){const k=JSON.stringify(row.x),g=groups.get(k)??[];g.push(row);groups.set(k,g);}
 const byLabel=[[],[]];let ambiguousRows=0;
 for(const g of groups.values()){if(g.some(v=>v.y!==g[0].y)){ambiguousRows+=g.length;continue;}byLabel[g[0].y].push(g);}
 const rng=seed=>{let x=seed>>>0;return()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return(x>>>0)/4294967296;};};
 function shuffle(v,rand){for(let i=v.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[v[i],v[j]]=[v[j],v[i]];}return v;}
 const parts=[[],[],[]],rand=rng(20261202);
 for(const cls of byLabel){shuffle(cls,rand);for(let i=0;i<cls.length;i++)parts[i<Math.floor(cls.length*.6)?0:i<Math.floor(cls.length*.8)?1:2].push(...cls[i]);}
 const [train,val,test]=parts;const mean=features.map((_,i)=>train.reduce((s,r)=>s+r.x[i],0)/train.length),std=mean.map((m,i)=>Math.sqrt(train.reduce((s,r)=>s+(r.x[i]-m)**2,0)/train.length)||1);
 const norm=part=>part.map(r=>({y:r.y,x:r.x.map((v,i)=>(v-mean[i])/std[i])}));
 const [tr,va,te]=parts.map(norm);
 const sigmoid=z=>1/(1+Math.exp(-Math.max(-35,Math.min(35,z))));
 function fit(seed,hidden){
  const random=rng(seed),sizes=[8,...hidden,1],layers=[];
  for(let l=1;l<sizes.length;l++){const n=sizes[l-1],m=sizes[l];layers.push(Array.from({length:m},()=>Array.from({length:n+1},(_,i)=>i===n?0:(random()*2-1)*Math.sqrt(6/(n+m)))));}
  function forward(x,weights=layers){const acts=[x];for(let l=0;l<weights.length;l++){const prev=acts.at(-1);acts.push(weights[l].map(w=>{let z=w[prev.length];for(let j=0;j<prev.length;j++)z+=w[j]*prev[j];return l===weights.length-1?sigmoid(z):Math.tanh(z);}));}return acts;}
  let best=null,bestLoss=Infinity,bestEpoch=0,stale=0;
  for(let epoch=0;epoch<60;epoch++){
   const order=shuffle(Array.from({length:tr.length},(_,i)=>i),random);
   for(let start=0;start<order.length;start+=32){
    const g=layers.map(layer=>layer.map(w=>w.map(()=>0))),batch=order.slice(start,start+32);
    for(const k of batch){
     const row=tr[k],acts=forward(row.x),deltas=Array(layers.length);
     deltas[deltas.length-1]=[acts.at(-1)[0]-row.y];
     for(let l=layers.length-2;l>=0;l--){deltas[l]=acts[l+1].map((v,j)=>{let z=0;for(let n=0;n<deltas[l+1].length;n++)z+=layers[l+1][n][j]*deltas[l+1][n];return z*(1-v*v);});}
     for(let l=0;l<layers.length;l++)for(let n=0;n<layers[l].length;n++){const prev=acts[l];for(let j=0;j<prev.length;j++)g[l][n][j]+=deltas[l][n]*prev[j];g[l][n][prev.length]+=deltas[l][n];}
    }
    for(let l=0;l<layers.length;l++)for(let n=0;n<layers[l].length;n++)for(let j=0;j<layers[l][n].length;j++)layers[l][n][j]-=.035*(g[l][n][j]/batch.length+(j===layers[l][n].length-1?0:.001*layers[l][n][j]));
   }
   const loss=va.reduce((s,r)=>{const q=Math.max(1e-12,Math.min(1-1e-12,forward(r.x).at(-1)[0]));return s-r.y*Math.log(q)-(1-r.y)*Math.log(1-q);},0)/va.length;
   if(loss<bestLoss-1e-5){bestLoss=loss;best=layers.map(l=>l.map(w=>[...w]));bestEpoch=epoch+1;stale=0;}else if(++stale>=8)break;
  }
  return {epochs:bestEpoch,score:r=>forward(r.x,best).at(-1)[0]};
 }
 function metrics(data,scores,threshold){
  let tp=0,fp=0,tn=0,fn=0,brier=0;
  for(let i=0;i<data.length;i++){const y=data[i].y,p=scores[i];brier+=(y-p)**2;if(p>=threshold){if(y)tp++;else fp++;}else if(y)fn++;else tn++;}
  const precision=tp/(tp+fp||1),recall=tp/(tp+fn||1),specificity=tn/(tn+fp||1);
  const ranked=data.map((r,i)=>({y:r.y,p:scores[i]})).sort((a,b)=>b.p-a.p);let positives=0,negatives=0,ap=0,auc=0;
  for(let i=0;i<ranked.length;){let j=i,np=0,nn=0;while(j<ranked.length&&ranked[j].p===ranked[i].p){if(ranked[j].y)np++;else nn++;j++;}auc+=(positives+.5*np)*nn;positives+=np;negatives+=nn;ap+=np/(tp+fn||1)*positives/j;i=j;}
  return {threshold,tp,fp,tn,fn,accuracy:(tp+tn)/data.length,precision,recall,specificity,f1:2*precision*recall/(precision+recall||1),averagePrecision:ap,rocAuc:auc/(positives*negatives||1),brier:brier/data.length,prevalence:(tp+fn)/data.length};
 }
 const results=[];
 for(const [name,hidden] of [["logistic",[]],["neural_network",[16,8]]])for(const seed of [17,43,89]){
   const model=fit(seed,hidden),scores=va.map(model.score);let best={f1:-1,threshold:.5};
   for(let i=10;i<=90;i+=5){const m=metrics(va,scores,i/100);if(m.f1>best.f1)best=m;}
   const testScores=te.map(model.score);
   results.push({model:name,seed,epochs:model.epochs,validation:best,test:metrics(te,testScores,best.threshold),
     calibration:assessCalibration(va.map(r=>r.y),scores,te.map(r=>r.y),testScores)});
 }
 return {version:1,task:"retrospective_ethereum_account_label_classification_research_only",rawRows:lines.length,malformed,duplicateRows,conflictingIds,ambiguousRows,featureCount:features.length,split:parts.map(p=>({rows:p.length,positive:p.filter(r=>r.y===1).length,negative:p.filter(r=>r.y===0).length})),splitSeed:20261202,architecture:[8,16,8,1],results,limitations:["One retrospective dataset; no time-aware or independent external validation.","Account tags are noisy labels, not adjudicated fraud.","Identical selected feature vectors grouped; related entities may still cross partitions.","Conflicting feature groups excluded, potentially inflating performance.","No deployment or contract vulnerability claims. No raw data or trained weights redistributed."]};
}
const [input,output,...extra]=process.argv.slice(2);
if(!input||!output||extra.length)throw Error("Usage: node ml/real-benchmark.mjs Complete.csv new-report.json");
const buf=await readFile(input);
if(buf.length!==1016388||createHash("sha1").update("blob "+buf.length+"\0").update(buf).digest("hex")!=="2e41ba00e00a4a783cae0bd4df0d0d198888ccb1")throw Error("Unexpected source blob");
const report={source:{"repository":"https://github.com/sfarrugia15/Ethereum_Fraud_Detection","commit":"7c71cb8d103e94e8d441463803b96a4b80de0f96","gitBlob":"2e41ba00e00a4a783cae0bd4df0d0d198888ccb1","path":"Account_Stats/Complete.csv","sourceUrl":"https://raw.githubusercontent.com/sfarrugia15/Ethereum_Fraud_Detection/7c71cb8d103e94e8d441463803b96a4b80de0f96/Account_Stats/Complete.csv","license":"No explicit repository license found; no source data or weights redistributed."},...benchmark(buf.toString("utf8"))};
await writeFile(output,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
console.log(JSON.stringify({split:report.split,results:report.results.map(({model,seed,epochs,test})=>({model,seed,epochs,test}))}));
