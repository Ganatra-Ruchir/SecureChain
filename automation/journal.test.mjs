import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {recordBatch} from "./journal.mjs";
test("persistent duplicates and corruption fail closed",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"securechain-"));
 try{
 const p=join(dir,"journal.json"),contract="0x"+"a".repeat(40);
 const e={chainId:1,contract,txHash:"0x"+"b".repeat(64),logIndex:0,kind:"contract_paused",finalized:true};
 assert.equal((await recordBatch(p,[e],[contract])).findings.length,1);
 assert.equal((await recordBatch(p,[e],[contract])).persistentDuplicates,1);
 assert.equal(JSON.parse(await readFile(p,"utf8")).length,1);
 await writeFile(p,"broken");
 await assert.rejects(recordBatch(p,[e],[contract]));
 assert.equal(await readFile(p,"utf8"),"broken");
 }finally{await rm(dir,{recursive:true,force:true});}
});
