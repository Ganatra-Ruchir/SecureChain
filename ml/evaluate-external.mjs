import {open,writeFile} from "node:fs/promises";
import {evaluateExternal} from "./supervised.mjs";
const LIMIT=32*1024*1024;
async function readJson(path){
  const file=await open(path,"r");
  try{
    const stat=await file.stat();
    if(!stat.isFile()||stat.size<1||stat.size>LIMIT)throw Error("Invalid input size");
    const buffer=Buffer.alloc(stat.size+1);
    let n=0;
    while(n<buffer.length){
      const {bytesRead}=await file.read(buffer,n,buffer.length-n,null);
      if(!bytesRead)break;
      n+=bytesRead;
    }
    if(n!==stat.size)throw Error("Input changed while reading");
    return JSON.parse(buffer.subarray(0,n).toString("utf8"));
  }finally{await file.close();}
}
try{
  const [model,development,external,output,...extra]=process.argv.slice(2);
  if(!model||!development||!external||!output||extra.length)
    throw Error("Usage: node ml/evaluate-external.mjs model.json development.json external.json new-report.json");
  const report=evaluateExternal(await readJson(model),await readJson(development),await readJson(external));
  await writeFile(output,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
  console.log(JSON.stringify({coverage:report.coverage,totalRows:report.totalRows,heads:report.heads.map(h=>({label:h.label,status:h.status})),limitation:report.limitation}));
  if(report.heads.some(h=>h.status!=="candidate_gate_passed"))process.exitCode=2;
}catch(e){console.error("External evaluation failed: "+e.message);process.exitCode=1;}
