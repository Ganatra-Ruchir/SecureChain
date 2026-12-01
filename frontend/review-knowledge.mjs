// Human-authored defensive review guidance, not training data.
const access="https://docs.openzeppelin.com/contracts/5.x/access-control";
const eip="https://eips.ethereum.org/EIPS/eip-1967";
const pause="https://docs.openzeppelin.com/contracts/5.x/api/utils#Pausable";
export const CHECKS=Object.freeze([
 {id:"authorization",kinds:["ownership_changed","contract_paused","contract_upgraded"],text:"Compare the event with the approved change record and authorized administrators.",source:access},
 {id:"ownership",kinds:["ownership_changed"],text:"Verify the expected ownership transition against the reviewed contract ABI and governance record.",source:access},
 {id:"pause",kinds:["contract_paused"],text:"Confirm whether the pause matches an approved maintenance or incident-response decision.",source:pause},
 {id:"upgrade",kinds:["contract_upgraded"],text:"Compare the approved release and reviewed implementation with the recorded upgrade.",source:eip},
 {id:"provenance",kinds:["ownership_changed","contract_paused","contract_upgraded"],text:"Independently verify checkpoint provenance and the transaction context before assigning an incident classification.",source:"https://eips.ethereum.org/EIPS/eip-234"}
].map(x=>Object.freeze({...x,kinds:Object.freeze(x.kinds)})));
export function availableChecks(kind){return CHECKS.filter(x=>x.kinds.includes(kind));}

export const MODELS=Object.freeze(["qwen3:4b-instruct","qwen3.5:4b","qwen3.5:9b"]);
