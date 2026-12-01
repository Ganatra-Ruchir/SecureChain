import {open,writeFile} from "node:fs/promises";
import {trainSupervised} from "./supervised.mjs";
const [source,target,...rest]=process.argv.slice(2);
if(!source||!target||rest.length){console.error("Usage: node ml/train.mjs approved-features.json new-model.json");process.exitCode=1;}
else try{
 const f=await open(source,"r");let raw;
 try{
   const s=await f.stat();if(!s.isFile()||s.size>32*1024*1024)throw Error("Invalid dataset size");
   const buf=Buffer.alloc(s.size+1);let n=0;
   while(n<buf.length){const {bytesRead}=await f.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead;}
   if(n!==s.size)throw Error("Dataset changed during read");raw=JSON.parse(buf.subarray(0,n).toString("utf8"));
 }finally{await f.close();}
 const model=trainSupervised(raw);
 await writeFile(target,JSON.stringify(model,null,2)+"\n",{flag:"wx",mode:0o600});
 console.log(JSON.stringify({algorithm:model.algorithm,split:model.split,heads:model.heads.map(({weights,...h})=>h),deploymentStatus:model.deploymentStatus,integrity:model.integrity},null,2));
}catch(e){console.error("Training failed: "+e.message);process.exitCode=1;}
