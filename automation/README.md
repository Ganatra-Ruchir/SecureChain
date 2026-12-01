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

No live RPC transport, provider credentials, autonomous scheduling, dashboard integration or notification delivery is included. Mock-provider tests are not a live-chain validation. A finalized height that is not yet available causes a failed scan with no checkpoint advance.

For upstream review, consult the official [OpenZeppelin Monitor releases](https://github.com/OpenZeppelin/openzeppelin-monitor/releases) and [documentation](https://docs.openzeppelin.com/monitor). Verify and pin an exact stable release before integration; no version is asserted here. The verifier uses documented [Ethereum JSON-RPC](https://ethereum.org/developers/docs/apis/json-rpc/) and [EIP-234](https://eips.ethereum.org/EIPS/eip-234) block-hash log filtering.

Next gates: configured read-only transport with bounded response size, verified independent providers and local-chain integration tests; safe scheduler with explicit no-work handling; incident workflow, policy UI, static/invariant checks, evidence explanations, SBOM and artifact verification, reporting and browser/security CI. No signing, private keys, transaction execution, paid infrastructure or arbitrary scripts. No production or compliance claim is made.
