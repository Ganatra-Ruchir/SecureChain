// Deterministic evidence-grounded explanations, explicitly not generative AI.
const descriptions={
 ownership_changed:["An ownership-change event was recorded.","Confirm the expected owner transition in the approved change record and authorized contract ABI."],
 contract_paused:["A contract-pause event was recorded.","Check whether the pause was an authorized maintenance or incident-response action."],
 contract_upgraded:["A contract-upgrade event was recorded.","Compare the approved release and reviewed implementation against the authorized upgrade record."]
};
export function explainEvidence(e,{source="imported_checkpoint"}={}){
 const d=descriptions[e?.kind];
 if(!d||!Number.isSafeInteger(e.chainId)||e.chainId<1||!Number.isSafeInteger(e.blockNumber)||e.blockNumber<0||!Number.isSafeInteger(e.logIndex)||e.logIndex<0||
   typeof e.txHash!=="string"||!/^0x[0-9a-f]{64}$/.test(e.txHash)||typeof e.contract!=="string"||!/^0x[0-9a-f]{40}$/.test(e.contract)||
   typeof e.blockHash!=="string"||!/^0x[0-9a-f]{64}$/.test(e.blockHash)||e.finalized!==true||!["imported_checkpoint","synthetic_sample"].includes(source))throw Error("Unsupported explanation evidence");
 return {method:"deterministic_non_ai",source,observation:d[0],
   evidence:{chainId:e.chainId,contract:e.contract,blockNumber:e.blockNumber,blockHash:e.blockHash,txHash:e.txHash,logIndex:e.logIndex},
   recommendedReview:d[1],limitations:"An administrative event alone cannot establish intent, exploitability or a confirmed security incident. The browser does not independently verify checkpoint provenance."};
}
