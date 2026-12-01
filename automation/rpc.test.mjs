import {test} from "node:test";
import assert from "node:assert/strict";
import {rpcProvider,providerPair} from "./rpc.mjs";
const url="https://rpc.example.org/";
const reply=(options,extra={})=>new Response(JSON.stringify({jsonrpc:"2.0",id:JSON.parse(options.body).id,result:"0x1",...extra}));
test("read-only method, no redirects, matching response ID",async()=>{
  let calls=0;
  const rpc=rpcProvider(url,{fetcher:async(u,o)=>{calls++;assert.equal(u,url);assert.equal(o.redirect,"error");assert.equal(o.method,"POST");return reply(o);}});
  assert.equal(await rpc("eth_chainId",[]),"0x1");
  await assert.rejects(rpc("eth_sendTransaction",[]),/Read-only/);
  assert.equal(calls,1);
});
test("rejects insecure URLs, credentials and same provider host",()=>{
  for(const u of ["http://rpc.example.org","https://user:pass@rpc.example.org","https://127.0.0.1","https://localhost","https://rpc.local","https://rpc.example.org/?key=x"])
    assert.throws(()=>rpcProvider(u));
  assert.throws(()=>providerPair(url,url+"other"),/distinct/);
});
test("rejects wrong IDs, error envelopes, oversized bodies and HTTP errors",async()=>{
  for(const fetcher of [
    async(u,o)=>reply(o,{id:0}),async(u,o)=>reply(o,{error:{code:-1}}),
    async()=>new Response("x".repeat(300)),async()=>new Response("",{status:503})
  ])await assert.rejects(rpcProvider(url,{fetcher,maxBytes:128})("eth_chainId",[]));
});
