import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {emptyWorkspace,appendOperation,replayWorkspace,workspaceSummary} from "../operations/workspace.mjs";
import {inspectWorkspaceFile,initializeWorkspaceFile,executeWorkspaceFile,workspaceAnchor,verifyWorkspaceAnchor,anchorWorkspaceFile,verifyWorkspaceFile,recoverWorkspaceFile,buildCaseReport,verifyCaseReport,reportWorkspaceFile} from "../operations/local.mjs";
import {evidenceId} from "../frontend/evidence.mjs";
const h=n=>"0x"+n.toString(16).padStart(64,"0"),time="2026-12-02T00:00:00.000Z";
const event=n=>({chainId:1,contract:"0x"+"a".repeat(40),txHash:h(100+n),logIndex:0,kind:"contract_paused",blockNumber:n,blockHash:h(n),topics:[h(42)],data:"0x",finalized:true});
const checkpoint=(events,height)=>{const p={version:1,scope:"a".repeat(64),height,blockHash:h(height),events};return {...p,integrity:createHash("sha256").update(JSON.stringify([p.scope,p.height,p.blockHash,p.events])).digest("hex")};};
const cmd=(l,type,payload)=>({expectedHead:l.head,type,actor:"local operator",payload});
const append=(l,type,payload)=>appendOperation(l,cmd(l,type,payload),time);
async function seeded(){return append(emptyWorkspace(),"ingest",checkpoint([event(1)],1));}
const create={id:"case-1",title:"Review administrative pause",severity:"high",evidence:[evidenceId(event(1))]};
test("persistent domain supports evidence-backed case lifecycle and immutable history",async()=>{
  let l=await seeded();
  l=await append(l,"create",create);
  await assert.rejects(append(l,"transition",{id:"case-1",to:"investigating",reason:"Start review"}),/missing owner/);
  l=await append(l,"assign",{id:"case-1",owner:"reviewer"});
  l=await append(l,"transition",{id:"case-1",to:"investigating",reason:"Verify approved change"});
  l=await append(l,"note",{id:"case-1",note:"Authorization checked locally"});
  l=await append(l,"ingest",checkpoint([event(1),event(2)],2));
  l=await append(l,"link",{id:"case-1",evidence:[evidenceId(event(2))]});
  l=await append(l,"transition",{id:"case-1",to:"resolved",reason:"Operator reviewed approved action"});
  const summary=await workspaceSummary(l);
  assert.equal(summary.counts.resolved,1);assert.equal(summary.totalEvidence,2);assert.equal(summary.unlinkedEvidence,0);
  assert.equal(summary.cases[0].history.length,6);assert.equal(summary.revision,8);
  assert.equal(l.records[5].payload.events.length,1);
  await assert.rejects(append(l,"assign",{id:"case-1",owner:"other"}),/assignment/);
  l=await append(l,"transition",{id:"case-1",to:"investigating",reason:"New evidence needs review"});
  assert.equal((await workspaceSummary(l)).counts.investigating,1);
});
test("reject stale writers, unauthorized references, divergent checkpoint and tampering",async()=>{
  const l=await seeded();
  await assert.rejects(appendOperation(l,cmd(emptyWorkspace(),"create",create),time),/revision conflict/);
  await assert.rejects(append(l,"create",{...create,evidence:["unknown"]}),/imported evidence/);
  await assert.rejects(append(l,"ingest",checkpoint([event(2)],2)),/prefix/);
  await assert.rejects(append(l,"ingest",checkpoint([event(1)],1)),/strictly extend/);
  await assert.rejects(append(l,"ingest",{...checkpoint([event(1),event(2)],2),integrity:"0".repeat(64)}),/checksum mismatch/);
  const bad=structuredClone(l);bad.records[0].actor="different";
  await assert.rejects(replayWorkspace(bad),/checksum mismatch/);
  await assert.rejects(replayWorkspace({...l,head:null}),/head mismatch/);
  await assert.rejects(appendOperation(l,cmd(l,"create",create),"2026-12-01T00:00:00.000Z"),/time/);
});
test("filesystem persistence is atomic, exclusive and fails closed on invalid state",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"securechain-operations-")),path=join(dir,"workspace.json"),anchorPath=join(dir,"anchor.json");
  try{
    const genesis=cmd(emptyWorkspace(),"ingest",checkpoint([event(1)],1));
    await assert.rejects(inspectWorkspaceFile(path),{code:"ENOENT"});
    await assert.rejects(executeWorkspaceFile(path,genesis,time,anchorPath),{code:"ENOENT"});
    const first=await initializeWorkspaceFile(path,genesis,time);
    await writeFile(anchorPath,JSON.stringify(await anchorWorkspaceFile(path)));
    const initial=await readFile(path,"utf8");
    await assert.rejects(initializeWorkspaceFile(path,genesis,time),{code:"EEXIST"});
    assert.equal(await readFile(path,"utf8"),initial);
    const change={expectedHead:first.head,type:"create",actor:"local operator",payload:create};
    await assert.rejects(executeWorkspaceFile(path,change,time),/anchor is required/);
    await assert.rejects(executeWorkspaceFile(path,change,time,join(dir,"missing.json")),{code:"ENOENT"});
    assert.equal(await readFile(path,"utf8"),initial);
    const next=await executeWorkspaceFile(path,change,time,anchorPath);
    assert.equal(next.counts.open,1);
    assert.deepEqual(await inspectWorkspaceFile(path),next);
    const before=await readFile(path,"utf8");
    const assign={expectedHead:next.head,type:"assign",actor:"local operator",payload:{id:"case-1",owner:"reviewer"}};
    await assert.rejects(executeWorkspaceFile(path,assign,time,anchorPath),/not at the current head/);
    assert.equal(await readFile(path,"utf8"),before);
    await writeFile(anchorPath,JSON.stringify(await anchorWorkspaceFile(path)));
    await assert.rejects(executeWorkspaceFile(path,change,time,anchorPath),/revision conflict/);
    await writeFile(path,initial);
    await assert.rejects(executeWorkspaceFile(path,change,time,anchorPath),/rollback/);
    assert.equal(await readFile(path,"utf8"),initial);
    await writeFile(path,before);
    await writeFile(path+".lock","");await assert.rejects(executeWorkspaceFile(path,assign,time,anchorPath),{code:"EEXIST"});
    await rm(path+".lock");
    await writeFile(anchorPath,"broken");
    await assert.rejects(executeWorkspaceFile(path,assign,time,anchorPath));
    assert.equal(await readFile(path,"utf8"),before);
    await writeFile(anchorPath,JSON.stringify(await anchorWorkspaceFile(path)));
    const assigned=await executeWorkspaceFile(path,assign,time,anchorPath);
    assert.equal(assigned.cases[0].owner,"reviewer");
    await writeFile(path,"broken");
    await assert.rejects(executeWorkspaceFile(path,{},time,anchorPath));
    assert.equal(await readFile(path,"utf8"),"broken");
    await assert.rejects(readFile(path+".lock"),{code:"ENOENT"});
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("retained prefix detects valid rollback, divergent rehash, scope mismatch and malformed anchors",async()=>{
  const older=await seeded(),current=await append(older,"create",create),anchor=await workspaceAnchor(current);
  assert.equal((await verifyWorkspaceAnchor(current,anchor)).status,"matches_retained_prefix");
  const extended=await append(current,"assign",{id:"case-1",owner:"reviewer"});
  assert.equal((await verifyWorkspaceAnchor(extended,anchor)).currentRevision,3);
  await assert.rejects(verifyWorkspaceAnchor(older,anchor),/rollback/);
  const fork=await append(older,"create",{...create,title:"Different valid case"});
  await assert.rejects(verifyWorkspaceAnchor(fork,anchor),/divergence/);
  await assert.rejects(verifyWorkspaceAnchor(current,{...anchor,scope:"b".repeat(64)}),/scope mismatch/);
  for(const bad of [null,{}, {...anchor,revision:0},{...anchor,revision:2001},{...anchor,head:"x"},{...anchor,extra:true}])
    await assert.rejects(verifyWorkspaceAnchor(current,bad),/Invalid independently retained/);
  await assert.rejects(workspaceAnchor(emptyWorkspace()),/empty workspace/);
  const corrupt=structuredClone(current);corrupt.records[1].actor="tampered";
  await assert.rejects(verifyWorkspaceAnchor(corrupt,anchor),/checksum mismatch/);
});
test("anchored recovery preserves originals, rejects rollback and never clobbers a destination",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"securechain-recovery-"));
  const backup=join(dir,"backup.json"),anchorPath=join(dir,"anchor.json"),destination=join(dir,"restored.json");
  try{
    const older=await seeded(),current=await append(older,"create",create);
    await writeFile(backup,JSON.stringify(current));
    await writeFile(anchorPath,JSON.stringify(await anchorWorkspaceFile(backup)));
    assert.equal((await verifyWorkspaceFile(backup,anchorPath)).currentRevision,2);
    await writeFile(destination,"damaged original");
    await assert.rejects(recoverWorkspaceFile(destination,backup,anchorPath),{code:"EEXIST"});
    assert.equal(await readFile(destination,"utf8"),"damaged original");
    await rm(destination);
    await writeFile(backup,JSON.stringify(older));
    await assert.rejects(recoverWorkspaceFile(destination,backup,anchorPath),/rollback/);
    await assert.rejects(readFile(destination),{code:"ENOENT"});
    await assert.rejects(readFile(destination+".lock"),{code:"ENOENT"});
    await writeFile(backup,JSON.stringify(current));
    await writeFile(destination+".lock","");
    await assert.rejects(recoverWorkspaceFile(destination,backup,anchorPath),{code:"EEXIST"});
    await rm(destination+".lock");
    const result=await recoverWorkspaceFile(destination,backup,anchorPath);
    assert.equal(result.summary.counts.open,1);
    assert.deepEqual(await inspectWorkspaceFile(destination),result.summary);
    assert.equal(await readFile(destination,"utf8"),await readFile(backup,"utf8"));
    const second=join(dir,"second.json");await writeFile(backup,"broken");
    await assert.rejects(recoverWorkspaceFile(second,backup,anchorPath));
    await assert.rejects(readFile(second),{code:"ENOENT"});
    await assert.rejects(readFile(second+".lock"),{code:"ENOENT"});
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("anchored CLI workflow rejects omitted anchors and never bootstraps on apply",async()=>{
  const {execFile}=await import("node:child_process"),{promisify}=await import("node:util");
  const run=promisify(execFile),cli=new URL("../operations/local.mjs",import.meta.url);
  const {fileURLToPath}=await import("node:url");
  const invoke=(...args)=>run(process.execPath,[fileURLToPath(cli),...args]);
  const dir=await mkdtemp(join(tmpdir(),"securechain-cli-"));
  const path=join(dir,"workspace.json"),command=join(dir,"command.json"),anchorPath=join(dir,"anchor.json");
  try{
    await writeFile(command,JSON.stringify(cmd(emptyWorkspace(),"ingest",checkpoint([event(1)],1))));
    await assert.rejects(invoke("apply",path,command));
    await assert.rejects(readFile(path),{code:"ENOENT"});
    const init=JSON.parse((await invoke("init",path,command)).stdout);
    await writeFile(anchorPath,(await invoke("anchor",path)).stdout);
    await writeFile(command,JSON.stringify({expectedHead:init.head,type:"create",actor:"local operator",payload:create}));
    await assert.rejects(invoke("apply",path,command));
    const next=JSON.parse((await invoke("apply",path,command,anchorPath)).stdout);
    assert.equal(next.counts.open,1);
    assert.equal(JSON.parse((await invoke("verify",path,anchorPath)).stdout).currentRevision,2);
    await assert.rejects(invoke("apply",path,command,anchorPath));
    await assert.rejects(invoke("init",path,command));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("cross-contract correlation uses exact transaction evidence, not block or event-type association",async()=>{
  const a=event(1),b={...a,contract:"0x"+"b".repeat(40),logIndex:1,kind:"contract_upgraded"};
  const sameBlock={...a,txHash:h(999),contract:"0x"+"c".repeat(40),logIndex:2};
  const repeatedContract={...a,logIndex:3};
  const next=event(2);
  let l=await append(emptyWorkspace(),"ingest",checkpoint([a,b,sameBlock,repeatedContract,next],2));
  let s=await workspaceSummary(l);
  assert.equal(s.correlation.totalGroups,1);
  const g=s.correlation.groups[0];
  assert.equal(g.eventCount,3);assert.equal(g.contractCount,2);assert.equal(g.unlinkedEvidence,3);
  assert.deepEqual(g.evidence.map(e=>e.id),[a,b,repeatedContract].map(evidenceId));
  assert.equal(s.correlation.source,"deterministic_not_ai");
  assert.equal(s.health.liveProviderStatus,"unknown_offline");assert.equal(s.health.lastLocalIngestAt,time);
  l=await append(l,"create",{...create,evidence:g.evidence.map(e=>e.id)});
  s=await workspaceSummary(l);
  assert.equal(s.correlation.groups[0].unlinkedEvidence,0);assert.deepEqual(s.correlation.groups[0].caseIds,["case-1"]);
  assert.equal(s.unlinkedEvidence,2);assert.equal(s.health.lastLocalIngestAt,time);
  await assert.rejects(append(l,"link",{id:"case-1",evidence:[evidenceId(a)]}),/Duplicate/);
  const bad=structuredClone(l);bad.records[0].payload.events[0].contract="0x"+"d".repeat(40);
  await assert.rejects(workspaceSummary(bad),/checksum mismatch/);
});
test("correlation caps results without presenting truncated evidence as complete",async()=>{
  const many=Array.from({length:101},(_,i)=>({...event(1),logIndex:i,contract:"0x"+(i%2?"b":"a").repeat(40)}));
  const other=Array.from({length:101},(_,i)=>[event(i+2),{...event(i+2),contract:"0x"+"b".repeat(40),logIndex:1}]).flat();
  const l=await append(emptyWorkspace(),"ingest",checkpoint([...many,...other],102));
  const s=await workspaceSummary(l);
  assert.equal(s.correlation.totalGroups,102);assert.equal(s.correlation.shownGroups,100);
  assert.equal(s.correlation.groups[0].blockNumber,102);
  const large=await workspaceSummary(await append(emptyWorkspace(),"ingest",checkpoint(many,1)));
  const g=large.correlation.groups[0];
  assert.equal(g.eventCount,101);assert.equal(g.evidence.length,100);assert.equal(g.complete,false);
  await assert.rejects(append(l,"create",{...create,evidence:many.map(evidenceId)}),/unique imported evidence/);
});

test("anchored private case report omits free text, raw log data and actor identities",async()=>{
  const e={...event(1),data:"0xdeadbeef"};
  let l=await append(emptyWorkspace(),"ingest",checkpoint([e],1));
  const older=await workspaceAnchor(l);
  l=await appendOperation(l,{expectedHead:l.head,type:"create",actor:"PRIVATE_ACTOR",payload:{...create,title:"PRIVATE_TITLE"}},time);
  l=await append(l,"assign",{id:"case-1",owner:"PRIVATE_OWNER"});
  l=await append(l,"note",{id:"case-1",note:"PRIVATE_NOTE"});
  const anchor=await workspaceAnchor(l),report=await buildCaseReport(l,anchor);
  assert.equal(report.revision,4);assert.equal(report.cases[0].ownerAssigned,true);
  assert.equal(report.cases[0].evidence[0].id,evidenceId(e));
  assert.equal(report.cases[0].evidence[0].blockHash,e.blockHash);
  assert.equal(report.cases[0].evidence[0].kind,e.kind);
  const serialized=JSON.stringify(report);
  for(const secret of ["PRIVATE_ACTOR","PRIVATE_TITLE","PRIVATE_OWNER","PRIVATE_NOTE","deadbeef","local operator"])assert.equal(serialized.includes(secret),false);
  assert.equal(Object.hasOwn(report.cases[0].evidence[0],"topics"),false);
  assert.equal((await verifyCaseReport(report,l,anchor)).status,"matches_anchored_workspace");
  await assert.rejects(buildCaseReport(l,older),/exact current-head/);
  const modified=structuredClone(report);modified.cases[0].priority="critical";
  await assert.rejects(verifyCaseReport(modified,l,anchor),/differs/);
  const altered={...report,integrity:"0".repeat(64)};
  await assert.rejects(verifyCaseReport(altered,l,anchor),/differs/);
});
test("report output is exclusive and cannot overwrite the ledger, anchor or existing report",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"securechain-report-")),path=join(dir,"ledger.json"),anchorPath=join(dir,"anchor.json"),out=join(dir,"report.json");
  try{
    const l=await append(await seeded(),"create",create);
    await writeFile(path,JSON.stringify(l));await writeFile(anchorPath,JSON.stringify(await workspaceAnchor(l)));
    const before=await readFile(path,"utf8"),anchorBefore=await readFile(anchorPath,"utf8");
    await assert.rejects(reportWorkspaceFile(path,anchorPath,path),{code:"EEXIST"});
    await assert.rejects(reportWorkspaceFile(path,anchorPath,anchorPath),{code:"EEXIST"});
    const result=await reportWorkspaceFile(path,anchorPath,out);
    const report=JSON.parse(await readFile(out,"utf8"));
    assert.equal(result.integrity,report.integrity);
    assert.equal((await verifyCaseReport(report,l,JSON.parse(anchorBefore))).revision,2);
    await assert.rejects(reportWorkspaceFile(path,anchorPath,out),{code:"EEXIST"});
    assert.equal(await readFile(path,"utf8"),before);assert.equal(await readFile(anchorPath,"utf8"),anchorBefore);
    assert.equal(JSON.parse(await readFile(out,"utf8")).integrity,result.integrity);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("local workspace input refuses symlinks, directories and named pipes without blocking",async()=>{
  const {symlink}=await import("node:fs/promises");
  const {execFile}=await import("node:child_process"),{promisify}=await import("node:util");
  const run=promisify(execFile);
  const dir=await mkdtemp(join(tmpdir(),"securechain-special-file-")),path=join(dir,"ledger.json"),alias=join(dir,"alias.json"),pipe=join(dir,"pipe");
  try{
    const l=await seeded();await writeFile(path,JSON.stringify(l));
    await symlink(path,alias);
    await assert.rejects(inspectWorkspaceFile(alias),{code:"ELOOP"});
    await assert.rejects(inspectWorkspaceFile(dir),/Invalid local input size/);
    await run("mkfifo",[pipe]);
    const {fileURLToPath}=await import("node:url");
    const cli=fileURLToPath(new URL("../operations/local.mjs",import.meta.url));
    await assert.rejects(run(process.execPath,[cli,"inspect",pipe],{timeout:3000}),e=>e.code===1&&!e.killed&&/Invalid local input size/.test(e.stderr));
    assert.equal((await inspectWorkspaceFile(path)).revision,1);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("v2 anchored reports reproduce full operational counts without exposing expectation details",async()=>{
  let l=await seeded();
  const plan={id:"PRIVATE_EXPECTATION",chainId:1,contract:event(2).contract,kind:event(2).kind,txHash:event(2).txHash,fromHeight:2,toHeight:3};
  l=await append(l,"register_change",plan);
  l=await append(l,"ingest",checkpoint([event(1),event(2),event(3)],3));
  l=await append(l,"create",create);
  const anchor=await workspaceAnchor(l),report=await buildCaseReport(l,anchor);
  assert.equal(report.version,2);
  assert.deepEqual(report.operations.changeCounts,{declared_match:1,review_required:2});
  assert.equal(report.operations.expectationCounts.observed_match,1);
  assert.equal(report.operations.unlinkedReviewCount,1);
  assert.equal(report.operations.activeUnassigned,1);
  assert.equal(report.operations.activeHighPriority,1);
  assert.equal(report.operations.liveProviderStatus,"unknown_offline");
  assert.equal(report.operations.localIngestAt,time);
  const serialized=JSON.stringify(report);
  for(const privateValue of [plan.id,plan.txHash,event(3).txHash,"local operator",create.title])
    assert.equal(serialized.includes(privateValue),false);
  assert.deepEqual(await buildCaseReport(l,anchor),report);
  assert.equal((await verifyCaseReport(report,l,anchor)).status,"matches_anchored_workspace");
  const forged=structuredClone(report);forged.operations.unlinkedReviewCount=0;
  const {integrity,...body}=forged;
  forged.integrity=createHash("sha256").update(JSON.stringify(body)).digest("hex");
  await assert.rejects(verifyCaseReport(forged,l,anchor),/differs/);
  await assert.rejects(verifyCaseReport({...report,version:3},l,anchor),/Unsupported/);
  const legacy=await buildCaseReport(l,anchor,1);
  assert.equal(legacy.version,1);
  assert.equal(Object.hasOwn(legacy,"operations"),false);
  assert.equal((await verifyCaseReport(legacy,l,anchor)).status,"matches_anchored_workspace");
  const {integrity:legacyHash,...legacyBody}=legacy;
  assert.equal(legacyHash,createHash("sha256").update(JSON.stringify(legacyBody)).digest("hex"));
  await assert.rejects(verifyCaseReport({...legacy,version:2},l,anchor),/differs/);
});
