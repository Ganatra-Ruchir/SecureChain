import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {verifyInventory} from "../browser/verify-inventory.mjs";
const lock=JSON.parse(await readFile(new URL("../browser/package-lock.json",import.meta.url),"utf8"));
const bom={bomFormat:"CycloneDX",components:Object.entries(lock.packages).filter(([p])=>p).map(([p,x])=>({name:p.slice(13),version:x.version,hashes:[{alg:"SHA-512",content:Buffer.from(x.integrity.slice(7),"base64").toString("hex")}]}))};
test("inventory exactly matches locked browser dependencies and hashes",()=>{
  assert.equal(verifyInventory(lock,bom).components,2);
  for(const mutate of [b=>b.components.pop(),b=>b.components.push(b.components[0]),b=>b.components[0].version="0.0.1",b=>b.components[0].hashes[0].content="0".repeat(128)]){
    const changed=structuredClone(bom);mutate(changed);assert.throws(()=>verifyInventory(lock,changed),/differs/);
  }
  const redirected=structuredClone(lock);redirected.packages["node_modules/playwright"].resolved="https://example.invalid/package.tgz";
  assert.throws(()=>verifyInventory(redirected,bom),/differs/);
});
