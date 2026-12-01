# SecureChain

Defensive, read-only EVM contract event monitoring and evidence review. Development-stage open source, not an audited enterprise security product.

## Working components

- Offline normalized-event policy evaluation and journal deduplication.
- Explicit chain and contract scope, two-provider finalized block and log agreement.
- Atomic checkpoint and evidence persistence, exclusive writer lock, fail-closed recovery.
- Operator-configured HTTPS JSON-RPC transport with read-only method allowlist, bounded responses, no redirects, and request deadlines.
- Bounded serial monitoring cycles; deterministic evidence summaries (not AI).
- Responsive local evidence console: checkpoint schema/checksum validation, search, filters, pagination, review transitions, checksum-bound decision history export and restore, and multi-event policy export, chronological sorting and review completion tracking.
- Locally trained isolation forest for checkpoint-window anomaly analysis, with chronological calibration, evidence comparisons and abstention. See [ML methodology and data research](ml/README.md).
- Offline supervised numeric research trainer with family-disjoint chronological holdout, per-label quality gates and model manifests. No externally trained weights bundled. See [dataset schema](ml/dataset-schema.md).
- Optional local LLM-assisted review ordering with model digest checks, curated guidance, report import and explicit deterministic fallback. Requires a separately installed local model; live inference is not verified. See [local assistant](ml/local-assistant.md).
- Node regression tests and Chromium smoke workflow. Browser toolchain pinned to Playwright 1.65.0; CI generates a test-toolchain CycloneDX SBOM and checks a SHA-256 manifest in a separate transfer-verification CI job. These are not a signed artifact attestation or a complete legacy-stack inventory.

## Start

Requires Node.js 22+; automation and dashboard have no third-party runtime dependencies.

```sh
node --test automation/*.test.mjs
node automation/monitor.mjs monitor.local.json
```

Create monitor.local.json locally with checkpoint (trusted writable path), startHeight (integer), primary and witness (independent operator-approved public HTTPS RPC endpoints without credentials), cycles (1–100), intervalMs (1000–3600000), and policy containing chainId, contracts (authorized addresses), events (topic and kind). Supported kinds: ownership_changed, contract_paused, contract_upgraded. Validate event signatures against the authorized contract ABI. Do not commit configuration or evidence.

The monitor scans at most one finalized block per cycle. If both providers are below the next requested height, it waits without advancing state. Provider disagreement, checkpoint finality regression and other errors stop the run. Provider agreement is not consensus proof. Distinct hostnames are not proof of independent operators. Operator controls endpoint selection and network egress; never expose this transport as a public URL proxy.

Open the evidence console using the instructions in [frontend/README.md](frontend/README.md). See [automation notes](automation/README.md) for recovery and provenance limits.

## Architecture

Trusted operator configuration → read-only RPC pair → block/log agreement → atomic checkpoint → local evidence console → exported review.

No signing, private keys, transaction submission, automatic remediation, or paid infrastructure required by the code. No claim of independent security certification, throughput, uptime, ML accuracy or live-chain validation is made. The old Docker Compose and frontend package manifest are legacy scaffolding, not a runnable integrated stack.

## Remaining work

Live-chain validation, authenticated multi-user incident management, contract-specific analysis beyond the local ABI gate and synthetic invariant fixture, complete supply-chain inventory and signed release provenance, broader accessibility and security testing, actual independent supervised public-data evaluation and evidence-grounded generative AI integration. A passing regression suite is not a security audit.

## License

MIT.

## Measured neural-network research benchmark

An offline, two-hidden-layer neural network was trained on the historical Farrugia Ethereum account dataset and compared with a logistic baseline on the same duplicate-aware held-out partition. See [method and limitations](ml/real-benchmark.md) and [actual aggregate results](ml/real-benchmark-results.json). This is a retrospective account-tag benchmark, not a contract-vulnerability detector or live fraud classifier. No source data or trained weights are redistributed, and model deployment requires license and independent temporal-validation review.

See [local contract checks](contract-checks/README.md) for compiled ABI policy checking and executable synthetic invariants. See [external validation protocol](ml/dataset-schema.md) for frozen-model evaluation, temporal leakage controls and abstention; no independent real-world result is claimed.

## Operations V2 — local case workspace

The new evidence-linked case workflow supports case ownership, investigation, notes, linking evidence, resolving and reopening. Use the dashboard case panel for session-only review with explicit export/restore, or the [local operations CLI](operations/README.md) for atomic durable writes. Operator labels are not authenticated identities. The hash chain detects accidental corruption, not deliberate rewriting or rollback. No multi-user service, confirmed incident detection or production readiness is claimed.
