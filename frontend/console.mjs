import {inspectCheckpoint,evidenceId,evidenceSummary,filterEvidence,makePolicy,appendReview,replayHistory,exportReview,restoreReview} from "./evidence.mjs";
const $=id=>document.getElementById(id),reviews=new Map(),pageSize=25;
let state=null,page=0,selected=null,history=[],revision=0;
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
  page=Math.min(page,Math.max(0,Math.ceil(filtered.length/pageSize)-1));
  $("rows").replaceChildren();
  if(!filtered.length){const row=document.createElement("tr");const td=cell(row,state?"No matching events":"Import a checkpoint to begin");td.colSpan=5;$("rows").append(row);}
  for(const e of filtered.slice(page*pageSize,(page+1)*pageSize)){
    const row=document.createElement("tr");
    cell(row,label(e.kind));cell(row,e.chainId+" / "+e.blockNumber);const addr=cell(row,e.contract.slice(0,10)+"…"+e.contract.slice(-6));addr.title=e.contract;
    cell(row,label(reviews.get(evidenceId(e))?.status??"review_required"));
    const btn=document.createElement("button");btn.textContent="Review";btn.setAttribute("aria-label","Review "+e.kind+" at block "+e.blockNumber+", log "+e.logIndex);
    btn.addEventListener("click",()=>showDetail(e));cell(row,"").append(btn);$("rows").append(row);
  }
  $("pageinfo").textContent=filtered.length?String(page*pageSize+1)+"–"+Math.min((page+1)*pageSize,filtered.length)+" of "+filtered.length:"0 events";
  $("prev").disabled=page===0;$("next").disabled=(page+1)*pageSize>=filtered.length;
  $("export").disabled=!state;$("restore").disabled=!state;
}
function showDetail(e){
  selected=e;const current=reviews.get(evidenceId(e));
  $("detail").hidden=false;$("event-title").textContent=label(e.kind);
  $("event-meta").textContent="Chain "+e.chainId+" · Block "+e.blockNumber+" · Log "+e.logIndex+"\nContract "+e.contract+"\nBlock hash "+e.blockHash+"\nTransaction "+e.txHash+"\nTopics "+e.topics.join(", ")+"\nData "+e.data;
  $("note").value=current?.note??"";
  $("history").replaceChildren();
  for(const h of history.filter(x=>x.id===evidenceId(e))){const li=document.createElement("li");li.textContent=h.reviewedAt+" · "+label(h.from)+" → "+label(h.to)+(h.note?" · "+h.note:"");$("history").append(li);}
  if(!$("history").children.length){const li=document.createElement("li");li.textContent="No review decisions yet."; $("history").append(li);}
  $("transition").textContent=current?.status==="investigating"?"Resolve review":current?.status==="resolved"?"Reopen investigation":"Investigate";
  $("note").focus();
}
let generation=0;
$("file").addEventListener("change",async()=>{
  const file=$("file").files[0],token=++generation;if(!file)return;
  try{
    if(file.size>32*1024*1024)throw Error("Checkpoint exceeds 32 MiB");
    const imported=await inspectCheckpoint(JSON.parse(await file.text()));
    if(token!==generation)return;
    state=imported;reviews.clear();history=[];revision++;page=0;selected=null;$("detail").hidden=true;
    $("checkpoint").textContent="Checkpoint block "+state.height;
    $("notice").textContent="Checkpoint schema and checksum verified locally. Provider provenance is not independently verified by this console.";
    render();
  }catch(e){if(token===generation)$("notice").textContent="Import rejected: "+(e instanceof SyntaxError?"invalid JSON":e.message);}
});
$("transition").addEventListener("click",()=>{
  if(!selected)return;
  const id=evidenceId(selected),current=reviews.get(id)?.status??"review_required";
  try{
    history=appendReview(state,history,id,current==="investigating"?"resolved":"investigating",$("note").value);revision++;
    reviews.clear();for(const [key,value] of replayHistory(state,history))reviews.set(key,value);
    render();showDetail(selected);$("notice").textContent="Review status changed in this session. Export to retain the decision.";
  }catch(e){$("notice").textContent=e.message;}
});
for(const id of ["search","kind","status"])$(id).addEventListener(id==="search"?"input":"change",()=>{page=0;render();});
$("prev").addEventListener("click",()=>{page--;render();});$("next").addEventListener("click",()=>{page++;render();});
$("export").addEventListener("click",async()=>{
  if(!state)return;
  try{download("securechain-review.json",await exportReview(state,history));}
  catch(e){$("notice").textContent="Export rejected: "+e.message;}
});
$("restore").addEventListener("change",async()=>{
  const file=$("restore").files[0],snapshot=state,at=revision;
  if(!file||!snapshot)return;
  try{
    if(file.size>16*1024*1024)throw Error("Review archive exceeds 16 MiB");
    if(history.length)throw Error("Export current review and reimport its checkpoint before restoring another archive");
    const result=await restoreReview(snapshot,JSON.parse(await file.text()));
    if(snapshot!==state||at!==revision)throw Error("Review changed while importing");
    history=result.history;revision++;reviews.clear();
    for(const [key,value] of result.reviews)reviews.set(key,value);
    selected=null;$("detail").hidden=true;render();
    $("notice").textContent="Review archive restored; local checksum and evidence binding verified. Operator identity is not authenticated.";
  }catch(e){$("notice").textContent="Restore rejected: "+(e instanceof SyntaxError?"invalid JSON":e.message);}
  finally{$("restore").value="";}
});
$("policy-form").addEventListener("submit",e=>{
  e.preventDefault();
  try{const policy=makePolicy($("chain").value,$("contracts").value,$("topic").value,$("policy-kind").value);download("securechain-policy.json",policy);$("policy-result").textContent="Policy exported. Operator authorization and ABI verification still required.";}
  catch(err){$("policy-result").textContent=err.message;}
});
render();
