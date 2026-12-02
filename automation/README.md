# SecureChain defensive automation

Run the full dependency-free regression suite with Node.js 22 or newer:

```sh
node --test automation/*.test.mjs
```

## Evidence sources

- `cli.mjs` and `policy.mjs` evaluate offline caller-supplied events. Their finality flag is not independently verified and their legacy address-only allowlist must not be used as a live chain authorization policy. Findings are review prompts, not confirmed incidents.
- `journal.mjs` deduplicates offline findings across batches in a trusted local directory; it assumes a single writer.
- `finality.mjs` verifies a specified block against two distinct caller-provided read-only RPC functions. Both must report the authorized chain, sufficient finalized height, the same canonical block hash and identical normalized logs within the configured contract/topic scope. It rejects conflicting results and uses bounded retries. Each provider must honor the supplied abort signal. Agreement is not cryptographic consensus proof; configure genuinely independent trusted providers.
- `checkpoint.mjs` scans one block per call and atomically saves scope-bound evidence and the last completed block. It re-verifies that checkpoint before moving forward and stops on duplicate evidence, changed policy, divergence, corruption, concurrent writer or capacity limits. It uses a trusted local POSIX filesystem and exclusive lock. Its checksum detects accidental corruption, not malicious modification. A stale lock after a crash requires operator review before removal. Never delete state merely to clear a failure.
- `report.mjs` is deterministic and explicitly not AI; no evidence does not establish safety.

## Integration status

The monitor includes a read-only HTTPS RPC transport, bounded serial scheduling and an offline evidence/case dashboard. No provider credentials, notification delivery or production scheduler is bundled. Mock-provider tests are not live-chain validation. A finalized height unavailable from both providers yields a waiting state without advancing; disagreement stops the run.

For upstream review, consult the official [OpenZeppelin Monitor releases](https://github.com/OpenZeppelin/openzeppelin-monitor/releases) and [documentation](https://docs.openzeppelin.com/monitor). Verify and pin an exact stable release before integration; no version is asserted here. The verifier uses documented [Ethereum JSON-RPC](https://ethereum.org/developers/docs/apis/json-rpc/) and [EIP-234](https://eips.ethereum.org/EIPS/eip-234) block-hash log filtering.

Remaining gates include authorized live-chain validation, independent provider review, extended recovery and stress tests, independent real-data evaluation, and a complete release inventory. No signing, private keys, transaction execution, paid infrastructure or arbitrary scripts. No production or compliance claim is made.

## Historical checkpoint assurance

```sh
node automation/monitor.mjs monitor.local.json audit 1000 1099
```

Use only the explicitly authorized policy and independently selected provider pair from the local monitor configuration. The audit re-verifies up to 100 inclusive historical blocks against both providers, including blocks with no recorded logs. It checks policy binding, normalized log equality, adjacent parent hashes, and the saved terminal block hash when the range reaches the checkpoint. It rejects mismatches, missing files, unavailable finality, and checkpoint changes during the audit; the checkpoint is never written. Each RPC call retains the existing bounded retry and response-size policy. An audit can take substantial time; use small ranges.

The JSON result binds the checked range to the checkpoint integrity and scope. It is an unsigned report of provider agreement, not independent consensus proof, authenticated history, detection accuracy, or a claim about blocks outside the checked range. A partial interval that does not reach the checkpoint does not anchor its terminal block to the saved checkpoint hash. An attacker controlling both providers or all local files remains outside this guarantee. The interval must be stable during audit; do not delete or rewrite a checkpoint to clear an error. Mock tests do not represent an authorized live test.

## Coverage telemetry and file boundaries

A successful scan now reports the persisted checkpoint scope and integrity, minimum finalized height reported by the two providers during target verification, and the difference between that height and the saved block. The latter is a snapshot of remaining reported finalized blocks, not wall-clock latency, authenticated consensus, complete historical coverage, or evidence of provider independence. Waiting output includes the minimum reported height when available and never implies a checkpoint advance. Hard disagreements still stop the run. These observations are not a persistent health journal; offline browser live status remains unknown. Monitor configuration and checkpoint reads reject terminal symlinks, directories, named pipes and observed changes during reads on supported POSIX systems. Trusted parent directories and operator-approved providers remain essential.

## Persistent local monitoring history

Optionally set `healthDirectory` to an existing trusted private POSIX directory. Each run creates a uniquely named `monitor-*.local-health.json` file, with an atomic synced snapshot before each scan and after its result. A hard scan error records a generic stop, not the raw error or endpoint. An interrupted scan or failed result write may leave a started record without an outcome; the checkpoint may already have advanced. Never assume an absent result means no advancement. The monitor stops if history publication fails. Keep the directory private and archive files manually; each run is bounded to 100 cycles, not a global storage retention limit.

Inspect a history file offline (optionally compare the latest recorded advance with a local checkpoint):

```sh
node automation/health.mjs operations/local/monitor-RUN.local-health.json operations/local/state.json
```

The inspector validates schema, sequence and checksum; comparison is against local checkpoint content, not an authenticated source. Recomputed checksums and deleted or rolled-back histories are possible without external retention. All timestamps are local; live status remains unknown. Only explicitly configured monitoring is performed. Do not share private checkpoint or health artifacts publicly.

## Recovery and capacity regression evidence

The synthetic recovery/stress suite kills a real scanner subprocess while it holds its writer lock, checks that the saved checkpoint remains unchanged, and confirms a subsequent writer fails closed until a test-owned stale lock is explicitly removed. It also tests the 50,000-event limit and 2,000-record workspace limit with elapsed-time diagnostics. Run `node --test automation/recovery-stress.test.mjs` on supported POSIX systems. This does not simulate power loss during filesystem publication, establish production throughput or authorize deleting a lock without confirming its owner has exited.

## Operator cancellation

SIGINT/SIGTERM propagate through active monitoring and historical audits, including bounded RPC waits. Cancelled reads are not retried. A scan cancelled before checkpoint publication leaves the previous checkpoint unchanged and releases its lock on normal unwind. Once atomic rename has started, the scan finishes its durability steps and reports any completed advance before stopping; cancellation is not rollback. A process kill, power loss, or filesystem failure remains subject to the documented recovery limitations. Provider callbacks must honor abort to stop underlying activity; the caller stops waiting even if an injected callback does not. Synthetic regression tests exercise interrupted reads, checkpoint preservation, subsequent lock acquisition and publication reporting.
