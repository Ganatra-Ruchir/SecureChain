import {test} from "node:test";
import assert from "node:assert/strict";
import {reviewWithLocalModel,validateReviewReport} from "../ml/local-assistant.mjs";
const model="qwen3:4b-instruct",digest="a".repeat(64),h="0x"+"b".repeat(64);
const event={kind:"contract_upgraded",chainId:1,blockNumber:8,logIndex:0,txHash:h,blockHash:h,contract:"0x"+"c".repeat(40),finalized:true};
const opts={model,expectedDigest:digest,localOnlyConfirmed:true};
function service({order=["upgrade","authorization","provenance"],changed=false,extra={},badModel=false}={}){
  let tags=0;
  return async(url,options)=>{
    assert.ok(url.startsWith("http://127.0.0.1:11434/api/"));assert.equal(options.redirect,"error");
    if(url.endsWith("/tags")){tags++;return new Response(JSON.stringify({models:[{name:model,model,digest:changed&&tags>1?"d".repeat(64):digest,details:{format:"gguf"}}]}));}
    const body=JSON.parse(options.body);assert.equal(body.model,model);assert.equal(body.stream,false);assert.equal(body.tools,undefined);
    assert.ok(!options.body.includes(event.txHash));assert.ok(!options.body.includes(event.contract));
    return new Response(JSON.stringify({model:badModel?"other":model,done:true,done_reason:"stop",message:{role:"assistant",content:JSON.stringify({orderedChecks:order,disposition:"requires_human_review",...extra})}}));
  };
}
test("local assistant ranks vetted steps, binds event and exact model digest",async()=>{
  const result=await reviewWithLocalModel(event,{...opts,fetcher:service()});
  assert.equal(result.method,"local_llm_ranked_review");assert.equal(result.checks[0].id,"upgrade");assert.equal(result.model.digest,digest);
  assert.deepEqual(validateReviewReport(result,event),result);
  assert.throws(()=>validateReviewReport(result,{...event,logIndex:1}),/mismatch/);
  assert.throws(()=>validateReviewReport({...result,observation:"invented"},event),/mismatch/);
});
test("unknown claims, duplicated or missing checks, model changes and wrong model fail closed",async()=>{
  for(const bad of [{extra:{attack:"confirmed"}},{order:["upgrade","upgrade","provenance"]},{order:["upgrade"]},{order:["upgrade","authorization","fake"]},{changed:true},{badModel:true}]){
    const result=await reviewWithLocalModel(event,{...opts,fetcher:service(bad)});
    assert.equal(result.method,"deterministic_non_ai");assert.equal(result.model,null);assert.equal(result.disposition,"requires_human_review");
  }
});
test("no model calls without explicit local confirmation and a valid digest",async()=>{
  for(const o of [{...opts,localOnlyConfirmed:false},{...opts,model:"remote:cloud"},{...opts,expectedDigest:"bad"}]){
    const result=await reviewWithLocalModel(event,{...o,fetcher:()=>assert.fail("unexpected network")});
    assert.equal(result.method,"deterministic_non_ai");
  }
});
test("bounded response and service failure safely return labeled fallback",async()=>{
  const failure=await reviewWithLocalModel(event,{...opts,fetcher:async()=>new Response("",{status:503})});
  assert.equal(failure.method,"deterministic_non_ai");
  const oversize=await reviewWithLocalModel(event,{...opts,fetcher:async()=>new Response("x".repeat(1024*1024+1))});
  assert.equal(oversize.method,"deterministic_non_ai");
});
