import {open} from "node:fs/promises";
import {constants} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
import {pathToFileURL} from "node:url";
import {scanOnce,auditCheckpointHistory} from "./checkpoint.mjs";
import {FinalityPending} from "./finality.mjs";
import {providerPair} from "./rpc.mjs";
import {createMonitorHealth} from "./health.mjs";
export async function runMonitor({policy,startHeight,checkpoint,primary,witness,cycles=1,intervalMs=15000,healthDirectory},{scan=scanOnce,delay=sleep,onResult=()=>{},signal}={}){
  if(typeof checkpoint!=="string"||!checkpoint||!Number.isSafeInteger(cycles)||cycles<1||cycles>100||
     !Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>3600000)
    throw new Error("Invalid monitor configuration");
  const providers=providerPair(primary,witness);
  const health=healthDirectory===undefined?null:await createMonitorHealth(healthDirectory,cycles);
  let completed=0,waiting=0;
  for(let i=0;i<cycles;i++){
    signal?.throwIfAborted();
    await health?.record(i+1,"scan_started");
    let result;
    try{result=await scan(checkpoint,policy,startHeight,...providers,{signal});}
    catch(e){
      if(!(e instanceof FinalityPending)){await health?.record(i+1,"scan_stopped");throw e;}
      waiting++;
      const output={status:"waiting_for_finality",nextHeight:e.height,
        ...(e.finalizedThrough===undefined?{}:{finalizedThrough:e.finalizedThrough,
          coverageLimitation:"Both providers reported insufficient finalized height; no checkpoint advance or proof of live health."})};
      await health?.record(i+1,output.status,output);onResult(output);
    }
    if(result){completed++;await health?.record(i+1,"checkpoint_advanced",result);onResult({...result,status:"checkpoint_advanced"});}
    signal?.throwIfAborted();
    if(i+1<cycles)await delay(intervalMs,undefined,{signal});
  }
  return {completed,waiting,...(health?{healthPath:health.path}:{})};
}
async function main(){
  const args=process.argv.slice(2),[path,mode,from,to,...extra]=args;
  const audit=mode==="audit"&&args.length===4&&/^\d+$/.test(from)&&/^\d+$/.test(to);
  if(!path||extra.length||(args.length!==1&&!audit))throw new Error("Usage: node automation/monitor.mjs config.json [audit FROM TO]");
  const f=await open(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW);
  let config;
  try{
    const stat=await f.stat();
    if(!stat.isFile()||stat.size<1||stat.size>65536)throw new Error("Config must be a bounded regular file");
    const buf=Buffer.alloc(65537);let n=0;
    while(n<buf.length){const {bytesRead}=await f.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead;}
    const after=await f.stat();
    if(n!==stat.size||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs)
      throw new Error("Config changed during read");
    config=JSON.parse(buf.subarray(0,n).toString("utf8"));
  }finally{await f.close();}
  const controller=new AbortController();
  const stop=()=>controller.abort();
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
  try{
    if(audit){
      const result=await auditCheckpointHistory(config.checkpoint,config.policy,config.startHeight,Number(from),Number(to),...providerPair(config.primary,config.witness),{signal:controller.signal});
      console.log(JSON.stringify(result));return;
    }
    await runMonitor(config,{signal:controller.signal,onResult:r=>console.log(JSON.stringify(r))});
  }
  finally{process.off("SIGINT",stop);process.off("SIGTERM",stop);}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(()=>{console.error("Monitoring stopped; inspect configuration, providers and checkpoint locally. No automatic reset.");process.exitCode=1;});
