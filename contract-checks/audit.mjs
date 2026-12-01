// Offline compiled ABI surface comparison, not a vulnerability detector.
import {createHash} from "node:crypto";
import {open,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const MAX_BYTES=8*1024*1024;
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
function canonicalType(x,depth=0){
  if(!x||typeof x.type!=="string"||depth>8)throw Error("Invalid ABI type");
  const tuple=/^tuple((?:\[[0-9]*\])*)$/.exec(x.type);
  if(tuple){
    if(!Array.isArray(x.components)||x.components.length>128)throw Error("Invalid ABI tuple");
    return "("+x.components.map(c=>canonicalType(c,depth+1)).join(",")+")"+tuple[1];
  }
  if(!/^(?:address|bool|string|bytes(?:[1-9]|[12][0-9]|3[0-2])?|(?:u?int)(?:[0-9]{1,3})?|function)(?:\[[0-9]*\])*$/.test(x.type))
    throw Error("Unsupported ABI type");
  return x.type;
}
function describe(row){
  if(!row||!["function","event","error","constructor","fallback","receive"].includes(row.type))
    throw Error("Unknown ABI entry");
  const params=row.inputs??[];
  if(!Array.isArray(params)||params.length>128)throw Error("Invalid ABI parameters");
  if(["function","event","error"].includes(row.type)&&!/^[$A-Z_a-z][$\w]*$/.test(row.name??""))
    throw Error("Invalid ABI identifier");
  const signature=(row.name??row.type)+"("+params.map(p=>canonicalType(p)).join(",")+")";
  if(row.type==="function"||["constructor","fallback","receive"].includes(row.type)){
    if(!["pure","view","nonpayable","payable"].includes(row.stateMutability))throw Error("Invalid ABI mutability");
    const outputs=row.outputs??[];
    if(!Array.isArray(outputs)||outputs.length>128)throw Error("Invalid ABI outputs");
    return row.type+":"+signature+":"+row.stateMutability+":("+outputs.map(p=>canonicalType(p)).join(",")+")";
  }
  if(row.type==="event"){
    if(typeof row.anonymous!=="boolean"||params.some(p=>typeof p.indexed!=="boolean"))throw Error("Invalid event ABI");
    return "event:"+signature+":"+String(row.anonymous)+":"+params.map(p=>p.indexed?"1":"0").join("");
  }
  return "error:"+signature;
}
export function auditArtifact(artifact,policy){
  if(!artifact||!Array.isArray(artifact.abi)||artifact.abi.length>2048||!policy||policy.version!==1||
    !Array.isArray(policy.allowedSurface)||!policy.allowedSurface.length||
    policy.allowedSurface.length>2048||!policy.allowedSurface.every(s=>typeof s==="string"&&s.length<=4096))
    throw Error("Invalid artifact or policy");
  const runtime=artifact.deployedBytecode?.object;
  if(typeof runtime!=="string"||!/^0x(?:[a-fA-F0-9]{2})+$/.test(runtime)||runtime.length>MAX_BYTES*2)
    throw Error("Missing or unlinked deployed bytecode");
  const actual=artifact.abi.map(describe).sort(),expected=[...policy.allowedSurface].sort();
  if(new Set(actual).size!==actual.length||new Set(expected).size!==expected.length)throw Error("Duplicate ABI surface");
  const expectedSet=new Set(expected),actualSet=new Set(actual);
  const unexpected=actual.filter(s=>!expectedSet.has(s)),missing=expected.filter(s=>!actualSet.has(s));
  return {version:1,method:"deterministic_abi_allowlist_not_ai",status:unexpected.length||missing.length?"review_required":"matches_declared_surface",
    runtimeBytecodeSha256:digest(Buffer.from(runtime.slice(2),"hex")),actual,unexpected,missing,
    limitations:"Declared ABI only; does not prove bytecode equivalence, authorization, absence of hidden entry points, proxy safety or exploit resistance."};
}
async function readJson(path){
  const f=await open(path,"r");
  try{const s=await f.stat();if(!s.isFile()||s.size>MAX_BYTES)throw Error("Invalid JSON input size");
    const b=Buffer.alloc(s.size+1);let n=0;while(n<b.length){const {bytesRead}=await f.read(b,n,b.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    if(n!==s.size)throw Error("Input changed while reading");return JSON.parse(b.subarray(0,n).toString("utf8"));
  }finally{await f.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{const [artifact,policy,output,...extra]=process.argv.slice(2);if(!artifact||!policy||!output||extra.length)throw Error("Usage: node audit.mjs artifact.json policy.json new-report.json");
    const result=auditArtifact(await readJson(artifact),await readJson(policy));await writeFile(output,JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});
    if(result.status!=="matches_declared_surface")process.exitCode=1;
  }catch(e){console.error(e.message);process.exitCode=1;}
}
