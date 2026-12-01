import {open} from "node:fs/promises";
import {recordBatch} from "./journal.mjs";
async function readJson(path,limit){
 const f=await open(path,"r");
 try{
  const stat=await f.stat();
  if(!stat.isFile()||stat.size>limit)throw new Error("Invalid input file or size");
  const buf=Buffer.alloc(limit+1);
  let n=0;
  while(n<buf.length){const {bytesRead}=await f.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead;}
  if(n>limit)throw new Error("Input exceeds limit");
  return JSON.parse(buf.subarray(0,n).toString("utf8"));
 }finally{await f.close();}
}
try{
 const [events,allowlist,journal,...extra]=process.argv.slice(2);
 if(!events||!allowlist||!journal||extra.length)throw new Error("Usage: node automation/cli.mjs events.json allowlist.json journal.json");
 const result=await recordBatch(journal,await readJson(events,8*1024*1024),await readJson(allowlist,128*1024));
 console.log(JSON.stringify(result,null,2));
}catch(e){console.error("Batch failed:",e.message);process.exitCode=1;}
