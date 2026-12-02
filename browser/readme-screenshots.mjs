// Documentation capture only. All addresses, logs and case labels are synthetic.
import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
const assets=new Set(["index.html","console.css","console.mjs","evidence.mjs","anomaly.mjs","explain.mjs","assistant-report.mjs","review-knowledge.mjs","workspace.mjs","cases.mjs"]);
const server=createServer(async(req,res)=>{
  const file=req.url==="/"?"index.html":req.url.slice(1);
  if(req.method!=="GET"||!assets.has(file)){res.writeHead(404).end();return;}
  try{res.writeHead(200,{"content-type":file.endsWith(".mjs")?"text/javascript":file.endsWith(".css")?"text/css":"text/html"}).end(await readFile(new URL("../frontend/"+file,import.meta.url)));}
  catch{res.writeHead(500).end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let browser;
try{
  await mkdir("readme-captures",{recursive:true});
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1280,height:900},deviceScaleFactor:1,reducedMotion:"reduce"});
  const origin="http://127.0.0.1:"+server.address().port;
  await page.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const capture=async(name,clip)=>{
    const bytes=await page.screenshot({path:"readme-captures/"+name+".jpg",type:"jpeg",quality:66,animations:"disabled",...(clip?{clip}:{})});
    // Temporary transport for committing the real, synthetic-data screenshots.
    const b64=bytes.toString("base64");
    console.log("CAPTURE_START "+name);
    for(let i=0;i<b64.length;i+=3000)console.log("CAPTURE_CHUNK "+b64.slice(i,i+3000));
    console.log("CAPTURE_END "+name);
  };
  await page.goto(origin);
  await page.getByRole("button",{name:"Explore sample workspace"}).click();
  await page.waitForFunction(()=>document.getElementById("total").textContent==="9");
  await page.evaluate(()=>window.scrollTo(0,0));
  await capture("console-overview");
  await page.reload();
  const h=n=>"0x"+n.toString(16).padStart(64,"0"),a=n=>"0x"+n.toString(16).padStart(40,"0");
  const event=(block,tx,index,contract,kind)=>({chainId:1,contract:a(contract),txHash:h(tx),logIndex:index,kind,blockNumber:block,blockHash:h(block),topics:[h(42)],data:"0x",finalized:true});
  const events=[event(40,100,0,1,"ownership_changed"),event(42,101,0,1,"contract_paused"),event(42,101,1,2,"contract_upgraded"),event(43,102,0,1,"contract_upgraded")];
  const cp={version:1,scope:"a".repeat(64),height:43,blockHash:h(43),events};
  cp.integrity=createHash("sha256").update(JSON.stringify([cp.scope,cp.height,cp.blockHash,cp.events])).digest("hex");
  await page.locator("#file").setInputFiles({name:"synthetic-documentation.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(cp))});
  await page.waitForFunction(()=>document.getElementById("total").textContent==="4");
  await page.locator("#case-actor").fill("Demo reviewer");
  await page.locator("#case-ingest").click();
  await page.waitForFunction(()=>document.getElementById("case-unlinked").textContent==="4");
  await page.locator("#correlation-select").selectOption({index:1});
  await page.locator("#case-id").fill("demo-001");
  await page.locator("#case-name").fill("Review coordinated contract changes");
  await page.locator("#case-severity").selectOption("medium");
  await page.locator("#correlation-create").click();
  await page.waitForFunction(()=>document.getElementById("case-open").textContent==="1");
  await page.locator("#case-owner").fill("Demo investigator");
  await page.locator("#case-assign").click();
  await page.waitForFunction(()=>document.getElementById("case-meta").textContent.includes("Demo investigator"));
  await page.locator("#lens-run").click();
  await page.waitForFunction(()=>document.getElementById("lens-status").textContent.includes("Showing 2 of 2 leads"));
  await page.locator("#lens-lead").selectOption({index:1});
  await page.locator("#lens-heading").evaluate(el=>el.scrollIntoView({block:"start",behavior:"instant"}));
  await capture("investigation-lens");
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
