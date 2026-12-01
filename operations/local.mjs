// Single-writer local POSIX workspace; never expose this CLI as an HTTP API.
import {open,rename,unlink} from "node:fs/promises";
import {dirname} from "node:path";
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";
import {emptyWorkspace,appendOperation,workspaceSummary} from "./workspace.mjs";
const LIMIT=32*1024*1024;
async function readBounded(path){
  const f=await open(path,"r");
  try{
    const s=await f.stat();
    if(!s.isFile()||s.size<1||s.size>LIMIT)throw Error("Invalid local input size");
    const buf=Buffer.alloc(s.size+1);let n=0;
    while(n<buf.length){const {bytesRead}=await f.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    if(n!==s.size)throw Error("Input changed during read");
    return JSON.parse(buf.subarray(0,n).toString("utf8"));
  }finally{await f.close();}
}
async function writeAtomic(path,value){
  const data=JSON.stringify(value);
  if(Buffer.byteLength(data)>LIMIT)throw Error("Workspace capacity reached");
  const temp=path+"."+randomUUID()+".tmp";
  let created=false;
  try{
    const f=await open(temp,"wx",0o600);created=true;
    try{await f.writeFile(data);await f.sync();}finally{await f.close();}
    await rename(temp,path);
    const dir=await open(dirname(path),"r");
    try{await dir.sync();}finally{await dir.close();}
  }finally{if(created)await unlink(temp).catch(e=>{if(e.code!=="ENOENT")throw e;});}
}
async function load(path){
  try{return await readBounded(path);}catch(e){if(e.code==="ENOENT")return emptyWorkspace();throw e;}
}
export async function inspectWorkspaceFile(path){
  return workspaceSummary(await load(path));
}
export async function executeWorkspaceFile(path,command,at){
  const lockPath=path+".lock",lock=await open(lockPath,"wx",0o600);
  try{
    const next=await appendOperation(await load(path),command,at);
    const summary=await workspaceSummary(next);
    await writeAtomic(path,next);
    return summary;
  }finally{try{await lock.close();}finally{await unlink(lockPath);}}
}
async function main(){
  const [action,path,input,...extra]=process.argv.slice(2);
  if(!path||extra.length||!(action==="inspect"&&!input||action==="apply"&&input))
    throw Error("Usage: node operations/local.mjs inspect workspace.json | apply workspace.json command.json");
  const result=action==="inspect"?await inspectWorkspaceFile(path):await executeWorkspaceFile(path,await readBounded(input));
  console.log(JSON.stringify(result,null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error("Workspace operation failed: "+e.message);process.exitCode=1;});
