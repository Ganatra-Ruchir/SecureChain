import {readFile,writeFile,rename,unlink} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {evaluate} from "./policy.mjs";
// Single writer only. Snapshot must reside in a trusted local directory.
export async function recordBatch(path,events,allowlist) {
 const batch=evaluate(events,allowlist);
 let prior=[];
 try {prior=JSON.parse(await readFile(path,"utf8"));} catch(e){if(e.code!=="ENOENT")throw e;}
 if(!Array.isArray(prior)||prior.length>50000||prior.some(x=>typeof x?.id!=="string"))throw new Error("Invalid journal");
 const ids=new Set(prior.map(x=>x.id));
 const fresh=batch.findings.filter(x=>!ids.has(x.id));
 if(prior.length+fresh.length>50000)throw new Error("Journal capacity reached; archive before continuing");
 const temp=path+"."+randomUUID()+".tmp";
 try {await writeFile(temp,JSON.stringify([...prior,...fresh]),{flag:"wx",mode:0o600});await rename(temp,path);} finally {await unlink(temp).catch(()=>{});}
 return {...batch,findings:fresh,persistentDuplicates:batch.findings.length-fresh.length};
}
