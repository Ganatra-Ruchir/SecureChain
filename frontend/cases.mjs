import {emptyWorkspace,appendOperation,workspaceSummary} from "./workspace.mjs";
import {evidenceId} from "./evidence.mjs";
const $=id=>document.getElementById(id),LIMIT=32*1024*1024;
let ledger=emptyWorkspace(),summary=null,checkpoint=null,selectedEvidence=null,busy=false;
const status=message=>{$("case-status").textContent=message;};
const titleCase=s=>s.replaceAll("_"," ");
const selectedGroup=()=>summary?.correlation.groups.find(g=>g.key===$("correlation-select").value);
function missingGroupEvidence(c,g){return g?.complete&&c?g.evidence.map(e=>e.id).filter(id=>!c.evidence.includes(id)):[];}
function controls(){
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
  $("case-revision").textContent=summary?"Revision "+summary.revision+" · checkpoint "+(summary.checkpoint?.height??"none"):"No ledger imported";
  const prior=$("correlation-select").value;
  $("correlation-select").replaceChildren(new Option("Select a transaction group",""));
  const correlation=summary?.correlation,health=summary?.health;
  for(const g of correlation?.groups??[])$("correlation-select").append(new Option("Block "+g.blockNumber+" · "+g.contractCount+" contracts · "+g.txHash.slice(0,14)+"…",g.key));
  if(correlation?.groups.some(g=>g.key===prior))$("correlation-select").value=prior;
  $("correlation-count").textContent=correlation?"Showing "+correlation.shownGroups+" of "+correlation.totalGroups+" cross-contract groups":"No ledger imported.";
  $("case-health").textContent=health?.lastLocalIngestAt?"Local ingest: "+health.lastLocalIngestAt+" · block "+health.checkpointHeight+" · live provider status unknown":"No checkpoint ingested; live provider status unknown.";
  renderGroup();showSelected();
}
function renderGroup(){
  const g=selectedGroup();$("correlation-evidence").replaceChildren();
  $("correlation-meta").textContent=g?g.eventCount+" observed logs · "+g.unlinkedEvidence+" without a case · "+g.caseCount+" linked cases"+(g.complete?"":" · display truncated; group actions disabled"):"";
  for(const e of g?.evidence??[]){const li=document.createElement("li");li.textContent=e.kind+" · "+e.contract+" · "+e.id;$("correlation-evidence").append(li);}
  controls();
}
function showSelected(){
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
  const group=selectedGroup(),fromGroup=e.submitter?.id==="correlation-create";
  if(fromGroup?!group?.complete:(!selectedEvidence||!checkpoint||summary?.checkpoint?.integrity!==checkpoint.integrity))return;
  operate("create",{id:$("case-id").value.trim(),title:$("case-name").value.trim(),severity:$("case-severity").value,evidence:fromGroup?group.evidence.map(e=>e.id):[selectedEvidence]});
});
$("case-select").addEventListener("change",showSelected);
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
