import {createHash} from "node:crypto";
import {explainEvidence} from "../frontend/explain.mjs";
import {availableChecks} from "./review-knowledge.mjs";
const ORIGIN="http://127.0.0.1:11434";
export const MODELS=Object.freeze(["qwen3:4b-instruct","qwen3.5:4b","qwen3.5:9b"]);
const hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
async function request(fetcher,path,body,timeoutMs,maxBytes){
  const options={method:body?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(timeoutMs)};
  if(body){options.headers={"content-type":"application/json"};options.body=JSON.stringify(body);}
  const res=await fetcher(ORIGIN+path,options);
  if(!res.ok||!res.body){await res.body?.cancel();throw Error("Local model service unavailable");}
  const reader=res.body.getReader();let size=0;const chunks=[];
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
      if(size>maxBytes)throw Error("Local model response exceeds limit");chunks.push(Buffer.from(value));}
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
async function installedDigest(fetcher,model){
  const result=await request(fetcher,"/api/tags",null,5000,1024*1024);
  const matching=Array.isArray(result.models)?result.models.filter(m=>m.name===model&&m.model===model):[];
  if(matching.length!==1||!hash(matching[0].digest)||matching[0].details?.format!=="gguf")
    throw Error("Expected local GGUF model not installed");
  return matching[0].digest;
}
function modelSelection(raw,allowed){
  if(!exact(raw,["orderedChecks","disposition"])||raw.disposition!=="requires_human_review"||
      !Array.isArray(raw.orderedChecks)||raw.orderedChecks.length!==allowed.length||
      new Set(raw.orderedChecks).size!==allowed.length||raw.orderedChecks.some(id=>!allowed.includes(id)))
    throw Error("Untrusted model output rejected");
  return raw.orderedChecks;
}
function report(e,facts,checks,method,modelInfo,reason){
  const payload={version:1,method,disposition:"requires_human_review",evidence:facts.evidence,
    evidenceDigest:digest(facts.evidence),eventKind:e.kind,observation:facts.observation,
    checks:checks.map(({id,text,source})=>({id,text,source})),limitations:facts.limitations,
    model:modelInfo,fallbackReason:reason,trust:"Local report checksum is not authentication or independent model validation."};
  return {...payload,integrity:digest(payload)};
}
export async function reviewWithLocalModel(event,{model="qwen3:4b-instruct",expectedDigest,fetcher=fetch,localOnlyConfirmed=false}={}){
  const facts=explainEvidence(event),checks=availableChecks(event.kind);
  const fallback=reason=>report(event,facts,checks,"deterministic_non_ai",null,reason);
  if(!localOnlyConfirmed)return fallback("Operator has not confirmed cloud-disabled local-only runtime");
  if(!MODELS.includes(model)||!hash(expectedDigest))return fallback("Supported model and exact installed digest required");
  try{
    const before=await installedDigest(fetcher,model);
    if(before!==expectedDigest)throw Error("Model digest mismatch");
    const allowed=checks.map(c=>c.id);
    const format={type:"object",additionalProperties:false,required:["orderedChecks","disposition"],
      properties:{orderedChecks:{type:"array",items:{type:"string",enum:allowed},minItems:allowed.length,maxItems:allowed.length,uniqueItems:true},
      disposition:{type:"string",enum:["requires_human_review"]}}};
    // Do not send contract addresses, hashes, user notes, source code, or arbitrary prompts to the model.
    const input={eventKind:event.kind,observation:facts.observation,choices:checks.map(({id,text})=>({id,text}))};
    const response=await request(fetcher,"/api/chat",{model,stream:false,format,keep_alive:0,
      options:{temperature:0,seed:42,num_ctx:4096,num_predict:256},
      messages:[{role:"system",content:"You rank defensive review checks. Return every provided check ID exactly once in most useful review order. Never classify an attack. Output only the specified JSON."},
      {role:"user",content:JSON.stringify(input)}]},90000,256*1024);
    if(response.model!==model||response.done!==true||response.done_reason!=="stop"||response.message?.role!=="assistant"||
      typeof response.message.content!=="string"||response.message.content.length>8192||response.message.tool_calls?.length)
      throw Error("Incomplete or unexpected model response");
    const order=modelSelection(JSON.parse(response.message.content),allowed);
    if(await installedDigest(fetcher,model)!==before)throw Error("Model changed during inference");
    return report(event,facts,order.map(id=>checks.find(c=>c.id===id)),"local_llm_ranked_review",{name:model,digest:before},null);
  }catch{
    // Never expose untrusted model text, RPC data, URL errors or system details.
    return fallback("Local model unavailable, changed, or response failed validation");
  }
}
export function validateReviewReport(record,event){
  const facts=explainEvidence(event),checks=availableChecks(event.kind);
  if(!record||!hash(record.integrity))throw Error("Invalid report");
  const {integrity,...payload}=record;
  if(digest(payload)!==integrity||record.version!==1||record.disposition!=="requires_human_review"||
    record.evidenceDigest!==digest(facts.evidence)||JSON.stringify(record.evidence)!==JSON.stringify(facts.evidence)||
    record.eventKind!==event.kind||record.observation!==facts.observation||record.limitations!==facts.limitations||
    !["local_llm_ranked_review","deterministic_non_ai"].includes(record.method)||!Array.isArray(record.checks))throw Error("Report integrity or evidence mismatch");
  const order=modelSelection({orderedChecks:record.checks.map(c=>c?.id),disposition:record.disposition},checks.map(c=>c.id));
  const expected=order.map(id=>checks.find(c=>c.id===id)).map(({id,text,source})=>({id,text,source}));
  if(JSON.stringify(expected)!==JSON.stringify(record.checks))throw Error("Unapproved report content");
  if(record.method==="local_llm_ranked_review"&&(!MODELS.includes(record.model?.name)||!hash(record.model.digest)||record.fallbackReason!==null))throw Error("Invalid model provenance");
  if(record.method==="deterministic_non_ai"&&(record.model!==null||typeof record.fallbackReason!=="string"))throw Error("Invalid fallback provenance");
  return record;
}
