// The browser-test dependency inventory must agree with the pinned package lock.
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
const fail=()=>{throw Error("Browser dependency inventory differs from pinned lock");};
export function verifyInventory(lock,bom){
  if(lock?.lockfileVersion!==3||!lock.packages||bom?.bomFormat!=="CycloneDX"||!Array.isArray(bom.components))fail();
  const expected=new Map();
  for(const [path,p] of Object.entries(lock.packages)){
    if(path==="")continue;
    if(!/^node_modules\/[a-z0-9-]+$/.test(path)||typeof p?.version!=="string"||typeof p.integrity!=="string"||
      !/^sha512-[A-Za-z0-9+/]{86}==$/.test(p.integrity)||p.dev!==true)fail();
    const name=path.slice(13);
    if(p.resolved!=="https://registry.npmjs.org/"+name+"/-/"+name+"-"+p.version+".tgz")fail();
    expected.set(name,{version:p.version,hash:Buffer.from(p.integrity.slice(7),"base64").toString("hex")});
  }
  if(expected.size<1||bom.components.length!==expected.size)fail();
  for(const c of bom.components){
    const e=expected.get(c?.name);
    if(!e||c.version!==e.version||!Array.isArray(c.hashes)||!c.hashes.some(h=>h.alg==="SHA-512"&&h.content===e.hash))fail();
    expected.delete(c.name);
  }
  if(expected.size)fail();
  return {status:"matches_pinned_browser_test_dependencies",components:bom.components.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const load=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),"utf8"));
  console.log(JSON.stringify(verifyInventory(await load("package-lock.json"),await load("browser-sbom.json"))));
}
