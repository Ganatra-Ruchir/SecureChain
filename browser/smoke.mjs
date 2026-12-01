import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const assets=new Map([["/","index.html"],["/console.mjs","console.mjs"],["/evidence.mjs","evidence.mjs"],["/console.css","console.css"]]);
const mime={html:"text/html; charset=utf-8",mjs:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8"};
const server=createServer(async(req,res)=>{
  const file=assets.get(req.url);
  if(req.method!=="GET"||!file){res.writeHead(404).end();return;}
  try{const body=await readFile(new URL("../frontend/"+file,import.meta.url));
    res.writeHead(200,{"content-type":mime[file.split(".").at(-1)],"x-content-type-options":"nosniff"}).end(body);
  }catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let browser;
try{
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const origin="http://127.0.0.1:"+server.address().port;
  const external=[];await page.route("**/*",route=>{
    if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort();}
    return route.continue();
  });
  await page.goto(origin);
  assert.equal(await page.locator("h1").innerText(),"Contract evidence console");
  assert.equal(await page.locator("#total").innerText(),"—");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"mobile page overflows");
  await page.getByRole("button",{name:"Explore sample workspace"}).click();
  await page.waitForFunction(()=>document.getElementById("total").textContent==="9");
  assert.match(await page.locator("#notice").innerText(),/SAMPLE WORKSPACE/);
  assert.equal(await page.locator("#export").isDisabled(),true);
  assert.equal(await page.locator("#restore").isDisabled(),true);
  assert.equal(await page.locator("#ownership-count").innerText(),"4");
  const hash="0x"+"a".repeat(64),contract="0x"+"b".repeat(40);
  const event={chainId:1,contract,txHash:hash,logIndex:0,kind:"contract_paused",blockNumber:8,blockHash:hash,topics:[hash],data:"0x",finalized:true};
  const checkpoint={version:1,scope:"a".repeat(64),height:8,blockHash:hash,events:[event]};
  checkpoint.integrity=createHash("sha256").update(JSON.stringify([checkpoint.scope,8,hash,[event]])).digest("hex");
  const importFile=async value=>page.locator("#file").setInputFiles({name:"checkpoint.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
  await importFile(checkpoint);
  await page.waitForFunction(()=>document.getElementById("total").textContent==="1");
  await page.locator("#kind").selectOption("contract_upgraded");
  assert.match(await page.locator("#rows").innerText(),/No matching events/);
  await page.locator("#kind").selectOption("all");
  await page.getByRole("button",{name:"Review contract_paused at block 8, log 0"}).click();
  await page.locator("#transition").click();
  assert.equal(await page.locator("#investigating").innerText(),"1");
  await page.locator("#note").fill("<img src=x onerror=alert(1)>");
  await page.locator("#transition").click();
  assert.equal(await page.locator("#resolved").innerText(),"1");
  assert.equal(await page.locator("#detail img").count(),0);
  const review=page.waitForEvent("download");
  await page.locator("#export").click();const archive=await review;assert.equal(archive.suggestedFilename(),"securechain-review.json");
  const archiveBytes=await readFile(await archive.path());
  await page.reload();
  await importFile(checkpoint);
  await page.waitForFunction(()=>document.getElementById("total").textContent==="1");
  await page.locator("#restore").setInputFiles({name:"review.json",mimeType:"application/json",buffer:archiveBytes});
  await page.waitForFunction(()=>document.getElementById("resolved").textContent==="1");
  await page.getByRole("button",{name:"Review contract_paused at block 8, log 0"}).click();
  assert.equal(await page.locator("#history li").count(),2);
  assert.equal(await page.locator("#history img").count(),0);
  assert.match(await page.locator("#history").innerText(),/<img src=x onerror=alert\(1\)>/);
  await importFile({...checkpoint,integrity:"bad"});
  await page.waitForFunction(()=>document.getElementById("notice").textContent.includes("Import rejected"));
  assert.equal(await page.locator("#total").innerText(),"1");
  await page.locator("#chain").fill("1");await page.locator("#contracts").fill(contract);await page.locator("#topic").fill(hash);
  const policy=page.waitForEvent("download");await page.getByRole("button",{name:"Export policy JSON"}).click();
  assert.equal((await policy).suggestedFilename(),"securechain-policy.json");
  await page.setViewportSize({width:1280,height:800});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"desktop page overflows");
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log("Browser smoke passed: mobile/desktop, import, filters, review, exports, tamper rejection, no external network.");
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
