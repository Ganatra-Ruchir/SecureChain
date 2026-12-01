import {explainEvidence} from "./explain.mjs";
import {availableChecks,MODELS} from "./review-knowledge.mjs";
const hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const digest=async x=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(x)))),v=>v.toString(16).padStart(2,"0")).join("");
export async function inspectAssistantReport(record,event){
  const facts=explainEvidence(event),checks=availableChecks(event.kind);
  if(!exact(record,["version","method","disposition","evidence","evidenceDigest","eventKind","observation","checks","limitations","model","fallbackReason","trust","integrity"])||!hash(record.integrity))throw Error("Invalid report schema");
  const {integrity,...payload}=record;
  if(await digest(payload)!==integrity||record.version!==1||record.disposition!=="requires_human_review"||
    record.evidenceDigest!==await digest(facts.evidence)||JSON.stringify(record.evidence)!==JSON.stringify(facts.evidence)||
    record.eventKind!==event.kind||record.observation!==facts.observation||record.limitations!==facts.limitations||
    record.trust!=="Local report checksum is not authentication or independent model validation."||
    !["local_llm_ranked_review","deterministic_non_ai"].includes(record.method)||!Array.isArray(record.checks)||record.checks.length!==checks.length)
    throw Error("Report integrity or evidence mismatch");
  const ids=record.checks.map(c=>c?.id);
  if(new Set(ids).size!==checks.length||ids.some(id=>!checks.some(c=>c.id===id)))throw Error("Unapproved review checks");
  const expected=ids.map(id=>checks.find(c=>c.id===id)).map(({id,text,source})=>({id,text,source}));
  if(JSON.stringify(expected)!==JSON.stringify(record.checks))throw Error("Unapproved report content");
  if(record.method==="local_llm_ranked_review"&&(!exact(record.model,["name","digest"])||!MODELS.includes(record.model.name)||!hash(record.model.digest)||record.fallbackReason!==null))throw Error("Invalid model provenance");
  if(record.method==="deterministic_non_ai"&&(record.model!==null||typeof record.fallbackReason!=="string"||record.fallbackReason.length>150))throw Error("Invalid fallback provenance");
  return {method:record.method,model:record.model,observation:record.observation,checks:expected,limitations:record.limitations,integrity};
}
