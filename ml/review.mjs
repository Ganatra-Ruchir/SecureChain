import {open,writeFile} from "node:fs/promises";
import {inspectCheckpoint,evidenceId} from "../frontend/evidence.mjs";
import {reviewWithLocalModel} from "./local-assistant.mjs";
const [source,id,target,model,expectedDigest,confirm,...rest]=process.argv.slice(2);
try{
  if(!source||!id||!target||!model||!expectedDigest||confirm!=="--confirm-local-only"||rest.length)
    throw Error("Usage: node ml/review.mjs checkpoint.json event-id new-review.json model digest --confirm-local-only");
  const f=await open(source,"r");let state;
  try{
    const s=await f.stat();if(!s.isFile()||s.size>32*1024*1024)throw Error("Invalid checkpoint size");
    const b=Buffer.alloc(s.size+1);let n=0;
    while(n<b.length){const {bytesRead}=await f.read(b,n,b.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    if(n!==s.size)throw Error("Checkpoint changed during read");
    state=await inspectCheckpoint(JSON.parse(b.subarray(0,n).toString("utf8")));
  }finally{await f.close();}
  const event=state.events.find(e=>evidenceId(e)===id);if(!event)throw Error("Event not in checkpoint");
  const report=await reviewWithLocalModel(event,{model,expectedDigest,localOnlyConfirmed:true});
  await writeFile(target,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
  console.log(JSON.stringify({method:report.method,model:report.model,disposition:report.disposition,fallbackReason:report.fallbackReason}));
}catch(e){console.error("Review failed: "+e.message);process.exitCode=1;}
