// Read-only EVM verification primitive. Caller must provision independent trusted providers.
// No transport, credentials, signing, or arbitrary RPC method exposure.
// See https://eips.ethereum.org/EIPS/eip-234 and Ethereum JSON-RPC docs.
const address = /^0x[0-9a-f]{40}$/i;
const hash = /^0x[0-9a-f]{64}$/i;
const quantity = /^0x(?:0|[1-9a-f][0-9a-f]*)$/i;
const lower = (v, pattern) => {
  if (typeof v !== "string" || !pattern.test(v)) throw new Error("Invalid RPC value");
  return v.toLowerCase();
};
const number = v => {
  const n = BigInt(lower(v, quantity));
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Unsafe quantity");
  return Number(n);
};
const hex = n => "0x" + n.toString(16);
const kinds = new Set(["ownership_changed", "contract_paused", "contract_upgraded"]);
function scope(policy) {
  if (!Number.isSafeInteger(policy?.chainId) || policy.chainId < 1 ||
      !Array.isArray(policy.contracts) || !policy.contracts.length || policy.contracts.length > 100 ||
      !Array.isArray(policy.events) || !policy.events.length || policy.events.length > 3)
    throw new Error("Invalid monitoring scope");
  const contracts = [...new Set(policy.contracts.map(v => lower(v, address)))].sort();
  const events = new Map();
  for (const e of policy.events) {
    const topic = lower(e?.topic, hash);
    if (!kinds.has(e.kind) || events.has(topic)) throw new Error("Invalid event policy");
    events.set(topic, e.kind);
  }
  return {chainId: policy.chainId, contracts, events};
}
async function read(provider, method, params, signal) {
  // Caller cancellation is terminal; timeout/transient failures may retry once.
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    let timer, abort;
    try {
      const cancelled = new Promise((_, reject) => {
        abort = () => { controller.abort(); reject(signal.reason); };
        if (signal) {
          signal.addEventListener("abort", abort, {once:true});
          if (signal.aborted) abort();
        }
      });
      const result = await Promise.race([
        cancelled,
        Promise.resolve().then(() => {
          signal?.throwIfAborted();
          return provider(method, params, controller.signal);
        }),
        new Promise((_, reject) => {timer = setTimeout(() => {
          controller.abort(); reject(new Error("RPC timeout"));
        }, 5000);})
      ]);
      signal?.throwIfAborted();
      return result;
    } catch {
      signal?.throwIfAborted();
      if (attempt === 1) throw new Error("Read-only RPC unavailable");
    } finally {
      clearTimeout(timer);
      if (signal && abort) signal.removeEventListener("abort", abort);
    }
  }
}
function block(raw) {
  return {number: number(raw?.number), hash: lower(raw?.hash, hash), parentHash: lower(raw?.parentHash, hash)};
}
function normalize(logs, policy, target) {
  if (!Array.isArray(logs) || logs.length > 10000) throw new Error("Invalid log batch");
  const seen = new Set();
  return logs.map(l => {
    const contract = lower(l?.address, address);
    if (!policy.contracts.includes(contract) || l.removed !== false ||
        number(l.blockNumber) !== target.number || lower(l.blockHash, hash) !== target.hash ||
        !Array.isArray(l.topics) || l.topics.length < 1 || l.topics.length > 4)
      throw new Error("Log outside verified scope");
    const topics = l.topics.map(t => lower(t, hash));
    const kind = policy.events.get(topics[0]);
    if (!kind) throw new Error("Unexpected event topic");
    const txHash = lower(l.transactionHash, hash), logIndex = number(l.logIndex);
    const data = lower(l.data, /^0x(?:[0-9a-f]{2}){0,4096}$/i);
    if (seen.has(logIndex)) throw new Error("Duplicate block log index");
    seen.add(logIndex);
    return {chainId:policy.chainId, contract, txHash, logIndex, kind,
      blockNumber:target.number, blockHash:target.hash, topics, data, finalized:true};
  }).sort((a,b) => a.logIndex - b.logIndex);
}
export class FinalityPending extends Error {
  constructor(height,finalizedThrough){super("Finality pending for requested block");this.name="FinalityPending";this.height=height;
    if(Number.isSafeInteger(finalizedThrough)&&finalizedThrough>=0&&finalizedThrough<height)this.finalizedThrough=finalizedThrough;}
}
export async function verifyBlock(policy, height, primary, witness, {signal} = {}) {
  signal?.throwIfAborted();
  const s = scope(policy);
  if (!Number.isSafeInteger(height) || height < 0 || typeof primary !== "function" ||
      typeof witness !== "function" || primary === witness) throw new Error("Invalid verification request");
  const providers = [primary, witness];
  const pair = (method, params) => Promise.all(providers.map(p => read(p, method, params, signal)));
  if ((await pair("eth_chainId", [])).some(v => number(v) !== s.chainId))
    throw new Error("Chain ID mismatch");
  const tips = (await pair("eth_getBlockByNumber", ["finalized", false])).map(block);
  if (tips[0].number === tips[1].number && (tips[0].hash !== tips[1].hash || tips[0].parentHash !== tips[1].parentHash))
    throw new Error("Finality disagreement");
  const finalizedThrough=Math.min(...tips.map(t=>t.number));
  if (tips.every(t => t.number < height)) throw new FinalityPending(height,finalizedThrough);
  if (tips.some(t => t.number < height)) throw new Error("Finality disagreement");
  const blocks = (await pair("eth_getBlockByNumber", [hex(height), false])).map(block);
  const target = blocks[0];
  if (blocks.some(t => t.number !== height || t.hash !== target.hash || t.parentHash !== target.parentHash) ||
      tips.some(t => t.number === height && (t.hash !== target.hash || t.parentHash !== target.parentHash)))
    throw new Error("Canonical block disagreement");
  const filter = {blockHash:target.hash, address:s.contracts, topics:[[...s.events.keys()]]};
  const logs = (await pair("eth_getLogs", [filter])).map(l => normalize(l,s,target));
  if (JSON.stringify(logs[0]) !== JSON.stringify(logs[1])) throw new Error("Provider log disagreement");
  signal?.throwIfAborted();
  return {source:"two_provider_agreement_not_consensus_proof", chainId:s.chainId,
    blockNumber:height, blockHash:target.hash, parentHash:target.parentHash, events:logs[0],
    finalizedThrough};
}
