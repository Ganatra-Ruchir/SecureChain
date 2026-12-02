import {setCaseCheckpoint,setCaseEvidence,renderRing,renderChartLegend,renderChartBars} from "./cases.mjs";
import {inspectAssistantReport} from "./assistant-report.mjs";
import {explainEvidence} from "./explain.mjs";
import {learnAnomaly} from "./anomaly.mjs";
import {inspectCheckpoint,evidenceId,evidenceSummary,filterEvidence,makePolicy,appendReview,replayHistory,exportReview,restoreReview,carryReview} from "./evidence.mjs";
const $=id=>document.getElementById(id),reviews=new Map(),pageSize=25;
let state=null,page=0,selected=null,history=[],revision=0,sample=false;
const label=s=>s.replaceAll("_"," ");
function download(name,value){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function cell(row,value){const c=document.createElement("td");c.textContent=value;row.append(c);return c;}
function render(){
  const events=state?.events??[];
  const summary=evidenceSummary(events,reviews);
  for(const k of ["total","review_required","investigating","resolved"])$(k).textContent=state?String(summary[k]):"—";
  const filtered=filterEvidence(events,{query:$("search").value,kind:$("kind").value,status:$("status").value,reviews});
  const order=$("sort").value;
  const rank={review_required:0,investigating:1,resolved:2};
  filtered.sort((a,b)=>(order==="pending"?(rank[reviews.get(evidenceId(a))?.status??"review_required"]-rank[reviews.get(evidenceId(b))?.status??"review_required"]):0)||
    (order==="oldest"?a.blockNumber-b.blockNumber||a.logIndex-b.logIndex:b.blockNumber-a.blockNumber||b.logIndex-a.logIndex));
  $("review-progress").max=Math.max(1,summary.total);$("review-progress").value=summary.resolved;
  $("review-percent").textContent=summary.total?Math.round(summary.resolved/summary.total*100)+"%":"—";
  $("review-context").textContent=state?summary.resolved+" of "+summary.total+" evidence records resolved by operator.":"No checkpoint imported.";
  page=Math.min(page,Math.max(0,Math.ceil(filtered.length/pageSize)-1));
  $("rows").replaceChildren();
  if(!filtered.length){const row=document.createElement("tr");const td=cell(row,state?"No matching events":"Import a checkpoint to begin");td.colSpan=5;$("rows").append(row);}
  for(const e of filtered.slice(page*pageSize,(page+1)*pageSize)){
    const row=document.createElement("tr");
    cell(row,label(e.kind));cell(row,e.chainId+" / "+e.blockNumber);const addr=cell(row,e.contract.slice(0,10)+"…"+e.contract.slice(-6));addr.title=e.contract;
    const status=reviews.get(evidenceId(e))?.status??"review_required";const statusCell=cell(row,"");const badge=document.createElement("span");badge.className="review-status "+status;badge.textContent=label(status);statusCell.append(badge);
    const btn=document.createElement("button");btn.textContent="Review";btn.setAttribute("aria-label","Review "+e.kind+" at block "+e.blockNumber+", log "+e.logIndex);
    btn.dataset.evidenceId=evidenceId(e);btn.addEventListener("click",()=>showDetail(e));cell(row,"").append(btn);$("rows").append(row);
  }
  $("pageinfo").textContent=filtered.length?String(page*pageSize+1)+"–"+Math.min((page+1)*pageSize,filtered.length)+" of "+filtered.length:"0 events";
  $("prev").disabled=page===0;$("next").disabled=(page+1)*pageSize>=filtered.length;
  $("export").disabled=!state||sample;$("restore").disabled=!state||sample;$("train").disabled=!state||sample;
  const totals={ownership_changed:0,contract_paused:0,contract_upgraded:0};
  for(const e of events)totals[e.kind]++;
  for(const [key,id] of [["ownership_changed","ownership"],["contract_paused","paused"],["contract_upgraded","upgrade"]]){
    $(id+"-count").textContent=state?String(totals[key]):"—";
    $(id+"-bar").max=Math.max(1,events.length);$(id+"-bar").value=totals[key];
  }
  renderRing("event-ring",[["Ownership",totals.ownership_changed],["Pause",totals.contract_paused],["Upgrade",totals.contract_upgraded]],!!state);
  const statuses=[["Requires review",summary.review_required],["Investigating",summary.investigating],["Resolved",summary.resolved]];
  renderRing("review-ring",statuses,!!state);renderChartLegend("review-legend",statuses,!!state);
  const contracts=new Map(),blocks=new Map();
  for(const e of events){contracts.set(e.contract,(contracts.get(e.contract)??0)+1);blocks.set(e.blockNumber,(blocks.get(e.blockNumber)??0)+1);}
  const ranked=[...contracts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5).map(([k,v])=>[k.slice(0,8)+"…"+k.slice(-5),v]);
  renderChartBars("contract-chart",ranked,!!state);
  const graph=$("block-chart");graph.replaceChildren();
  const ordered=[...blocks].sort((a,b)=>a[0]-b[0]).slice(-12),max=Math.max(1,...ordered.map(x=>x[1]));
  const draw=(tag,attrs,content)=>{const n=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(content!==undefined)n.textContent=content;graph.append(n);};
  const width=ordered.length?336/ordered.length:28;
  if(ordered.length)draw("path",{d:"M12 88H348",class:"chart-axis"});
  ordered.forEach(([block,count],i)=>{const height=count/max*65,x=12+i*width+width*.16;
    draw("rect",{x,y:88-height,width:width*.68,height,rx:2,class:"block-bar"});draw("text",{x:x+width*.34,y:82-height,"text-anchor":"middle",class:"block-label"},count);
    if(i===0||i===ordered.length-1)draw("text",{x:Math.max(38,Math.min(322,x+width*.34)),y:104,"text-anchor":"middle",class:"block-label"},block);
  });
  graph.setAttribute("aria-label",ordered.length?ordered.map(([b,n])=>"Block "+b+": "+n).join(", "):"No observed blocks");
  $("block-chart-caption").textContent=ordered.length?"Latest "+ordered.length+" observed blocks · "+(sample?"synthetic sample":"imported evidence"):"No observed blocks.";
  $("distribution-context").textContent=!state?"Import a checkpoint or explore a clearly labeled sample.":sample?"Synthetic example — not observed blockchain activity.":"Counts from the imported checkpoint only.";
}
function showDetail(e){
  selected=e;setCaseEvidence(e,sample);resetAssistant();const current=reviews.get(evidenceId(e));
  $("detail").hidden=false;$("event-title").textContent=label(e.kind);
  $("event-meta").textContent="Chain "+e.chainId+" · Block "+e.blockNumber+" · Log "+e.logIndex+"\nContract "+e.contract+"\nBlock hash "+e.blockHash+"\nTransaction "+e.txHash+"\nTopics "+e.topics.join(", ")+"\nData "+e.data;
  const explanation=explainEvidence(e,{source:sample?"synthetic_sample":"imported_checkpoint"});
  $("explanation").textContent=explanation.observation+" "+explanation.recommendedReview+" "+explanation.limitations;
  $("note").value=current?.note??"";
  $("history").replaceChildren();
  for(const h of history.filter(x=>x.id===evidenceId(e))){const li=document.createElement("li");li.textContent=h.reviewedAt+" · "+label(h.from)+" → "+label(h.to)+(h.note?" · "+h.note:"");$("history").append(li);}
  if(!$("history").children.length){const li=document.createElement("li");li.textContent="No review decisions yet."; $("history").append(li);}
  $("transition").textContent=current?.status==="investigating"?"Resolve review":current?.status==="resolved"?"Reopen investigation":"Investigate";
  $("note").focus();
}
let assistantGeneration=0;
function resetAssistant(){
  assistantGeneration++;$("assistant-file").value="";$("assistant-file").disabled=sample;
  $("assistant-status").textContent=sample?"Sample workspace — report import disabled.":"No assistant report imported.";
  $("assistant-checks").replaceChildren();
}
$("assistant-file").addEventListener("change",async()=>{
  const file=$("assistant-file").files[0],event=selected,token=++assistantGeneration;
  $("assistant-checks").replaceChildren();
  if(!file||!event||sample)return;
  try{
    if(file.size>65536)throw Error("Assistant report exceeds 64 KiB");
    const result=await inspectAssistantReport(JSON.parse(await file.text()),event);
    if(token!==assistantGeneration||event!==selected||sample)return;
    $("assistant-status").textContent=result.method==="local_llm_ranked_review"?
      "Imported report claims local LLM ranking ("+result.model.name+"). Evidence and content validated; model origin not authenticated.":
      "Deterministic fallback — not AI. Evidence and content validated.";
    for(const check of result.checks){const item=document.createElement("li");item.append(document.createTextNode(check.text+" "));
      const a=document.createElement("a");a.href=check.source;a.textContent="Reference";a.target="_blank";a.rel="noopener noreferrer";item.append(a);$("assistant-checks").append(item);}
  }catch(e){if(token===assistantGeneration)$("assistant-status").textContent="Report rejected: "+(e instanceof SyntaxError?"invalid JSON":e.message);}
});
function resetLearning(){
  $("ml-results").hidden=true;$("ml-features").replaceChildren();
  $("ml-status").textContent=sample?"Sample workspace — learning disabled. Import real monitoring history.":"Ready to learn from imported history. Checkpoint provenance is not independently authenticated here.";
}
$("train").addEventListener("click",()=>{
  if(!state||sample)return;
  $("ml-results").hidden=true;
  try{
    const result=learnAnomaly(state);
    if(result.status==="abstained"){$("ml-status").textContent="Model abstained: "+result.reason;return;}
    $("ml-status").textContent="Locally trained isolation forest. "+result.interpretation;
    $("ml-score").textContent=result.anomalyScore.toFixed(3);
    $("ml-tail").textContent=(result.empiricalTailFraction*100).toFixed(1)+"%";
    $("ml-count").textContent=result.trainingWindows+" / "+result.calibrationWindows;
    $("ml-range").textContent="Train blocks "+result.trainingRange.join("–")+" · Calibration "+result.calibrationRange.join("–")+" · Target "+result.targetRange.join("–");
    $("ml-features").replaceChildren();
    for(const v of result.comparisons){const row=document.createElement("tr");cell(row,v.name);cell(row,v.observed);cell(row,v.trainingMedian);cell(row,v.trainingMin+"–"+v.trainingMax);$("ml-features").append(row);}
    $("ml-results").hidden=false;
  }catch(e){$("ml-status").textContent="Model unavailable: "+e.message;}
});
let generation=0;
$("choose-file").addEventListener("click",()=>$("file").click());
$("demo").addEventListener("click",async()=>{
  if(state&&!sample&&history.length){$("notice").textContent="Export your current review and reload before opening a sample.";return;}
  const token=++generation;
  try{
    const h=n=>"0x"+n.toString(16).padStart(64,"0");
    const events=Array.from({length:9},(_,i)=>({chainId:1,contract:"0x"+String(i%3+1).repeat(40),txHash:h(100+i),logIndex:0,
      kind:["ownership_changed","contract_paused","contract_upgraded","ownership_changed","contract_paused"][i%5],
      blockNumber:1000+i,blockHash:h(1000+i),topics:[h(1+i%3)],data:"0x",finalized:true}));
    const demo={version:1,scope:"d".repeat(64),height:1008,blockHash:h(1008),events};
    const bytes=new TextEncoder().encode(JSON.stringify([demo.scope,demo.height,demo.blockHash,demo.events]));
    demo.integrity=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
    const checked=await inspectCheckpoint(demo);
    if(token!==generation)return;
    state=checked;sample=true;setCaseCheckpoint(state,true);resetLearning();history=[];reviews.clear();revision++;page=0;selected=null;$("detail").hidden=true;
    $("checkpoint").textContent="Sample block 1008";
    $("notice").textContent="SAMPLE WORKSPACE — synthetic records, not real blockchain events. Review export and restore disabled.";
    render();
    $("main").scrollIntoView({behavior:"auto",block:"start"});
  }catch(e){if(token===generation)$("notice").textContent="Sample unavailable: "+e.message;}
});
$("file").addEventListener("change",async()=>{
  const file=$("file").files[0],token=++generation;if(!file)return;
  try{
    if(file.size>32*1024*1024)throw Error("Checkpoint exceeds 32 MiB");
    const imported=await inspectCheckpoint(JSON.parse(await file.text()));
    if(token!==generation)return;
    const carried=state&&!sample&&history.length?carryReview(state,imported,history):null;
    state=imported;sample=false;setCaseCheckpoint(state);resetLearning();reviews.clear();history=carried?.history??[];revision++;page=0;selected=null;$("detail").hidden=true;
    if(carried)for(const [id,review] of carried.reviews)reviews.set(id,review);
    $("checkpoint").textContent="Checkpoint block "+state.height;
    $("notice").textContent=carried?"Review history retained against matching evidence prefix. Export a new archive. Block ancestry and provider provenance are not independently verified here.":"Checkpoint schema and checksum verified locally. Provider provenance is not independently verified by this console.";
    render();
  }catch(e){if(token===generation)$("notice").textContent="Import rejected: "+(e instanceof SyntaxError?"invalid JSON":e.message);}
});
$("transition").addEventListener("click",()=>{
  if(!selected)return;
  const id=evidenceId(selected),current=reviews.get(id)?.status??"review_required";
  try{
    history=appendReview(state,history,id,current==="investigating"?"resolved":"investigating",$("note").value);revision++;
    reviews.clear();for(const [key,value] of replayHistory(state,history))reviews.set(key,value);
    render();showDetail(selected);$("notice").textContent=sample?"SAMPLE WORKSPACE — synthetic review changed. Export disabled.":"Review status changed in this session. Export to retain the decision.";
  }catch(e){$("notice").textContent=e.message;}
});
$("close-detail").addEventListener("click",()=>{
  const id=selected&&evidenceId(selected);selected=null;setCaseEvidence(null);resetAssistant();$("detail").hidden=true;
  const target=[...$("rows").querySelectorAll("button")].find(button=>button.dataset.evidenceId===id);
  (target??$("search")).focus();
});
for(const id of ["search","kind","status","sort"])$(id).addEventListener(id==="search"?"input":"change",()=>{page=0;render();});
$("prev").addEventListener("click",()=>{page--;render();});$("next").addEventListener("click",()=>{page++;render();});
$("export").addEventListener("click",async()=>{
  if(!state||sample)return;
  try{download("securechain-review.json",await exportReview(state,history));}
  catch(e){$("notice").textContent="Export rejected: "+e.message;}
});
$("restore").addEventListener("change",async()=>{
  const file=$("restore").files[0],snapshot=state,at=revision;
  if(!file||!snapshot||sample)return;
  try{
    if(file.size>16*1024*1024)throw Error("Review archive exceeds 16 MiB");
    if(history.length)throw Error("Export current review and reimport its checkpoint before restoring another archive");
    const result=await restoreReview(snapshot,JSON.parse(await file.text()));
    if(snapshot!==state||at!==revision)throw Error("Review changed while importing");
    history=result.history;revision++;reviews.clear();
    for(const [key,value] of result.reviews)reviews.set(key,value);
    selected=null;setCaseEvidence(null);$("detail").hidden=true;render();
    $("notice").textContent="Review archive restored; local checksum and evidence binding verified. Operator identity is not authenticated.";
  }catch(e){$("notice").textContent="Restore rejected: "+(e instanceof SyntaxError?"invalid JSON":e.message);}
  finally{$("restore").value="";}
});
$("policy-form").addEventListener("submit",e=>{
  e.preventDefault();
  try{const entries=[{topic:$("topic").value,kind:$("policy-kind").value}];for(const suffix of ["-2","-3"]){const topic=$("topic"+suffix)?.value.trim();if(topic)entries.push({topic,kind:$("policy-kind"+suffix).value});}const policy=makePolicy($("chain").value,$("contracts").value,entries);download("securechain-policy.json",policy);$("policy-result").textContent="Policy exported. Operator authorization and ABI verification still required.";}
  catch(err){$("policy-result").textContent=err.message;}
});
render();

const preference=matchMedia("(prefers-reduced-motion: reduce)"),motionButton=$("motion-toggle");let manuallyOff=false;
function updateMotion(){const off=manuallyOff||preference.matches;document.body.classList.toggle("motion-off",off);motionButton.setAttribute("aria-pressed",String(off));motionButton.textContent=off?"Motion off":"Motion on";motionButton.disabled=preference.matches;}
motionButton.addEventListener("click",()=>{manuallyOff=!manuallyOff;updateMotion();});
preference.addEventListener("change",updateMotion);updateMotion();
