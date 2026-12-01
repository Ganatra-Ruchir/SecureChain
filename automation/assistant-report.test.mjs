import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {reviewWithLocalModel} from "../ml/local-assistant.mjs";
import {inspectAssistantReport} from "../frontend/assistant-report.mjs";
const h="0x"+"a".repeat(64),e={kind:"contract_paused",chainId:1,blockNumber:8,logIndex:0,txHash:h,blockHash:h,contract:"0x"+"b".repeat(40),finalized:true};
test("browser report validates fallback and exact evidence",async()=>{
 const r=await reviewWithLocalModel(e);
 const x=await inspectAssistantReport(r,e);assert.equal(x.method,"deterministic_non_ai");assert.equal(x.checks.length,3);
 await assert.rejects(inspectAssistantReport(r,{...e,logIndex:1}),/mismatch/);
});
test("recomputed checksum does not permit injected text or links",async()=>{
 const {integrity,...r}=await reviewWithLocalModel(e);
 r.checks[0].source="https://untrusted.example";
 const checksum=createHash("sha256").update(JSON.stringify(r)).digest("hex");
 await assert.rejects(inspectAssistantReport({...r,integrity:checksum},e),/Unapproved/);
});
