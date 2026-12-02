import {emptyWorkspace,appendOperation,workspaceSummary,caseInvestigation} from "./workspace.mjs";
import {evidenceId} from "./evidence.mjs";
import {HEALTH_LIMIT,inspectHealthHistory,compareHealthCheckpoint} from "./health.mjs";
const $=id=>document.getElementById(id),LIMIT=32*1024*1024;
let ledger=emptyWorkspace(),summary=null,checkpoint=null,selectedEvidence=null,busy=false;
let lens=null,lensGeneration=0,lensRunning=false;
let healthReport=null,healthGeneration=0;

const chartTones=["tone-amber","tone-steel","tone-silver","tone-rust"];
const svgEl=(tag,attrs)=>{const node=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));return node;};
export function renderRing(id,items,known){
  const root=$(id),total=items.reduce((sum,x)=>sum+x[1],0),signature=JSON.stringify([known,items]);
  if(root.dataset.signature===signature)return;
  root.dataset.signature=signature;
  const rotor=svgEl("g",{class:"ring-rotor"});root.querySelector(".ring-rotor").replaceWith(rotor);
  let offset=0;
  if(known&&total)items.forEach(([name,count],i)=>{
    if(!count)return;
    const portion=count/total*100;
    rotor.append(svgEl("circle",{cx:68,cy:68,r:48,pathLength:100,"stroke-dasharray":portion+" "+(100-portion),"stroke-dashoffset":-offset,class:"ring-segment "+chartTones[i%4]}));offset+=portion;
  });
  $(id+"-value").textContent=known?String(total):"—";
  root.setAttribute("aria-label",known?items.map(([name,count])=>name+": "+count).join(", "):"No data imported");
}
export function renderChartLegend(id,items,known){
  const box=$(id);box.replaceChildren();
  items.forEach(([name,count],i)=>{const row=document.createElement("div"),dot=document.createElement("span"),label=document.createElement("span"),value=document.createElement("strong");
    dot.className="chart-dot "+chartTones[i%4];label.textContent=name;value.textContent=known?String(count):"—";row.append(dot,label,value);box.append(row);
  });
}
export function renderChartBars(id,items,known){
  const box=$(id);box.replaceChildren();
  if(!known||!items.length){const empty=document.createElement("p");empty.className="caption";empty.textContent=known?"No records":"Import data to view distribution";box.append(empty);return;}
  const max=Math.max(1,...items.map(x=>x[1]));
  items.forEach(([name,count],i)=>{const row=document.createElement("div"),label=document.createElement("div"),n=document.createElement("span"),value=document.createElement("strong"),bar=document.createElement("progress");n.textContent=name;value.textContent=String(count);label.append(n,value);bar.max=max;bar.value=count;bar.setAttribute("aria-label",name);bar.className=chartTones[i%4];row.append(label,bar);box.append(row);});
}

const selectedCase=()=>summary?.cases.find(c=>c.id===$("case-select").value);
const activeLead=()=>lens?.candidates.find(e=>e.id===$("lens-lead").value);
function lensControls(){
  const c=selectedCase(),valid=lens&&lens.head===ledger.head&&lens.caseId===c?.id&&lens.windowBlocks===Number($("lens-window").value);
  $("lens-run").disabled=busy||lensRunning||!c;
  $("lens-window").disabled=busy||lensRunning;
  $("lens-lead").disabled=busy||lensRunning||!valid||!lens.candidates.length;
  $("lens-attach").disabled=busy||lensRunning||!valid||c?.status==="resolved"||!lens?.remainingCapacity||!activeLead();
}
function clearLens(){
  lensGeneration++;lensRunning=false;lens=null;
  $("lens-status").textContent="Find related evidence for the selected case.";
  $("lens-timeline").replaceChildren();
  $("lens-lead").replaceChildren(new Option("Select a lead",""));
  $("lens-detail").textContent="";
  lensControls();
}
function leadDetail(){
  const e=activeLead();
  $("lens-detail").textContent=e?(e.relation==="same_transaction"?"Same transaction":"Same contract within "+e.distanceBlocks+" blocks")+" · "+e.kind+" · "+e.contract+" · "+e.id+" · "+e.otherCaseCount+" other linked cases":"";
  lensControls();
}
const status=message=>{$("case-status").textContent=message;};
const titleCase=s=>s.replaceAll("_"," ");
const selectedGroup=()=>summary?.correlation.groups.find(g=>g.key===$("correlation-select").value);
function missingGroupEvidence(c,g){return g?.complete&&c?g.evidence.map(e=>e.id).filter(id=>!c.evidence.includes(id)):[];}
function controls(){
  lensControls();changeControls();renderHealthComparison();
  const provenance=summary?.checkpoint;
  $("command-provenance").textContent=provenance?"Ledger checkpoint block "+provenance.height+" · scope prefix "+provenance.scope.slice(0,12)+" · checksum prefix "+provenance.integrity.slice(0,12)+(checkpoint?(checkpoint.integrity===provenance.integrity?" · selected import matches ledger":" · selected import differs; not yet ingested"):" · no checkpoint selected"):"No checkpoint ingested.";
  $("command-provenance").title=provenance?"Scope "+provenance.scope+"; checksum "+provenance.integrity:"";
  const selected=summary?.cases.find(c=>c.id===$("case-select").value);
  const matchingCheckpoint=!!checkpoint&&summary?.checkpoint?.integrity===checkpoint.integrity;
  $("case-ingest").disabled=busy||!checkpoint||matchingCheckpoint;
  $("case-create").disabled=busy||!selectedEvidence||!matchingCheckpoint;
  $("case-export").disabled=busy||!ledger.records.length;
  $("case-file").disabled=busy||ledger.records.length>0;
  const group=selectedGroup(),missing=missingGroupEvidence(selected,group);
  $("correlation-create").disabled=busy||!group?.complete;
  $("correlation-link").disabled=busy||!selected||selected.status==="resolved"||!missing.length||selected.evidence.length+missing.length>100;
  $("case-assign").disabled=busy||!selected||selected.status==="resolved";
  $("case-link").disabled=busy||!selected||!selectedEvidence||!matchingCheckpoint||selected.status==="resolved";
  $("case-note-add").disabled=busy||!selected;
  $("case-transition").disabled=busy||!selected||!selected.owner;
  $("case-transition").textContent=selected?({open:"Start investigation",investigating:"Resolve case",resolved:"Reopen case"})[selected.status]:"Change status";
  $("case-evidence-id").textContent=selectedEvidence?(matchingCheckpoint?selectedEvidence:"Ingest the matching checkpoint before linking evidence."):"Choose an event using Review in the evidence table.";
}
function render(){
  const previous=$("case-select").value;
  $("case-select").replaceChildren(new Option("Select a case",""));
  for(const c of summary?.cases??[])$("case-select").append(new Option(c.id+" — "+c.title,c.id));
  if(summary?.cases.some(c=>c.id===previous))$("case-select").value=previous;
  for(const k of ["open","investigating","resolved"])$("case-"+k).textContent=summary?String(summary.counts[k]):"—";
  $("case-unlinked").textContent=summary?String(summary.unlinkedEvidence):"—";
  const triage=summary?.triage;
  for(const [id,key] of [["command-unlinked","unlinkedReviewCount"],["command-ambiguous","unlinkedAmbiguousCount"],["command-unassigned","activeUnassigned"],["command-high","activeHighPriority"]])
    $(id).textContent=triage?String(triage[key]):"—";
  $("case-revision").textContent=summary?"Revision "+summary.revision+" · checkpoint "+(summary.checkpoint?.height??"none"):"No ledger imported";
  const prior=$("correlation-select").value;
  $("correlation-select").replaceChildren(new Option("Select a transaction group",""));
  const correlation=summary?.correlation,health=summary?.health;
  for(const g of correlation?.groups??[])$("correlation-select").append(new Option("Block "+g.blockNumber+" · "+g.contractCount+" contracts · "+g.txHash.slice(0,14)+"…",g.key));
  if(correlation?.groups.some(g=>g.key===prior))$("correlation-select").value=prior;
  $("correlation-count").textContent=correlation?"Showing "+correlation.shownGroups+" of "+correlation.totalGroups+" cross-contract groups":"No ledger imported.";
  $("case-health").textContent=health?.lastLocalIngestAt?"Local ingest: "+health.lastLocalIngestAt+" · block "+health.checkpointHeight+" · live provider status unknown":"No checkpoint ingested; live provider status unknown.";
  const states=[["Open",summary?.counts.open??0],["Investigating",summary?.counts.investigating??0],["Resolved",summary?.counts.resolved??0]];
  renderRing("case-ring",states,!!summary);renderChartLegend("case-legend",states,!!summary);
  const priorities=["low","medium","high","critical"].map(k=>[k[0].toUpperCase()+k.slice(1),summary?.cases.filter(c=>c.severity===k).length??0]);
  renderChartBars("priority-chart",priorities,!!summary);
  renderChanges();renderGroup();showSelected();
}
const currentPlan=()=>summary?.changes.plans.find(p=>p.id===$("change-plan").value);
const currentReview=()=>summary?.changes.reviewQueue.find(e=>e.id===$("change-review").value);
function changeControls(){
  $("change-register").disabled=busy||!summary?.checkpoint;
  $("change-cancel").disabled=busy||currentPlan()?.status!=="pending";
  $("change-review-case").disabled=busy||!currentReview()||currentReview().linkedToCase;
  $("change-create").disabled=$("change-review-case").disabled;
  const c=selectedCase(),e=currentReview();
  $("change-link").disabled=busy||!e||e.linkedToCase||!c||c.status==="resolved"||c.evidence.length>=100;
  $("change-link").textContent=c?"Attach observation to "+c.id:"Attach observation to selected case";
}
function changeDetails(){
  const p=currentPlan(),e=currentReview();
  $("change-plan-detail").textContent=p?titleCase(p.status)+" · "+p.kind+" · blocks "+p.fromHeight+"–"+p.toHeight+" · "+p.contract+" · "+p.txHash:"";
  $("change-review-detail").textContent=e?titleCase(e.reason)+" · block "+e.blockNumber+" · "+e.contract+" · "+e.id+(e.linkedToCase?" · already linked to a case":""):"";
  changeControls();
}
function renderChanges(){
  const report=summary?.changes,priorPlan=$("change-plan").value,priorReview=$("change-review").value;
  $("change-plan").replaceChildren(new Option("Select an expectation",""));
  $("change-review").replaceChildren(new Option("Select an observation",""));
  for(const p of report?.plans??[])$("change-plan").append(new Option(p.id+" · "+titleCase(p.status),p.id));
  for(const e of report?.reviewQueue??[])$("change-review").append(new Option("Block "+e.blockNumber+" · "+titleCase(e.kind)+" · log "+e.logIndex,e.id));
  if(report?.plans.some(p=>p.id===priorPlan))$("change-plan").value=priorPlan;
  if(report?.reviewQueue.some(e=>e.id===priorReview))$("change-review").value=priorReview;
  $("change-summary").textContent=report?report.counts.declared_match+" exact expectation matches · "+report.reviewCount+" requiring review · "+report.planCounts.pending+" pending expectations · showing "+report.shownReviewCount+" review observations":"No ledger imported.";
  changeDetails();
}
function renderGroup(){
  const g=selectedGroup();$("correlation-evidence").replaceChildren();
  $("correlation-meta").textContent=g?g.eventCount+" observed logs · "+g.unlinkedEvidence+" without a case · "+g.caseCount+" linked cases"+(g.complete?"":" · display truncated; group actions disabled"):"";
  for(const e of g?.evidence??[]){const li=document.createElement("li");li.textContent=e.kind+" · "+e.contract+" · "+e.id;$("correlation-evidence").append(li);}
  controls();
}
function showSelected(){
  clearLens();
  const c=summary?.cases.find(c=>c.id===$("case-select").value);
  $("case-details").hidden=!c;
  $("case-history").replaceChildren();
  $("case-linked").replaceChildren();
  if(c){
    $("case-title").textContent=c.title;
    $("case-meta").textContent=titleCase(c.status)+" · "+c.severity+" priority (operator assigned) · "+(c.owner??"Unassigned");
    for(const e of c.evidence){const li=document.createElement("li");li.textContent=e;$("case-linked").append(li);}
    for(const r of c.history){
      const li=document.createElement("li");
      const d=r.detail??{};
      li.textContent=r.at+" · "+r.actor+" · "+r.type+(d.to?" → "+d.to:"")+(d.owner?" · "+d.owner:"")+(d.reason?" · "+d.reason:"")+(d.note?" · "+d.note:"");
      $("case-history").append(li);
    }
  }
  controls();
}
async function operate(type,payload){
  if(busy)return;
  busy=true;controls();
  try{
    const candidate=await appendOperation(ledger,{expectedHead:ledger.head,type,actor:$("case-actor").value.trim(),payload});
    if(new TextEncoder().encode(JSON.stringify(candidate)).length>LIMIT)throw Error("Workspace capacity reached");
    const result=await workspaceSummary(candidate);
    ledger=candidate;summary=result;render();
    if(type==="create"){$("case-select").value=payload.id;showSelected();}
    status("Operation recorded in this session. Export the ledger to retain changes.");
  }catch(e){status("Operation rejected: "+e.message);}
  finally{busy=false;controls();}
}
export function setCaseCheckpoint(value,isSample=false){
  checkpoint=isSample?null:value;
  selectedEvidence=null;controls();
}
export function setCaseEvidence(value,isSample=false){
  selectedEvidence=value&&!isSample?evidenceId(value):null;controls();
}
function renderHealthComparison(){
  const labels={no_checkpoint:"No checkpoint selected",no_recorded_advance:"No recorded advance",matches_recorded_advance:"Matches recorded advance",differs_from_recorded_advance:"Differs from recorded advance"};
  $("health-checkpoint-match").textContent=healthReport?labels[compareHealthCheckpoint(healthReport,checkpoint)]:"—";
  $("health-ledger-match").textContent=healthReport?labels[compareHealthCheckpoint(healthReport,summary?.checkpoint)]:"—";
}
function renderHealth(){
  const r=healthReport;
  for(const [id,key] of [["health-started","started"],["health-advanced","advanced"],["health-waiting","waiting"],["health-planned","plannedCycles"]])
    $(id).textContent=r?String(r[key]):"—";
  const states={scan_stopped:"Scan stopped; review local monitor output.",scan_result_missing:"Scan result missing; checkpoint may already have advanced.",cycles_recorded:"All planned cycles recorded; live status unknown.",run_ended_or_not_finished:"Run ended or not finished; live status unknown."};
  $("health-history-status").textContent=r?states[r.state]:"No monitoring history imported.";
  const a=r?.latestAdvance;
  $("health-coverage").textContent=a?"Recorded block "+a.height+" · minimum reported finalized height "+a.finalizedThrough+" · remaining reported finalized blocks "+a.remainingReportedFinalizedBlocks+" · local timestamp "+a.at:"No recorded checkpoint advance.";
  const outcomes=[["Advanced",r?.advanced??0],["Waiting",r?.waiting??0],["Other started",r?Math.max(0,r.started-r.advanced-r.waiting):0],["Not started",r?Math.max(0,r.plannedCycles-r.started):0]];
  renderRing("monitor-ring",outcomes,!!r);renderChartLegend("monitor-legend",outcomes,!!r);
  $("monitor-chart-note").textContent=r?(a?"Recorded block "+a.height+" · finalized gap "+a.remainingReportedFinalizedBlocks+" · live status unknown.":"No recorded advance · live status unknown."):"No history imported. Live status unknown.";
  renderHealthComparison();
}
$("health-file").addEventListener("change",async()=>{
  const token=++healthGeneration,f=$("health-file").files[0];
  healthReport=null;renderHealth();
  if(!f)return;
  $("health-history-status").textContent="Checking local history…";
  try{
    if(f.size>HEALTH_LIMIT)throw Error("History exceeds limit");
    const result=await inspectHealthHistory(JSON.parse(await f.text()));
    if(token!==healthGeneration)return;
    healthReport=result;renderHealth();
  }catch{
    if(token!==healthGeneration)return;
    healthReport=null;renderHealth();$("health-history-status").textContent="Monitoring history rejected; inspect local file.";
  }finally{if(token===healthGeneration)$("health-file").value="";}
});
$("health-clear").addEventListener("click",()=>{healthGeneration++;healthReport=null;$("health-file").value="";renderHealth();});
$("case-file").addEventListener("change",async()=>{
  const f=$("case-file").files[0];
  if(!f||busy||ledger.records.length)return;
  busy=true;controls();
  try{
    if(f.size>LIMIT)throw Error("Workspace exceeds 32 MiB");
    const candidate=JSON.parse(await f.text()),result=await workspaceSummary(candidate);
    ledger=candidate;summary=result;render();
    status("Ledger checksums and case history verified locally. Operator identities are not authenticated.");
  }catch(e){status("Ledger rejected: "+e.message);}
  finally{$("case-file").value="";busy=false;controls();}
});
$("case-ingest").addEventListener("click",()=>{if(checkpoint)operate("ingest",checkpoint);});
$("case-create-form").addEventListener("submit",e=>{
  e.preventDefault();
  const group=selectedGroup(),fromGroup=e.submitter?.id==="correlation-create",fromChange=e.submitter?.id==="change-create",observation=currentReview();
  if(fromChange?(!observation||observation.linkedToCase):fromGroup?!group?.complete:(!selectedEvidence||!checkpoint||summary?.checkpoint?.integrity!==checkpoint.integrity))return;
  operate("create",{id:$("case-id").value.trim(),title:$("case-name").value.trim(),severity:$("case-severity").value,evidence:fromChange?[observation.id]:fromGroup?group.evidence.map(e=>e.id):[selectedEvidence]});
});
$("case-select").addEventListener("change",showSelected);
$("change-plan").addEventListener("change",changeDetails);
$("change-review").addEventListener("change",changeDetails);
$("change-form").addEventListener("submit",e=>{
  e.preventDefault();
  if(busy||!summary?.checkpoint)return;
  operate("register_change",{id:$("change-id").value.trim(),chainId:Number($("change-chain").value),contract:$("change-contract").value.trim().toLowerCase(),kind:$("change-kind").value,txHash:$("change-tx").value.trim().toLowerCase(),fromHeight:Number($("change-from").value),toHeight:Number($("change-to").value)});
});
$("change-cancel").addEventListener("click",()=>{const p=currentPlan();if(!busy&&p?.status==="pending")operate("cancel_change",{id:p.id});});
$("change-link").addEventListener("click",()=>{
  const e=currentReview(),c=selectedCase();
  if(!busy&&e&&!e.linkedToCase&&c&&c.status!=="resolved"&&c.evidence.length<100)
    operate("link",{id:c.id,evidence:[e.id]});
});
$("change-review-case").addEventListener("click",()=>{
  const e=currentReview();
  if(busy||!e||e.linkedToCase)return;
  // Preserve the user's control over title, priority and case ID.
  $("case-name").value="Review "+titleCase(e.kind)+" at block "+e.blockNumber;
  $("case-id").value="review-"+(summary.revision+1);
  $("case-id").focus();
});

$("lens-window").addEventListener("change",clearLens);
$("lens-lead").addEventListener("change",leadDetail);
$("lens-run").addEventListener("click",async()=>{
  if(busy||lensRunning||!selectedCase())return;
  clearLens();
  const snapshot=ledger,id=selectedCase().id,window=Number($("lens-window").value),token=++lensGeneration;
  lensRunning=true;$("lens-status").textContent="Checking imported evidence…";lensControls();
  try{
    const result=await caseInvestigation(snapshot,id,window);
    if(token!==lensGeneration||snapshot!==ledger||selectedCase()?.id!==id)return;
    lens=result;
    $("lens-status").textContent="Showing "+result.candidates.length+" of "+result.candidateCount+" leads · "+result.relatedCaseCount+" related cases. Observations only, not confirmed threats.";
    for(const e of result.timeline){const li=document.createElement("li");li.textContent="Block "+e.blockNumber+" · "+e.kind+" · "+e.contract+" · "+e.id;$("lens-timeline").append(li);}
    for(const e of result.candidates)$("lens-lead").append(new Option("Block "+e.blockNumber+" · "+e.kind+" · "+(e.relation==="same_transaction"?"same transaction":"nearby contract event")+" · log "+e.logIndex,e.id));
  }catch(e){if(token===lensGeneration)$("lens-status").textContent="Investigation rejected: "+e.message;}
  finally{if(token===lensGeneration){lensRunning=false;lensControls();}}
});
$("lens-attach").addEventListener("click",()=>{
  const c=selectedCase(),e=activeLead();
  if(!busy&&!lensRunning&&c&&e&&lens?.head===ledger.head&&lens.caseId===c.id&&lens.windowBlocks===Number($("lens-window").value)&&c.status!=="resolved"&&lens.remainingCapacity>0)
    operate("link",{id:c.id,evidence:[e.id]});
});
$("correlation-select").addEventListener("change",renderGroup);
$("correlation-link").addEventListener("click",()=>{
  const c=summary?.cases.find(x=>x.id===$("case-select").value),missing=missingGroupEvidence(c,selectedGroup());
  if(c&&c.status!=="resolved"&&missing.length&&c.evidence.length+missing.length<=100)operate("link",{id:c.id,evidence:missing});
});
$("case-assign").addEventListener("click",()=>operate("assign",{id:$("case-select").value,owner:$("case-owner").value.trim()}));
$("case-link").addEventListener("click",()=>{if(selectedEvidence&&checkpoint&&summary?.checkpoint?.integrity===checkpoint.integrity)operate("link",{id:$("case-select").value,evidence:[selectedEvidence]});});
$("case-note-add").addEventListener("click",()=>operate("note",{id:$("case-select").value,note:$("case-note").value.trim()}));
$("case-transition").addEventListener("click",()=>{
  const c=summary?.cases.find(c=>c.id===$("case-select").value);
  if(c)operate("transition",{id:c.id,to:({open:"investigating",investigating:"resolved",resolved:"investigating"})[c.status],reason:$("case-note").value.trim()});
});
$("case-export").addEventListener("click",()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(ledger)],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="securechain-workspace.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
render();
renderHealth();
