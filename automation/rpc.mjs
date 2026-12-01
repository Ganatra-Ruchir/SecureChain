// Operator-supplied HTTPS endpoints only. Never expose this as an arbitrary URL proxy.
import {isIP} from "node:net";
const METHODS=new Set(["eth_chainId","eth_getBlockByNumber","eth_getLogs"]);
export function endpoint(raw){
  const u=new URL(raw);
  if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.port||
     isIP(u.hostname.replace(/^\[|\]$/g,""))||!u.hostname.includes(".")||
     /\.(localhost|local|internal|test|invalid)$/i.test(u.hostname)||u.hostname.endsWith("."))
    throw new Error("Use an operator-approved public HTTPS RPC URL without credentials");
  return u;
}
export function rpcProvider(raw,{fetcher=fetch,maxBytes=2*1024*1024}={}){
  const url=endpoint(raw);
  if(!Number.isSafeInteger(maxBytes)||maxBytes<128||maxBytes>8*1024*1024)throw new Error("Invalid response limit");
  let id=0;
  return async(method,params,signal)=>{
    if(!METHODS.has(method)||!Array.isArray(params))throw new Error("Read-only RPC method required");
    const requestId=++id;
    const res=await fetcher(url.href,{method:"POST",headers:{"content-type":"application/json","accept":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id:requestId,method,params}),redirect:"error",
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(4500)]):AbortSignal.timeout(4500)});
    if(!res.ok||!res.body){await res.body?.cancel();throw new Error("RPC HTTP failure");}
    const reader=res.body.getReader(),chunks=[];
    let size=0;
    try{
      for(;;){const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;if(size>maxBytes)throw new Error("RPC response too large");
        chunks.push(Buffer.from(value));}
    }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    const body=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!body||body.jsonrpc!=="2.0"||body.id!==requestId||Object.hasOwn(body,"error")||!Object.hasOwn(body,"result"))
      throw new Error("Invalid RPC response");
    return body.result;
  };
}
export function providerPair(primary,witness,options){
  if(endpoint(primary).hostname===endpoint(witness).hostname)throw new Error("Use distinct provider hosts");
  return [rpcProvider(primary,options),rpcProvider(witness,options)];
}
