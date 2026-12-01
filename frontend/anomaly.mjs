// Local, unsupervised isolation forest for aggregate evidence windows.
// Not a vulnerability classifier, attack detector, probability of loss or LLM.
const WIDTH=16, MAX_WINDOWS=512, MIN_TRAIN=24, MIN_CALIBRATION=8, TREES=64, SAMPLE=64;
const features=["Administrative events","Distinct contracts","Ownership changes","Contract pauses","Contract upgrades","Distinct event blocks"];
const kinds=["ownership_changed","contract_paused","contract_upgraded"];
function rand(seed){let x=seed>>>0;return()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296;};}
function correction(n){if(n<=1)return 0;let h=0;for(let i=1;i<n;i++)h+=1/i;return 2*h-2*(n-1)/n;}
function splitTree(rows,depth,limit,rng){
  if(rows.length<2||depth>=limit)return {size:rows.length};
  const choices=[];
  for(let j=0;j<features.length;j++){
    let min=Infinity,max=-Infinity;
    for(const row of rows){min=Math.min(min,row[j]);max=Math.max(max,row[j]);}
    if(max>min)choices.push([j,min,max]);
  }
  if(!choices.length)return {size:rows.length};
  const [j,min,max]=choices[Math.floor(rng()*choices.length)];
  const cut=min+(max-min)*rng();
  const left=[],right=[];
  for(const row of rows)(row[j]<=cut?left:right).push(row);
  if(!left.length||!right.length)return {size:rows.length};
  return {j,cut,left:splitTree(left,depth+1,limit,rng),right:splitTree(right,depth+1,limit,rng)};
}
function path(tree,row,depth=0){
  return Object.hasOwn(tree,"size")?depth+correction(tree.size):path(row[tree.j]<=tree.cut?tree.left:tree.right,row,depth+1);
}
function fit(rows){
  const rng=rand(0x51ec2026),n=Math.min(SAMPLE,rows.length),trees=[];
  for(let i=0;i<TREES;i++){
    const indices=rows.map((_,j)=>j);
    for(let j=0;j<n;j++){const k=j+Math.floor(rng()*(indices.length-j));[indices[j],indices[k]]=[indices[k],indices[j]];}
    trees.push(splitTree(indices.slice(0,n).map(j=>rows[j]),0,Math.ceil(Math.log2(n)),rng));
  }
  return row=>Math.pow(2,-trees.reduce((sum,t)=>sum+path(t,row),0)/trees.length/correction(n));
}
const median=values=>{const s=[...values].sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length%2?s[i]:(s[i-1]+s[i])/2;};
function windows(state){
  if(!Array.isArray(state?.events)||state.events.length>50000||!Number.isSafeInteger(state.height)||state.height<0)
    throw Error("Invalid checkpoint for learning");
  if(!state.events.length)return [];
  let first=state.height,chain=null;
  for(const e of state.events){
    if(!Number.isSafeInteger(e.blockNumber)||e.blockNumber<0||e.blockNumber>state.height||
       !Number.isSafeInteger(e.chainId)||e.chainId<1||e.finalized!==true||!kinds.includes(e.kind)||typeof e.contract!=="string")
      throw Error("Invalid learning evidence");
    if(chain!==null&&chain!==e.chainId)throw Error("Mixed chain learning is not supported");
    chain=e.chainId;first=Math.min(first,e.blockNumber);
  }
  // Infer coverage only from first observed event through last checkpoint; omit partial windows.
  const low=Math.ceil(first/WIDTH)*WIDTH;
  const last=Math.floor((state.height+1)/WIDTH)*WIDTH-WIDTH;
  const start=Math.max(low,last-(MAX_WINDOWS-1)*WIDTH);
  if(last<start)return [];
  const bins=Array.from({length:(last-start)/WIDTH+1},(_,i)=>({start:start+i*WIDTH,counts:[0,0,0],contracts:new Set(),blocks:new Set()}));
  for(const e of state.events){
    if(e.blockNumber<start||e.blockNumber>=last+WIDTH)continue;
    const bin=bins[Math.floor((e.blockNumber-start)/WIDTH)];
    bin.counts[kinds.indexOf(e.kind)]++;bin.contracts.add(e.contract);bin.blocks.add(e.blockNumber);
  }
  return bins.map(b=>({start:b.start,end:b.start+WIDTH-1,values:[b.counts.reduce((a,c)=>a+c,0),b.contracts.size,...b.counts,b.blocks.size]}));
}
export function learnAnomaly(state){
  const all=windows(state);
  const unavailable=reason=>({status:"abstained",method:"isolation_forest",reason,windows:all.length,windowBlocks:WIDTH});
  if(all.length<MIN_TRAIN+MIN_CALIBRATION+1)return unavailable("Need at least 33 complete 16-block windows of history.");
  const historical=all.slice(0,-1),target=all.at(-1);
  const cut=Math.max(MIN_TRAIN,Math.floor(historical.length*.75));
  const train=historical.slice(0,cut),calibration=historical.slice(cut);
  if(calibration.length<MIN_CALIBRATION)return unavailable("Insufficient chronological calibration windows.");
  if(train.filter(w=>w.values[0]>0).length<8)return unavailable("Training history is too sparse (need eight nonempty training windows).");
  const x=train.map(w=>w.values);
  if(!features.some((_,i)=>x.some(v=>v[i]!==x[0][i])))return unavailable("Training features have no variation.");
  const score=fit(x),scores=calibration.map(w=>score(w.values)),observed=score(target.values);
  const empirical=(1+scores.filter(s=>s>=observed).length)/(scores.length+1);
  const comparisons=features.map((name,i)=>({name,observed:target.values[i],trainingMedian:median(x.map(r=>r[i])),
    trainingMin:Math.min(...x.map(r=>r[i])),trainingMax:Math.max(...x.map(r=>r[i]))}));
  return {status:"trained",method:"isolation_forest",trees:TREES,windowBlocks:WIDTH,trainingWindows:train.length,
    calibrationWindows:calibration.length,trainingRange:[train[0].start,train.at(-1).end],
    calibrationRange:[calibration[0].start,calibration.at(-1).end],targetRange:[target.start,target.end],
    anomalyScore:observed,empiricalTailFraction:empirical,comparisons,
    interpretation:"Unusual relative to this checkpoint's earlier windows, not proof of malicious activity. Tail fraction is descriptive and not a calibrated attack probability.",
    provenance:"imported_checkpoint_not_independently_authenticated"};
}
